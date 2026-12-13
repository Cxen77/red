import { type Prisma, prisma } from "@hotfix/db";
import type { FileEdit, FixDTO } from "@hotfix/shared";
import { applyEdits, suspiciousAdditions, toUnifiedDiff } from "@hotfix/shared/patch";
import { captureForWorkspace } from "../../lib/analytics";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { validateEdits } from "../analysis/analysis.service";
import { buildRepoContext } from "../analysis/context";
import {
  buildCiRepairPrompt,
  buildRepairPrompt,
  buildUserPrompt,
  SYSTEM_PROMPT,
} from "../analysis/prompt";
import { githubForProject } from "../github/github.app";
import type { CiCheck, GithubClient } from "../github/github.client";
import { enqueue } from "../jobs/queue";
import { type ChatTurn, createLlmClient } from "../llm";
import { recheckAfterRepair } from "../sandbox/reproduce";
import { describeSandboxResult } from "../sandbox/runner";
import { runSandboxChecks, sandboxViews } from "../sandbox/sandbox.service";
import { getSecrets } from "../settings/settings.service";
import { lockIncident, refreshPullRequestBody, settleWaitingStage } from "./fixes.service";

/**
 * After Hotfix opens a PR it waits for the repo's own CI. People are only asked to merge once
 * CI passed (or the repo has no CI). On a failure Hotfix tries exactly one corrected patch;
 * a second failure goes to a human. No code runs on Hotfix's side.
 */

export type CiState = NonNullable<FixDTO["ciStatus"]>;

/** Poll interval while CI runs. */
export const CI_POLL_MS = 30_000;
/** If no check shows up within this, the repo has no CI for this branch. */
export const NO_CI_GRACE_MS = 2 * 60_000;
/** Give up waiting after this. */
export const CI_TIMEOUT_MS = 30 * 60_000;
/** Corrected patches Hotfix may push after a CI failure. */
export const MAX_CI_REPAIRS = 1;

const PASSING = new Set(["success", "neutral", "skipped"]);

export interface CheckView {
  name: string;
  state: "pending" | "passed" | "failed";
  url: string | null;
  details: string | null;
}

export function summarizeChecks(checks: CiCheck[]): {
  state: CiState;
  views: CheckView[];
  failed: CiCheck[];
} {
  const views: CheckView[] = [];
  const failed: CiCheck[] = [];
  let pending = 0;
  for (const c of checks) {
    const done = c.status === "completed" || c.status === "done";
    const state = !done ? "pending" : PASSING.has(c.conclusion ?? "") ? "passed" : "failed";
    if (state === "pending") pending++;
    if (state === "failed") failed.push(c);
    views.push({ name: c.name, state, url: c.url, details: c.summary?.slice(0, 500) ?? null });
  }
  const state: CiState =
    checks.length === 0 ? "none" : failed.length ? "failed" : pending ? "pending" : "passed";
  return { state, views, failed };
}

/** Useful lines from a CI log: errors, failing tests and assertion output, trimmed. */
export function interestingLogLines(log: string, max = 60): string {
  const lines = log
    .split("\n")
    // Actions prefixes every line with an ISO timestamp.
    .map((l) => l.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/, "").trimEnd())
    .filter((l) => l && !l.startsWith("##[group]") && !l.startsWith("##[endgroup]"));
  const hits = new Set<number>();
  lines.forEach((l, i) => {
    if (/error|fail|✗|✘|×|expected|received|assert|exception|panic|exit code/i.test(l))
      for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 3); j++) hits.add(j);
  });
  const picked = hits.size
    ? [...hits].sort((a, b) => a - b).map((i) => lines[i])
    : lines.slice(-max);
  return picked.slice(-max).join("\n");
}

