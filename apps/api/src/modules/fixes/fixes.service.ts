import { type FixStatus, type IncidentStage, type Prisma, prisma } from "@hotfix/db";
import {
  type FileEdit,
  formatShortId,
  type Reproduction,
  type ReproductionRun,
  shortSlug,
  truncate,
} from "@hotfix/shared";
import { applyEdits, diffStats, PatchError, protectedPathReason } from "@hotfix/shared/patch";
import { appUrl } from "../../config/env";
import { captureFixMerged, captureForWorkspace, type Via } from "../../lib/analytics";
import { badRequest, HttpError, notFound } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { githubForProject } from "../github/github.app";
import { enqueue } from "../jobs/queue";
import { ciAllowsMerge } from "../notifications/message";
import { removeFixActions } from "../notifications/notifications.service";
import { startCiFields, startCiWatch } from "./ci";
import { scheduleDeployChecks } from "./verify";

async function loadFix(fixId: string) {
  const fix = await prisma.fix.findUnique({
    where: { id: fixId },
    include: { incident: { include: { project: true } }, analysis: true },
  });
  if (!fix) throw notFound("Fix");
  return fix;
}

export function branchName(seq: number, title: string): string {
  return `hotfix/${formatShortId(seq).toLowerCase()}-${shortSlug(title, 40)}`;
}

const RUN_ICON = { passed: "✅", failed: "❌", error: "⚠️" } as const;

function runLine(run: ReproductionRun | null, expect: "fail" | "pass"): string {
  if (!run) return "Not run";
  if (run.status === "error") return `⚠️ Didn't finish: ${run.error ?? "unknown error"}`;
  const n = run.runs.length;
  const failed = run.runs.filter((r) => r.exitCode !== 0).length;
  const matched = run.runs.filter((r) => r.matched).length;
  if (expect === "fail")
    return `${RUN_ICON[run.status]} Failed ${failed}/${n} runs${failed ? `, ${matched}/${n} with the production error` : ""}`;
  return `${RUN_ICON[run.status]} Passed ${n - failed}/${n} runs`;
}

function ciCell(ciStatus: string | null, ciSummary: string | null): string {
  switch (ciStatus) {
    case "passed":
      return `✅ ${ciSummary ?? "CI passed"}`;
    case "failed":
      return `❌ ${(ciSummary ?? "CI failed").split("\n")[0]}`;
    case "none":
      return "⚪ No CI checks ran";
    case "unknown":
      return `⚠️ Unknown: ${(ciSummary ?? "").split("\n")[0]}`;
    default:
      return "⏳ Waiting for CI";
  }
}

/** Before/after/CI table for the PR body. Exported for tests. */
export function verificationSection(input: {
  reproduction: Reproduction | null;
  testPath: string | null;
  ciStatus: string | null;
  ciSummary: string | null;
}): string {
  const r = input.reproduction;
  const verified = r?.status === "reproduced";
  const lines: string[] = ["### Verification"];
  if (!verified)
    lines.push(
      `> **⚠️ Incident fix unverified.** ${r?.summary ?? "Original failure not reproduced (no sandbox configured)"}. CI passing doesn't show that this patch fixes the incident: the original code passed CI too.`,
    );
  const revision = r?.revision ? `\`${r.revision.slice(0, 7)}\`` : "n/a";
  lines.push(
    "| Step | Result |",
    "| --- | --- |",
    `| Regression test on ${revision}, before the fix | ${runLine(r?.before ?? null, "fail")} |`,
    `| Same test with the fix | ${runLine(r?.after ?? null, "pass")} |`,
    `| CI (full suite) | ${ciCell(input.ciStatus, input.ciSummary)} |`,
  );
  if (input.testPath) lines.push("", `Regression test: \`${input.testPath}\` (part of this PR).`);
  if (r?.revisionSource === "default_branch")
    lines.push(
      "",
      `The incident's events carry no release SHA, so the test ran against the default branch head (${revision}), which may differ from what production was running.`,
    );
  for (const [label, run] of [
    ["Before the fix", r?.before],
    ["With the fix", r?.after],
  ] as const) {
    if (run?.output)
      lines.push(
        "",
        `<details><summary>${label}: test output</summary>\n\n\`\`\`\n${run.output.slice(-2000).replace(/```/g, "ˋˋˋ")}\n\`\`\`\n</details>`,
      );
  }
  return lines.join("\n");
}

