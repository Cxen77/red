import { type Prisma, prisma } from "@hotfix/db";
import type { FileEdit, Reproduction, ReproductionRun } from "@hotfix/shared";
import { applyEdits, PatchError } from "@hotfix/shared/patch";
import { captureForWorkspace } from "../../lib/analytics";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { shaOf } from "../deploys/deploys.service";
import { githubForProject } from "../github/github.app";
import { type GithubClient, TarballTooLargeError } from "../github/github.client";
import { enqueue } from "../jobs/queue";
import { maxTarballBytes, type SandboxResult, type SandboxRunner, tail } from "./runner";
import { sandboxRunnerFor } from "./sandbox.service";

/** A reproduction must fail this many times out of this many; the fix must pass every time. */
export const REPRODUCTION_RUNS = 3;

const VALUE =
  /(["'`])(?:(?!\1)[^\n]){0,200}\1|\b[0-9a-f]{8}-[0-9a-f-]{27,}\b|\b[0-9a-f]{12,}\b|\bc[a-z0-9]{20,}\b|-?\b\d+(?:\.\d+)?\b/gi;
const NOT_A_MESSAGE_LINE = /^\s*(→|\d+\s|at\s)|\.(?:[cm]?[jt]sx?|py|go|rb):\d|^\s*$/;

/** The fixed parts of a message line, with ids, numbers and quoted values cut out. */
function literalChunks(line: string): string[] {
  return line
    .split(VALUE)
    .filter((part, i) => i % 2 === 0 && part !== undefined)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);
}

/**
 * Does test output show the production error? Same error type (unless it's plain "Error"),
 * and the fixed parts of the first meaningful message lines appear in order.
 */
export function matchesProductionError(
  output: string,
  errorType: string | null,
  message: string,
): boolean {
  if (
    errorType &&
    errorType !== "Error" &&
    !new RegExp(`\\b${errorType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(output)
  )
    return false;
  const lines = message
    .split("\n")
    .filter((l) => !NOT_A_MESSAGE_LINE.test(l))
    .map(literalChunks)
    .filter((chunks) => chunks.join("").length >= 12)
    .slice(0, 3);
  const haystack = output.toLowerCase();
  if (lines.length === 0) {
    const first =
      message
        .split("\n")
        .find((l) => l.trim())
        ?.trim() ?? "";
    return first.length > 0 && output.includes(first);
  }
  return lines.every((chunks) => {
    let from = 0;
    for (const chunk of chunks) {
      const at = haystack.indexOf(chunk.toLowerCase(), from);
      if (at === -1) return false;
      from = at + chunk.length;
    }
    return true;
  });
}

/** The HTTP status a failing test received, from vitest, jest or supertest assertion output. */
export function receivedStatuses(output: string): number[] {
  const found: number[] = [];
  for (const re of [
    /expected (\d{3}) to (?:be|equal|deeply equal|strictly equal)\b/g,
    /Received:\s+(\d{3})\b/g,
    /expected \d{3} "[^"]*", got (\d{3})\b/g,
  ])
    for (const m of output.matchAll(re)) found.push(Number(m[1]));
  return found;
}

/**
 * Some production errors only surface as an HTTP status (the app turns them into a 413 or a
 * 502 response), so the test sees the status, not the error. That counts when the test
 * received the exact error status production reported.
 */
export function matchesProductionStatus(output: string, status: number | null | undefined) {
  return !!status && status >= 400 && receivedStatuses(output).includes(status);
}

function statusOf(metadata: unknown): number | null {
  const status = (metadata as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

/** Turn a sandbox result into a ReproductionRun. */
export function judgeRun(
  result: SandboxResult,
  errorType: string | null,
  message: string,
  status?: number | null,
): ReproductionRun {
  const tests = result.steps.filter((s) => s.name === "test");
  const setupFailed = result.steps.find((s) => s.name !== "test" && s.exitCode !== 0);
  if (result.status === "error" || setupFailed || tests.length === 0) {
    return {
      status: "error",
      runs: [],
      output: setupFailed?.output ?? "",
      error:
        result.error ??
        (setupFailed
          ? `${setupFailed.name} failed (\`${setupFailed.command}\` exited ${setupFailed.exitCode})`
          : "the project has no test command"),
    };
  }
  // Any uncaught error comes back as a 500, so when production knows which error it was, a 500
  // alone doesn't show it: the test has to hit that error.
  const statusCounts = status !== 500 || !errorType;
  const runs = tests.map((s) => ({
    exitCode: s.exitCode,
    matched:
      s.exitCode !== 0 &&
      (matchesProductionError(s.output, errorType, message) ||
        (statusCounts && matchesProductionStatus(tail(s.output), status))),
  }));
  const shown = tests.find((s) => s.exitCode !== 0) ?? tests[tests.length - 1]!;
  return {
    status: runs.every((r) => r.exitCode === 0) ? "passed" : "failed",
    runs,
    output: tail(shown.output, 40, 3000),
  };
}

const short = (sha: string | null) => sha?.slice(0, 7) ?? "?";

/** The verdict for a before run (and the after run, when there is one). */
export function classify(
  before: ReproductionRun,
  after: ReproductionRun | null,
): Pick<Reproduction, "status"> & { detail: string } {
  const n = before.runs.length;
  const matched = before.runs.filter((r) => r.matched).length;
  const passed = before.runs.filter((r) => r.exitCode === 0).length;
  if (before.status === "error")
    return { status: "error", detail: before.error ?? "the run didn't finish" };
  if (passed === n) return { status: "not_reproduced", detail: "the test passed without the fix" };
  if (matched > 0 && matched < n)
    return {
      status: "flaky",
      detail: `the test failed with the production error in ${matched} of ${n} runs`,
    };
  if (matched === 0)
    return {
      status: "different_failure",
      detail: "the test failed, but not with the production error",
    };
  if (!after) return { status: "error", detail: "the patched run didn't happen" };
  if (after.status === "error")
    return { status: "error", detail: `the patched run didn't finish: ${after.error ?? ""}` };
  const fixed = after.runs.filter((r) => r.exitCode === 0).length;
  if (fixed < after.runs.length)
    return {
      status: "fix_failed",
      detail: `the patch made the test pass in ${fixed} of ${after.runs.length} runs`,
    };
  return { status: "reproduced", detail: "" };
}

export function reproductionSummary(
  r: Pick<Reproduction, "status" | "revision" | "testPath">,
  detail = "",
) {
  const at = r.revision ? ` on ${short(r.revision)}` : "";
  switch (r.status) {
    case "reproduced":
      return `Reproduced: the regression test failed ${REPRODUCTION_RUNS}/${REPRODUCTION_RUNS} times${at} with the production error, and passed ${REPRODUCTION_RUNS}/${REPRODUCTION_RUNS} times with the patch`;
    case "no_sandbox":
      return "Original failure not reproduced (no sandbox configured)";
    case "no_test":
      return "Original failure not reproduced (no regression test was written)";
    case "not_reproduced":
      return `Original failure not reproduced: ${detail}${at}`;
    case "different_failure":
      return `Original failure not reproduced: ${detail}${at}`;
    case "flaky":
      return `Not reproduced reliably: ${detail}${at}`;
    case "fix_failed":
      return `Reproduced${at}, but ${detail}`;
    case "error":
      return `Reproduction didn't finish: ${detail}`;
  }
}

/** Only a full reproduction with a passing patch counts as a verified incident fix. */
export function isVerifiedFix(r: Pick<Reproduction, "status"> | null | undefined): boolean {
  return r?.status === "reproduced";
}

async function loadFix(fixId: string) {
  return prisma.fix.findUnique({
    where: { id: fixId },
    include: {
      incident: {
        include: {
          project: true,
          events: { orderBy: { occurredAt: "desc" }, take: 6 },
        },
      },
    },
  });
}
type LoadedFix = NonNullable<Awaited<ReturnType<typeof loadFix>>>;

/** The revision production ran: the newest event's release when it's a commit, else the default branch. */
export function productionRevision(events: { release: string | null }[]): string | null {
  for (const e of events) {
    const sha = e.release ? shaOf(e.release) : null;
    if (sha) return sha;
  }
  return null;
}

/** A platform release (a Vercel deployment) whose commit Hotfix looked up. */
async function resolvedRevision(projectId: string, events: { release: string | null }[]) {
  const releases = [...new Set(events.map((e) => e.release).filter((r): r is string => !!r))];
  if (!releases.length || !projectId) return null;
  const deploy = await prisma.deploy.findFirst({
    where: {
      projectId,
      release: { in: releases.map((r) => r.trim().slice(0, 120)) },
      sha: { not: null },
    },
    orderBy: { at: "desc" },
    select: { sha: true },
  });
  return deploy?.sha ?? null;
}

/** Throws TarballTooLargeError past the size limit. */
function tarballAt(gh: GithubClient, owner: string, repo: string, ref: string) {
  return gh.downloadTarball(owner, repo, ref, maxTarballBytes());
}

/**
 * Prove the bug, then prove the fix:
 *  1. the model's regression test on the revision production ran must fail, every time, with the
 *     production error;
 *  2. when production ran an older commit, the test must still fail on the PR's base without
 *     the patch (else the base already fixed it);
 *  3. the same test with the patch applied (on the PR's base) must pass every time.
 */
export async function runReproduction(
  fix: LoadedFix,
  gh: GithubClient,
  runner: SandboxRunner,
): Promise<Reproduction> {
  const { incident } = fix;
  const { project } = incident;
  const testPath = fix.testPath!;
  const test = { path: testPath, content: fix.testContent ?? "" };
  const commands = { install: project.checkInstall, build: null, test: project.checkTest };
  const owner = project.repoOwner;
  const repo = project.repoName;
  const message = incident.events[0]?.message ?? incident.message;
  const errorType = incident.events[0]?.errorType ?? incident.errorType;
  const prodStatus = statusOf(incident.events[0]?.metadata);

  const head = await gh.getBranchSha(owner, repo, project.defaultBranch);
  let revision =
    productionRevision(incident.events) ?? (await resolvedRevision(project.id, incident.events));
  let revisionSource: Reproduction["revisionSource"] = "release";
  let tarball: ArrayBuffer | null = null;
  if (revision) {
    tarball = await tarballAt(gh, owner, repo, revision).catch((err) => {
      // The default branch would be just as large.
      if (err instanceof TarballTooLargeError) throw err;
      logger.info("release isn't a commit in the repo", { revision, err });
      return null;
    });
  }
  if (!tarball) {
    revision = head;
    revisionSource = "default_branch";
    tarball = await tarballAt(gh, owner, repo, head);
  }

  const beforeResult = await runner.run({
    tarball,
    commands,
    changedFiles: [testPath],
    overlay: [test],
    testRuns: REPRODUCTION_RUNS,
  });
  const before = judgeRun(beforeResult, errorType, message, prodStatus);
  let after: ReproductionRun | null = null;
  let control: ReproductionRun | null = null;
  if (before.runs.length > 0 && before.runs.every((r) => r.matched)) {
    // Reproduced: apply the patch on the PR's base and run the same test.
    const edits = fix.edits as unknown as FileEdit[];
    const files: Record<string, string | null> = {};
    for (const path of new Set(edits.map((e) => e.path)))
      files[path] = await gh.getFile(owner, repo, path, head);
    let patched: { path: string; after: string }[];
    try {
      patched = applyEdits(files, edits);
    } catch (err) {
      if (!(err instanceof PatchError)) throw err;
      after = {
        status: "error",
        runs: [],
        output: "",
        error: `the patch no longer applies (${err.message})`,
      };
      patched = [];
    }
    // Production ran an older commit: the test must still fail on the PR's base without the
    // patch, or the base already fixed the bug and the patch can't take the credit.
    if (!after && revision !== head) {
      const headTarball = await tarballAt(gh, owner, repo, head);
      control = judgeRun(
        await runner.run({
          tarball: headTarball,
          commands,
          changedFiles: [testPath],
          overlay: [test],
          testRuns: 1,
        }),
        errorType,
        message,
        prodStatus,
      );
      tarball = headTarball;
    }
    if (!after && control?.status === "passed") {
      return {
        status: "not_reproduced",
        summary: `Not proven: the regression test failed on ${short(revision)} with the production error, but already passes on ${short(head)} without the patch`,
        revision,
        revisionSource,
        testPath,
        runner: runner.name,
        before,
        after: null,
        control,
        at: new Date().toISOString(),
      };
    }
    if (!after && control?.status === "error") after = control;
    if (!after) {
      const afterResult = await runner.run({
        tarball,
        commands,
        changedFiles: [testPath],
        overlay: [...patched.map((p) => ({ path: p.path, content: p.after })), test],
        testRuns: REPRODUCTION_RUNS,
      });
      after = judgeRun(afterResult, errorType, message, prodStatus);
    }
  }
  const verdict = classify(before, after);
  const base = { revision, testPath };
  return {
    status: verdict.status,
    summary: reproductionSummary({ ...base, status: verdict.status }, verdict.detail),
    revision,
    revisionSource,
    testPath,
    runner: runner.name,
    before,
    after,
    control,
    at: new Date().toISOString(),
  };
}

function skipped(status: "no_sandbox" | "no_test"): Reproduction {
  return {
    status,
    summary: reproductionSummary({ status, revision: null, testPath: null }),
    revision: null,
    revisionSource: null,
    testPath: null,
    runner: null,
    before: null,
    after: null,
    at: new Date().toISOString(),
  };
}

/**
 * Job: reproduce, store the result, then either open the PR (verified and auto-open allowed) or
 * hand the incident to a human.
 */
export async function reproduceFix(fixId: string): Promise<void> {
  const fix = await loadFix(fixId);
  if (fix?.status !== "ready") return;
  const { incident } = fix;
  const { project } = incident;
  const runner = project.checkTest ? await sandboxRunnerFor(incident.workspaceId) : null;

  let reproduction: Reproduction;
  if (!fix.testPath || !fix.testContent) reproduction = skipped("no_test");
  else if (!runner) reproduction = skipped("no_sandbox");
  else {
    await logActivity(
      incident.id,
      "fix.ready",
      `Reproducing the failure in a sandbox (${runner.name}) before opening a PR`,
    );
    const gh = await githubForProject(project);
    reproduction = await runReproduction(fix, gh, runner);
  }

  const verified = isVerifiedFix(reproduction);
  const openNow = verified && fix.autoOpen;
  const stored = await prisma.$transaction(async (tx) => {
    const { count } = await tx.fix.updateMany({
      where: { id: fix.id, status: "ready" },
      data: { reproduction: reproduction as unknown as Prisma.InputJsonValue },
    });
    if (!count) return false;
    const { count: waiting } = await tx.incident.updateMany({
      where: { id: incident.id, status: "open", stage: "reproducing" },
      data: { stage: openNow ? "fixing" : "fix_ready" },
    });
    await logActivity(
      incident.id,
      verified ? "fix.reproduced" : "fix.not_reproduced",
      reproduction.summary,
      { db: tx },
    );
    // Resolved or ignored while the sandbox ran: keep the result, rest at "fix_ready" so nothing
    // is left spinning if it is reopened, and open no PR and send nothing. A stage something
    // else set meanwhile (a new analysis) is left alone.
    if (!waiting) {
      await tx.incident.updateMany({
        where: { id: incident.id, stage: "reproducing" },
        data: { stage: "fix_ready" },
      });
      return true;
    }
    if (openNow) await enqueue("open_pull_request", { fixId: fix.id }, { db: tx });
    else
      await enqueue(
        "notify",
        verified && !project.autoOpenPr
          ? { incidentId: incident.id, kind: "diagnosed", fixId: fix.id }
          : {
              incidentId: incident.id,
              kind: "handoff",
              fixId: fix.id,
              // Verified but not opened: the analysis held it (evidence or risky additions).
              reason: verified ? "held" : "not_reproduced",
            },
        { db: tx },
      );
    return true;
  });
  if (!stored) logger.info("fix changed during reproduction", { fixId });
  else
    captureForWorkspace(incident.workspaceId, "fix_reproduction_completed", {
      status: reproduction.status,
      verified,
    });
}

/**
 * After a corrected patch was pushed to the PR: run the regression test again on the new head
 * (which carries the test and both patches), so "with the fix" describes the code in the PR.
 */
export async function recheckAfterRepair(fixId: string, headSha: string): Promise<void> {
  const fix = await loadFix(fixId);
  const previous = (fix?.reproduction as unknown as Reproduction | null) ?? null;
  if (!fix?.testPath || !previous?.before || previous.status !== "reproduced") return;
  const { incident } = fix;
  const { project } = incident;
  const runner = project.checkTest ? await sandboxRunnerFor(incident.workspaceId) : null;
  let after: ReproductionRun;
  try {
    if (!runner) throw new Error("no sandbox is configured anymore");
    const gh = await githubForProject(project);
    const result = await runner.run({
      tarball: await tarballAt(gh, project.repoOwner, project.repoName, headSha),
      commands: { install: project.checkInstall, build: null, test: project.checkTest },
      changedFiles: [fix.testPath],
      testRuns: REPRODUCTION_RUNS,
    });
    after = judgeRun(
      result,
      incident.events[0]?.errorType ?? incident.errorType,
      incident.events[0]?.message ?? incident.message,
      statusOf(incident.events[0]?.metadata),
    );
  } catch (err) {
    // The old "passes with the patch" was about the previous patch; it can't stand for this one.
    logger.warn("could not re-run the regression test after the repair", { fixId, err });
    after = {
      status: "error",
      runs: [],
      output: "",
      error: `couldn't re-run it on the corrected patch (${(err as Error).message})`,
    };
  }
  const verdict = classify(previous.before, after);
  const reproduction: Reproduction = {
    ...previous,
    after,
    status: verdict.status,
    summary: reproductionSummary({ ...previous, status: verdict.status }, verdict.detail),
    at: new Date().toISOString(),
  };
  await prisma.fix.updateMany({
    where: { id: fix.id, headSha },
    data: { reproduction: reproduction as unknown as Prisma.InputJsonValue },
  });
  if (verdict.status !== "reproduced" && fix.prNumber)
    await githubForProject(project)
      .then((gh) =>
        gh.addLabels(project.repoOwner, project.repoName, fix.prNumber!, [
          "incident-fix-unverified",
        ]),
      )
      .catch(() => {});
  if (verdict.status !== "reproduced")
    await logActivity(
      incident.id,
      "fix.not_reproduced",
      `After the CI repair: ${reproduction.summary}`,
    );
}