async function describeFailures(
  gh: GithubClient,
  owner: string,
  repo: string,
  failed: CiCheck[],
): Promise<string> {
  const parts: string[] = [];
  for (const c of failed.slice(0, 3)) {
    const bits = [`## ${c.name} (${c.conclusion})`];
    if (c.summary) bits.push(c.summary.slice(0, 1500));
    if (c.id) {
      const annotations = await gh.checkAnnotations(owner, repo, c.id).catch(() => []);
      if (annotations.length) bits.push(annotations.slice(0, 15).join("\n"));
      const log = await gh.jobLog(owner, repo, c.id);
      if (log) bits.push(interestingLogLines(log));
    }
    parts.push(bits.join("\n"));
  }
  return parts.join("\n\n").slice(0, 8000);
}

async function loadFix(fixId: string) {
  return prisma.fix.findUnique({
    where: { id: fixId },
    include: { incident: { include: { project: true } }, analysis: true },
  });
}
type LoadedFix = NonNullable<Awaited<ReturnType<typeof loadFix>>>;

export function startCiFields() {
  return {
    ciStatus: "pending",
    ciSha: null,
    ciStartedAt: new Date(),
    ciChecks: [],
    ciSummary: null,
  };
}

export async function startCiWatch(fixId: string, headSha: string, db?: Prisma.TransactionClient) {
  await enqueue("watch_ci", { fixId, headSha }, { delayMs: CI_POLL_MS, db });
}

function pendingHead(fix: LoadedFix) {
  return { id: fix.id, status: "pr_open" as const, headSha: fix.headSha, ciStatus: "pending" };
}

async function finish(fix: LoadedFix, state: Exclude<CiState, "pending">, summary: string) {
  const incidentId = fix.incidentId;
  // The result and the stage it implies land together, under the incident lock like every
  // other PR change (fix row first, then incident). The stage follows the newest open PR, so
  // CI failing on an older PR doesn't mark an incident whose newer PR is fine, and an incident
  // that moved on (merged, new analysis) is left alone.
  const outcome = await prisma.$transaction(async (tx) => {
    const { count } = await tx.fix.updateMany({
      where: pendingHead(fix),
      data: { ciStatus: state, ciSummary: summary, ciSha: fix.headSha },
    });
    if (!count) return null;
    await lockIncident(tx, incidentId);
    const settled = await settleWaitingStage(tx, incidentId, ["pr_open", "needs_human"]);
    // Only the PR the incident is waiting on speaks for it. CI finishing on an older PR (a newer
    // one is open) or after the incident moved on (merged, recovered, a new analysis) is recorded
    // but sends nothing: a handoff there would page someone, PagerDuty included, for nothing.
    return { current: settled.waiting && settled.newestOpenFixId === fix.id };
  });
  if (!outcome) return;
  captureForWorkspace(fix.incident.workspaceId, "fix_ci_completed", {
    state,
    current: outcome.current,
  });
  await refreshPullRequestBody(fix.id);
  const pr = `PR #${fix.prNumber}`;
  if (!outcome.current) {
    await logActivity(
      incidentId,
      state === "failed" ? "ci.failed" : state === "unknown" ? "ci.unknown" : "ci.passed",
      `CI ${state === "failed" ? "failed" : state === "passed" ? "passed" : "finished"} on ${pr}, which the incident no longer waits on. No one was notified.`,
    );
    return;
  }
  if (state === "failed") {
    await logActivity(incidentId, "ci.failed", `CI failed on ${pr}: needs a human`);
    await enqueue("notify", { incidentId, fixId: fix.id, kind: "handoff", reason: "ci_failed" });
    return;
  }
  await logActivity(
    incidentId,
    state === "unknown" ? "ci.unknown" : "ci.passed",
    state === "passed"
      ? `CI passed on ${pr}`
      : state === "unknown"
        ? `CI status unknown on ${pr}: ${summary}`
        : `${pr} is untested: ${summary}`,
  );
  await enqueue("notify", { incidentId, fixId: fix.id, kind: "pr_opened" });
}