export function pullRequestBody(input: {
  shortId: string;
  incidentId: string;
  summary: string | null;
  rootCause: string | null;
  explanation: string | null;
  confidence: number | null;
  occurrences: number;
  model: string | null;
  stats: { additions: number; deletions: number; files: number };
  reproduction?: Reproduction | null;
  testPath?: string | null;
  ciStatus?: string | null;
  ciSummary?: string | null;
}): string {
  const confidence = input.confidence !== null ? `${Math.round(input.confidence * 100)}%` : "n/a";
  return [
    `## 🩹 Hotfix ${input.shortId}`,
    input.summary ?? "",
    "### Root cause",
    input.rootCause ?? "_Not available_",
    "### The fix",
    input.explanation ?? "",
    verificationSection({
      reproduction: input.reproduction ?? null,
      testPath: input.testPath ?? null,
      ciStatus: input.ciStatus ?? null,
      ciSummary: input.ciSummary ?? null,
    }),
    "---",
    `| Confidence | Occurrences | Change |`,
    `| --- | --- | --- |`,
    `| ${confidence} | ${input.occurrences} | +${input.stats.additions} −${input.stats.deletions} in ${input.stats.files} file(s) |`,
    "",
    `[Open incident in Hotfix](${appUrl}/incidents/${input.incidentId})`,
    "",
    `<sub>Opened by [Hotfix](https://github.com/101xAnshu/hotfix), the open-source AI on-call engineer${
      input.model ? ` · diagnosed with \`${input.model}\`` : ""
    }. Review before merging.</sub>`,
  ].join("\n\n");
}

/**
 * Another name for the regression test in the same folder, still named like a test:
 * `checkout.test.ts` → `checkout_hotfix_hf_00p.test.ts`, `test_cart.py` → `test_cart_hotfix_hf_00p.py`.
 */
export function alternateTestPath(path: string, shortId: string, n = 1): string {
  const tag = `hotfix_${shortId.toLowerCase().replace(/\W+/g, "_")}${n > 1 ? `_${n}` : ""}`;
  const slash = path.lastIndexOf("/") + 1;
  const [dir, name] = [path.slice(0, slash), path.slice(slash)];
  const marker = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|_test\.(?:go|py)|_spec\.rb)$/.exec(name);
  if (marker) return `${dir}${name.slice(0, marker.index)}_${tag}${marker[0]}`;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${dir}${name.slice(0, dot)}_${tag}${name.slice(dot)}` : `${dir}${name}_${tag}`;
}

type FixForBody = Awaited<ReturnType<typeof loadFix>>;

function bodyFor(fix: FixForBody) {
  return pullRequestBody({
    shortId: formatShortId(fix.incident.seq),
    incidentId: fix.incident.id,
    summary: fix.analysis?.summary ?? null,
    rootCause: fix.analysis?.rootCause ?? null,
    explanation: fix.explanation,
    confidence: fix.analysis?.confidence ?? null,
    occurrences: fix.incident.occurrences,
    model: fix.analysis?.model ?? null,
    stats: diffStats(fix.diff ?? ""),
    reproduction: (fix.reproduction as unknown as Reproduction | null) ?? null,
    testPath: fix.testPath,
    ciStatus: fix.ciStatus,
    ciSummary: fix.ciSummary,
  });
}

/** Rewrite the PR body with the latest verification results (after CI finishes). Best effort. */
export async function refreshPullRequestBody(fixId: string): Promise<void> {
  try {
    const fix = await loadFix(fixId);
    if (!fix.prNumber) return;
    const gh = await githubForProject(fix.incident.project);
    await gh.updatePullRequestBody(
      fix.incident.project.repoOwner,
      fix.incident.project.repoName,
      fix.prNumber,
      bodyFor(fix),
    );
  } catch (err) {
    logger.warn("could not update the PR body", { fixId, err });
  }
}