export async function failCiWatch(fixId: string, headSha: string | undefined, error: unknown) {
  const fix = await loadFix(fixId);
  if (!fix || (headSha && fix.headSha !== headSha)) return;
  await finish(
    fix,
    "unknown",
    `Hotfix couldn't read the CI results: ${(error as Error)?.message ?? error}`,
  );
}

export async function watchCi(fixId: string, headSha?: string): Promise<void> {
  const fix = await loadFix(fixId);
  if (
    fix?.status !== "pr_open" ||
    !fix.headSha ||
    (headSha && fix.headSha !== headSha) ||
    fix.ciStatus !== "pending"
  )
    return;
  const { project } = fix.incident;
  const gh = await githubForProject(project);
  const elapsed = Date.now() - (fix.ciStartedAt ?? fix.updatedAt).getTime();

  let checks: CiCheck[];
  try {
    checks = await gh.listChecks(project.repoOwner, project.repoName, fix.headSha);
  } catch (err) {
    if ((err as { status?: number }).status === 403) {
      return finish(
        fix,
        "unknown",
        "Hotfix can't read CI results yet (accept the updated permissions of its GitHub App)",
      );
    }
    throw err;
  }
  const { state, views, failed } = summarizeChecks(checks);
  const checksWritten = await prisma.fix.updateMany({
    where: pendingHead(fix),
    data: { ciChecks: views as unknown as Prisma.InputJsonValue },
  });

  if (!checksWritten.count) return;
  if (state === "none") {
    if (elapsed < NO_CI_GRACE_MS) {
      await startCiWatch(fixId, fix.headSha);
      return;
    }
    // No CI: run the project's own checks in a sandbox, if the user set one up.
    const sandbox = await runSandboxChecks(fix, gh);
    if (!sandbox) return finish(fix, "none", "no CI checks ran on this PR");
    const { summary, failure } = describeSandboxResult(sandbox.result);
    const sandboxWritten = await prisma.fix.updateMany({
      where: pendingHead(fix),
      data: { ciChecks: sandboxViews(sandbox.result) as unknown as Prisma.InputJsonValue },
    });
    if (!sandboxWritten.count) return;
    if (sandbox.result.status === "passed") return finish(fix, "passed", summary);
    if (sandbox.result.status === "error" || !failure) return finish(fix, "unknown", summary);
    return handleFailure(fix, gh, `Sandbox (${sandbox.runner})`, failure);
  }
  if (state === "pending") {
    if (elapsed < CI_TIMEOUT_MS) {
      await startCiWatch(fixId, fix.headSha);
      return;
    }
    return finish(fix, "failed", "CI didn't finish within 30 minutes");
  }
  if (state === "passed") {
    const n = views.length;
    return finish(fix, "passed", `CI passed (${n} check${n === 1 ? "" : "s"})`);
  }

  const failures = await describeFailures(gh, project.repoOwner, project.repoName, failed);
  return handleFailure(fix, gh, failed.map((c) => c.name).join(", "), failures);
}

/** CI (or the sandbox) failed: one corrected patch, then a human. */
async function handleFailure(fix: LoadedFix, gh: GithubClient, names: string, failures: string) {
  if (fix.ciAttempts < MAX_CI_REPAIRS) {
    const repaired = await repairFromCi(fix, gh, failures).catch((err) => {
      logger.warn("ci repair failed", { fixId: fix.id, err });
      return `the repair attempt errored (${(err as Error).message})`;
    });
    if (repaired === true) {
      const repairedFix = await prisma.fix.findUnique({ where: { id: fix.id } });
      if (repairedFix?.headSha)
        await recheckAfterRepair(fix.id, repairedFix.headSha).catch((err) =>
          logger.warn("could not re-run the regression test after the repair", { err }),
        );
      await logActivity(
        fix.incidentId,
        "ci.repaired",
        `CI failed (${names}); pushed a corrected patch to PR #${fix.prNumber}`,
      );
      return;
    }
    return finish(fix, "failed", `${names} failed; ${repaired}.\n${failures.slice(0, 400)}`);
  }
  return finish(
    fix,
    "failed",
    `${names} failed again after one corrected patch.\n${failures.slice(0, 400)}`,
  );
}