/** Create a branch + commit + PR for a ready fix. Re-applies the edits on the latest base branch. */
export async function openPullRequest(fixId: string): Promise<void> {
  const fix = await loadFix(fixId);
  const { incident } = fix;
  const { project } = incident;
  if (fix.status !== "ready" && fix.status !== "failed") return;

  // Resolved or ignored after the PR was queued: don't open it. The patch stays ready, and the
  // incident leaves "fixing" so nothing is left spinning if it is reopened.
  if (incident.status !== "open") {
    await prisma.incident.updateMany({
      where: { id: incident.id, stage: "fixing" },
      data: { stage: "fix_ready" },
    });
    await logActivity(
      incident.id,
      "fix.ready",
      `Pull request not opened: the incident is ${incident.status}. Reopen it to open one.`,
    );
    return;
  }
  const gh = await githubForProject(project);
  const owner = project.repoOwner;
  const repo = project.repoName;
  const shortId = formatShortId(incident.seq);
  // Not over a stage another run of this job already reached (a PR opened, or merged since).
  await prisma.incident.updateMany({
    where: { id: incident.id, stage: { notIn: ["pr_open", "needs_human", "merged", "recovered"] } },
    data: { stage: "fixing" },
  });
  // Later stage changes leave "fixing" whatever the status (a person may resolve the incident
  // while the PR is being made), but never overwrite a stage something else set meanwhile.
  const fixing = { id: incident.id, stage: "fixing" as const };

  const baseSha = await gh.getBranchSha(owner, repo, project.defaultBranch);
  const edits = fix.edits as unknown as FileEdit[];
  // Defense in depth: never commit to protected paths, whatever is stored in the database.
  const blocked = edits.find((e) => e.path.includes("..") || protectedPathReason(e.path));
  if (blocked) {
    const message = `Refusing to commit to ${blocked.path}: it is a protected path.`;
    await prisma.fix.update({ where: { id: fix.id }, data: { status: "failed", error: message } });
    await prisma.incident.updateMany({ where: fixing, data: { stage: "failed" } });
    await logActivity(incident.id, "pr.failed", message);
    return;
  }
  const files: Record<string, string | null> = {};
  for (const path of new Set(edits.map((e) => e.path)))
    files[path] = await gh.getFile(owner, repo, path, baseSha);

  let patched: ReturnType<typeof applyEdits>;
  try {
    patched = applyEdits(files, edits);
  } catch (err) {
    if (!(err instanceof PatchError)) throw err;
    const message = `The code changed since the analysis, so the patch no longer applies (${err.message}). Re-run the analysis.`;
    await prisma.fix.update({ where: { id: fix.id }, data: { status: "failed", error: message } });
    await prisma.incident.updateMany({ where: fixing, data: { stage: "failed" } });
    await logActivity(incident.id, "pr.failed", message);
    if (await incidentIsOpen(incident.id))
      await enqueue("notify", { incidentId: incident.id, kind: "failed" });
    return;
  }

  const title = fix.analysis?.title ?? incident.title;
  const branch = branchName(incident.seq, title);
  let reproduction = (fix.reproduction as unknown as Reproduction | null) ?? null;
  // The regression test ships in the PR as a new file. If its path was taken since the analysis,
  // it goes next to it under another test name; a proof without its test isn't a proof.
  let testPath = fix.testPath;
  const testFile: { path: string; content: string }[] = [];
  if (fix.testPath && fix.testContent) {
    const candidates = [
      fix.testPath,
      ...[1, 2, 3].map((n) => alternateTestPath(fix.testPath!, shortId, n)),
    ];
    for (const candidate of candidates) {
      if (candidate in files || (await gh.getFile(owner, repo, candidate, baseSha)) !== null)
        continue;
      testPath = candidate;
      testFile.push({ path: candidate, content: fix.testContent });
      break;
    }
    if (!testFile.length && reproduction?.status === "reproduced")
      reproduction = {
        ...reproduction,
        status: "error",
        summary: `Reproduction didn't finish: ${fix.testPath} already exists on ${project.defaultBranch}, so the regression test isn't in this PR`,
      };
  }
  const verified = reproduction?.status === "reproduced";
  const headSha = await gh.commitFiles({
    owner,
    repo,
    baseSha,
    branch,
    message:
      `fix: ${truncate(title, 60)}\n\nHotfix ${shortId}: ${fix.analysis?.summary ?? incident.message}`.slice(
        0,
        2000,
      ),
    files: [...patched.map((p) => ({ path: p.path, content: p.after })), ...testFile],
  });

  const pr = await gh.openPullRequest({
    owner,
    repo,
    head: branch,
    base: project.defaultBranch,
    title: `fix: ${truncate(title, 68)}`,
    draft: project.draftPr,
    body: bodyFor({
      ...fix,
      testPath,
      reproduction: reproduction as unknown as typeof fix.reproduction,
      ciStatus: "pending",
      ciSummary: null,
    }),
    labels: verified ? ["hotfix"] : ["hotfix", "incident-fix-unverified"],
  });

  await prisma.$transaction(async (tx) => {
    await tx.fix.update({
      where: { id: fix.id },
      data: {
        status: "pr_open",
        branch,
        headSha,
        testPath,
        reproduction: reproduction as unknown as Prisma.InputJsonValue,
        prNumber: pr.number,
        prUrl: pr.url,
        error: null,
        ciAttempts: 0,
        ...startCiFields(),
      },
    });
    // The PR exists now, so the incident waits on it even if a person resolved it meanwhile.
    await tx.incident.updateMany({ where: fixing, data: { stage: "pr_open" } });
    await startCiWatch(fix.id, headSha, tx);
  });
  await logActivity(incident.id, "pr.opened", `Opened PR #${pr.number}, waiting for CI`, {
    metadata: { url: pr.url },
  });
  captureForWorkspace(incident.workspaceId, "fix_pr_opened", { has_test: !!testPath });
}