/**
 * Ask the model for one corrected patch on top of the PR branch and push it.
 * Returns true when pushed, or why not.
 */
async function repairFromCi(
  fix: LoadedFix,
  gh: GithubClient,
  failures: string,
): Promise<true | string> {
  const { incident } = fix;
  const { project } = incident;
  if (!fix.branch) return "the PR branch is unknown";
  const secrets = await getSecrets(incident.workspaceId);
  if (!secrets.llm) return "no AI provider is configured";

  const events = await prisma.event.findMany({
    where: { incidentId: incident.id },
    orderBy: { occurredAt: "desc" },
    take: 6,
  });
  // Context from the PR branch, so the model sees (and edits) the already-patched files.
  const context = await buildRepoContext(
    gh,
    { ...project, defaultBranch: fix.branch },
    (events[0]?.frames as never) ?? [],
    incident.route,
  );
  const llm = createLlmClient(secrets.llm);
  const messages: ChatTurn[] = [
    {
      role: "user",
      content: `${buildUserPrompt({ incident, project, events, context, githubAvailable: true })}\n\n${buildCiRepairPrompt({ diff: fix.diff ?? "", failures })}`,
    },
  ];
  let result = await llm.diagnose({ system: SYSTEM_PROMPT, messages });
  if (!result.diagnosis.fix) return "Hotfix thinks the failure isn't caused by its change";
  const fetchFile = (path: string) =>
    gh.getFile(project.repoOwner, project.repoName, path, context.baseSha);
  let check = await validateEdits(result.diagnosis.fix.edits, context, fetchFile);
  if (!check.ok) {
    messages.push({ role: "assistant", content: result.rawText });
    messages.push({ role: "user", content: buildRepairPrompt(check.errors) });
    result = await llm.diagnose({ system: SYSTEM_PROMPT, messages });
    if (!result.diagnosis.fix) return "Hotfix thinks the failure isn't caused by its change";
    check = await validateEdits(result.diagnosis.fix.edits, context, fetchFile);
  }
  if (!check.ok) return `the corrected patch didn't apply (${check.errors[0]})`;
  if (suspiciousAdditions(check.fix.diff).length) return "the corrected patch needs a human review";

  const current: Record<string, string | null> = {};
  for (const f of context.files) current[f.path] = f.content;
  const patched = applyEdits(current, check.fix.edits);
  const headSha = await gh.commitFiles({
    owner: project.repoOwner,
    repo: project.repoName,
    baseSha: context.baseSha,
    branch: fix.branch,
    message: "fix: address CI failure\n\nHotfix: corrected patch after the first CI run failed.",
    files: patched.map((p) => ({ path: p.path, content: p.after })),
  });

  // The whole PR as one diff against the base branch.
  const edits = [...((fix.edits as unknown as FileEdit[]) ?? []), ...check.fix.edits];
  const paths = [...new Set(edits.map((e) => e.path))];
  const full = await Promise.all(
    paths.map(async (path) => ({
      path,
      before: await gh.getFile(project.repoOwner, project.repoName, path, project.defaultBranch),
      after: (await gh.getFile(project.repoOwner, project.repoName, path, headSha)) ?? "",
    })),
  );
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.fix.updateMany({
      where: pendingHead(fix),
      data: {
        edits: edits as unknown as Prisma.InputJsonValue,
        diff: toUnifiedDiff(full.filter((f) => f.before !== f.after)),
        headSha,
        ciAttempts: { increment: 1 },
        ...startCiFields(),
      },
    });
    if (!count) return "the PR changed during repair";
    await startCiWatch(fix.id, headSha, tx);
    return true as const;
  });
}