async function latestFix(
  workspaceId: string,
  incidentId: string,
  statuses: ("ready" | "pr_open" | "failed")[],
) {
  const incident = await prisma.incident.findFirst({
    where: { id: incidentId, workspaceId },
    select: { id: true },
  });
  if (!incident) throw notFound("Incident");
  const fix = await prisma.fix.findFirst({
    where: { incidentId, status: { in: statuses } },
    orderBy: { createdAt: "desc" },
  });
  return fix;
}

export async function requestOpenPullRequest(
  workspaceId: string,
  incidentId: string,
  actor: string,
  fixId?: string,
) {
  const fix = fixId
    ? await prisma.fix.findFirst({
        where: {
          id: fixId,
          incidentId,
          incident: { workspaceId },
          status: { in: ["ready", "failed"] },
        },
      })
    : await latestFix(workspaceId, incidentId, ["ready", "failed"]);
  if (!fix) throw badRequest("There is no patch ready to open as a pull request");
  const incidentRow = await prisma.incident.findUniqueOrThrow({
    where: { id: incidentId },
    include: { project: true },
  });
  await githubForProject(incidentRow.project);
  if (fix.status === "failed")
    await prisma.fix.update({ where: { id: fix.id }, data: { status: "ready", error: null } });
  // Asking for the PR reopens a resolved or ignored incident: Hotfix only opens PRs for open ones.
  // One step, so a double click can't queue the PR twice.
  const { count } = await prisma.incident.updateMany({
    where: { id: incidentId, stage: { notIn: ["queued", "analyzing", "reproducing", "fixing"] } },
    data: { stage: "fixing", status: "open", resolvedAt: null },
  });
  if (!count) throw badRequest("Hotfix is already working on this incident");
  await logActivity(
    incidentId,
    "fix.ready",
    incidentRow.status === "open"
      ? "Pull request requested"
      : `Reopened (was ${incidentRow.status}) and pull request requested`,
    { actor },
  );
  await enqueue("open_pull_request", { fixId: fix.id });
}

async function claimFixAction(id: string, actionClaim: "merge" | "dismiss", status: FixStatus) {
  const actionClaimAt = new Date();
  const owner = { id, status, actionClaim, actionClaimAt };
  const { count } = await prisma.fix.updateMany({
    where: {
      id,
      status,
      OR: [
        { actionClaim: null },
        { actionClaimAt: { lt: new Date(actionClaimAt.getTime() - 120_000) } },
      ],
    },
    data: { actionClaim, actionClaimAt },
  });
  if (!count) throw badRequest("Another action on this fix is in progress");
  return owner;
}

const clearClaim = { actionClaim: null, actionClaimAt: null };

/**
 * Locks the incident row for the rest of the transaction. Closing two of an incident's PRs at
 * once (two workers, or a dismiss during a sync) otherwise each sees the other PR still open
 * and neither resets the stage. Take it after updating the fix row, the same order as mergeFix
 * (fix, then incident), so the two can't deadlock.
 */
export async function lockIncident(tx: Prisma.TransactionClient, incidentId: string) {
  await tx.$queryRaw`SELECT id FROM "Incident" WHERE id = ${incidentId} FOR UPDATE`;
}

/**
 * Put an incident that is waiting on PRs on the newest PR still open: "needs_human" if its CI
 * failed, else "pr_open", or "diagnosed" when none is open. Used when a patch or PR goes away
 * and when CI finishes, so an older PR whose CI failed doesn't count once a newer one is open.
 * Only from the `waiting` stages, so a later merge, recovery or new analysis is never undone,
 * and only while the incident is open: one a person resolved or ignored stays as they left it.
 * Call after lockIncident, so the open PRs can't change underneath.
 */
export async function settleWaitingStage(
  tx: Prisma.TransactionClient,
  incidentId: string,
  waiting: IncidentStage[],
): Promise<{ waiting: boolean; newestOpenFixId: string | null }> {
  const newest = await tx.fix.findFirst({
    where: { incidentId, status: "pr_open" },
    // id breaks ties, so two PRs created in the same millisecond always settle the same way.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, ciStatus: true },
  });
  const stage: IncidentStage = !newest
    ? "diagnosed"
    : newest.ciStatus === "failed"
      ? "needs_human"
      : "pr_open";
  const { count } = await tx.incident.updateMany({
    where: { id: incidentId, status: "open", stage: { in: waiting } },
    data: { stage },
  });
  // Whether the incident is open and still waiting on PRs, and which PR it waits on now.
  return { waiting: count === 1, newestOpenFixId: newest?.id ?? null };
}

/**
 * Put an open incident back on one of its PRs while CI runs there again: stage "pr_open" when
 * it's the newest open PR and the incident is waiting on PRs or finished a re-analysis that
 * opened none ("diagnosed", "failed"). Returns whether the incident now waits on this PR, so
 * the CI result will be sent. Call after lockIncident.
 */
export async function waitOnPullRequest(
  tx: Prisma.TransactionClient,
  incidentId: string,
  fixId: string,
): Promise<boolean> {
  const newest = await tx.fix.findFirst({
    where: { incidentId, status: "pr_open" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (newest?.id !== fixId) return false;
  const { count } = await tx.incident.updateMany({
    where: {
      id: incidentId,
      status: "open",
      stage: { in: ["pr_open", "needs_human", "diagnosed", "failed"] },
    },
    data: { stage: "pr_open" },
  });
  return count === 1;
}

async function incidentIsOpen(incidentId: string) {
  const row = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: { status: true },
  });
  return row?.status === "open";
}

/**
 * Merge the PR behind a fix (squash). Used by the dashboard, Telegram buttons and action links.
 * True when this call recorded the merge; false when it already was merged, or only checked.
 */
export async function mergeFix(
  fixId: string,
  actor: string,
  { syncOnly = false, via = "dashboard" }: { syncOnly?: boolean; via?: Via } = {},
): Promise<boolean> {
  const fix = await loadFix(fixId);
  const { incident } = fix;
  const { project } = incident;
  if (fix.status === "merged") return false;
  if (fix.status !== "pr_open" || !fix.prNumber)
    throw badRequest("This fix doesn't have an open pull request");
  const claim = await claimFixAction(fixId, "merge", "pr_open");
  let finalized = false;
  let mergeSha: string | null = null;
  // When it was merged on GitHub: releases may have shipped it before Hotfix synced.
  let mergedOnGithubAt: Date | null = null;
  let mergedOnGithub = false;
  let withoutCi = false;
  try {
    const gh = await githubForProject(project);
    try {
      const pr = await gh.getPullRequest(project.repoOwner, project.repoName, fix.prNumber);
      if (pr.merged) {
        // Merged on GitHub already: just sync state.
        mergeSha = pr.mergeCommitSha ?? null;
        mergedOnGithubAt = pr.mergedAt ?? null;
        mergedOnGithub = true;
      } else if (pr.state === "closed") {
        throw badRequest(`PR #${fix.prNumber} was closed on GitHub`);
      } else {
        const blocked = mergeBlockedReason(fix, project.requireCi);
        if (blocked) throw badRequest(blocked);
        if (!ciAllowsMerge(fix.ciStatus, project.requireCi, fix.ciSha, pr.headSha)) {
          const followUp = await prisma.$transaction(async (tx) => {
            const { count } = await tx.fix.updateMany({
              where: { ...claim, headSha: fix.headSha, ciSha: fix.ciSha, ciStatus: fix.ciStatus },
              data: { headSha: pr.headSha, ...startCiFields() },
            });
            if (!count) throw badRequest("The CI state changed. Refresh and try again.");
            await startCiWatch(fix.id, pr.headSha, tx);
            // Asking to merge this PR puts the incident back on it, so the result of the new CI
            // run reaches the person who asked. Not over newer work or a newer patch.
            await lockIncident(tx, incident.id);
            return waitOnPullRequest(tx, incident.id, fix.id);
          });
          throw badRequest(
            !followUp
              ? `Checking CI again on PR #${fix.prNumber}. ${incident.status === "open" ? "This incident is on newer work now" : `This incident is ${incident.status}`}, so merge from the incident page once CI passes.`
              : fix.ciStatus === "unknown"
                ? "Checking CI again. Try merging once it finishes."
                : `PR #${fix.prNumber} changed since CI ran; Hotfix will ask again once CI finishes on the new commit`,
          );
        }
        if (syncOnly) return false;
        if (pr.draft)
          await gh.markReadyForReview(project.repoOwner, project.repoName, fix.prNumber);
        const result = await gh.mergePullRequest(
          project.repoOwner,
          project.repoName,
          fix.prNumber,
          `fix: ${truncate(fix.analysis?.title ?? incident.title, 60)} (#${fix.prNumber})`,
          fix.ciSha ?? undefined,
        );
        if (!result.merged) throw new Error("GitHub did not merge the pull request");
        mergeSha = result.sha;
        withoutCi = fix.ciStatus !== "passed";
        if (fix.branch) await gh.deleteBranch(project.repoOwner, project.repoName, fix.branch);
      }
    } catch (err) {
      if (err instanceof HttpError) {
        await logActivity(incident.id, "pr.merge_blocked", err.message, { actor });
        throw err;
      }
      // Only checking the PR (no merge was attempted): don't record a failed merge.
      if (syncOnly)
        throw badRequest(`Couldn't check PR #${fix.prNumber}: ${(err as Error).message}`);
      const status = (err as { status?: number }).status;
      const reason =
        status === 405 || status === 409
          ? "GitHub refused the merge (failing checks, conflicts or branch protection)"
          : (err as Error).message;
      await logActivity(incident.id, "pr.failed", `Merge failed: ${reason}`, { actor });
      logger.warn("merge failed", { fixId, err });
      throw badRequest(`Couldn't merge PR #${fix.prNumber}: ${reason}`);
    }

    const mergedAt = mergedOnGithubAt ?? new Date();
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.fix.updateMany({
        where: claim,
        data: { status: "merged", mergedAt, mergeSha, ...clearClaim },
      });
      if (!count) throw badRequest("Another action on this fix is in progress");
      // Fix merged, recovery unconfirmed: the incident stays open until a release with the
      // merge commit runs without the error (verify.ts), or a person closes it.
      await tx.incident.update({
        where: { id: incident.id },
        data: { stage: "merged", status: "open", resolvedAt: null },
      });
      await enqueue(
        "notify",
        { incidentId: incident.id, kind: "merged", fixId: fix.id },
        { db: tx },
      );
      if (mergeSha) await scheduleDeployChecks(fix.id, project.id, mergedAt, tx);
    });
    finalized = true;
    captureFixMerged(
      incident.workspaceId,
      {
        id: fix.id,
        mergedAt,
        incidentSeenAt: incident.firstSeenAt,
        sample: incident.fingerprint.startsWith("sample:"),
      },
      mergedOnGithub ? "github" : via,
    );
  } finally {
    if (!finalized) await prisma.fix.updateMany({ where: claim, data: clearClaim });
  }
  await logActivity(
    incident.id,
    "pr.merged",
    `Merged PR #${fix.prNumber}${withoutCi ? " without CI results" : ""}. Recovery unconfirmed until a release with it runs clean.`,
    { actor },
  );
  return true;
}

/** Why the merge can't happen with the CI state Hotfix has, or null. */
export function mergeBlockedReason(
  fix: { ciStatus: string | null; prNumber: number | null },
  requireCi: boolean,
): string | null {
  if (fix.ciStatus === "pending")
    return `CI is still running on PR #${fix.prNumber}. Hotfix will ask you to merge when it passes.`;
  if (fix.ciStatus === "failed")
    return `CI failed on PR #${fix.prNumber}. Look at the checks on GitHub; merge there if you're sure.`;
  // "unknown" re-checks CI first (see mergeFix).
  if (requireCi && fix.ciStatus !== "passed" && fix.ciStatus !== "unknown")
    return `This project requires passing CI before merge, and PR #${fix.prNumber} has no CI results. Add CI, or turn off "Require passing CI before merge" in the project settings.`;
  return null;
}

export async function mergeFixForIncident(
  workspaceId: string,
  incidentId: string,
  actor: string,
  syncOnly = false,
) {
  const fix = await latestFix(workspaceId, incidentId, ["pr_open"]);
  if (!fix) throw badRequest("There is no open pull request to merge");
  await mergeFix(fix.id, actor, { syncOnly, via: "dashboard" });
}

/** True when this call dismissed it; false when it already was. */
export async function dismissFix(
  fixId: string,
  actor: string,
  via: Via = "dashboard",
): Promise<boolean> {
  const fix = await loadFix(fixId);
  const { incident } = fix;
  if (fix.status === "dismissed" || fix.status === "closed") return false;
  if (fix.status === "merged") throw badRequest("This fix was already merged");
  if (fix.status !== "pr_open" && fix.status !== "ready" && fix.status !== "failed")
    throw badRequest("This fix can't be dismissed now");

  const claim = await claimFixAction(fixId, "dismiss", fix.status);
  let finalized = false;
  try {
    if (fix.status === "pr_open" && fix.prNumber) {
      const gh = await githubForProject(incident.project);
      const { repoOwner, repoName } = incident.project;
      const pr = await gh.getPullRequest(repoOwner, repoName, fix.prNumber);
      if (pr.merged) throw badRequest("This fix was already merged");
      if (pr.state !== "closed") {
        await gh.closePullRequest(repoOwner, repoName, fix.prNumber);
        if ((await gh.getPullRequest(repoOwner, repoName, fix.prNumber)).merged)
          throw badRequest("This fix was already merged");
      }
      if (fix.branch) await gh.deleteBranch(repoOwner, repoName, fix.branch);
    }
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.fix.updateMany({
        where: claim,
        data: { status: fix.status === "pr_open" ? "closed" : "dismissed", ...clearClaim },
      });
      if (!count) throw badRequest("Another action on this fix is in progress");
      await lockIncident(tx, incident.id);
      // Only while the incident is still waiting on a patch or PR. Once another fix moved it on
      // (merged, recovered, a new analysis or reproduction running), dismissing an old patch
      // must not undo that: "merged" is what lets a returning error count as a recurrence.
      // A patch still being reproduced or turned into a PR is what "reproducing" and "fixing"
      // wait on; dismissing it moves the incident on, or it would stay there with nothing running.
      const working: IncidentStage[] = fix.status === "pr_open" ? [] : ["reproducing", "fixing"];
      await settleWaitingStage(tx, incident.id, [
        "fix_ready",
        "pr_open",
        "needs_human",
        "failed",
        ...working,
      ]);
    });
    finalized = true;
  } finally {
    if (!finalized) await prisma.fix.updateMany({ where: claim, data: clearClaim });
  }
  captureForWorkspace(incident.workspaceId, "fix_dismissed", {
    via,
    had_pr: fix.status === "pr_open",
  });
  await removeFixActions(incident.id, [fixId]);
  await logActivity(incident.id, "incident.ignored", "Patch dismissed", { actor });
  return true;
}

export async function dismissFixForIncident(
  workspaceId: string,
  incidentId: string,
  actor: string,
  fixId?: string,
) {
  const fix = fixId
    ? await prisma.fix.findFirst({
        where: {
          id: fixId,
          incidentId,
          incident: { workspaceId },
          status: { in: ["ready", "failed"] },
        },
      })
    : await latestFix(workspaceId, incidentId, ["ready", "pr_open", "failed"]);
  if (!fix) throw badRequest("There is no patch to dismiss");
  await dismissFix(fix.id, actor, "dashboard");
}
