import { type Prisma, prisma } from "@hotfix/db";
import type { Diagnosis, FileEdit, StackFrame, TraceStep } from "@hotfix/shared";
import { framesFromMessage } from "@hotfix/shared/logs";
import {
  applyEdits,
  changedLines,
  editPolicyViolation,
  MAX_CHANGED_LINES,
  PatchError,
  protectedPathReason,
  suspiciousAdditions,
  toUnifiedDiff,
} from "@hotfix/shared/patch";
import { captureForIncident } from "../../lib/analytics";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { deployLabel, findRecentDeploy } from "../deploys/deploys.service";
import { githubForProject } from "../github/github.app";
import { borrowedFrames, relatedIncidents } from "../incidents/related";
import { enqueue } from "../jobs/queue";
import { type ChatTurn, createLlmClient, type LlmClient, LlmError } from "../llm";
import { removeFixActions } from "../notifications/notifications.service";
import { getSecrets } from "../settings/settings.service";
import { buildRepoContext, type RepoContext, TEST_FILE } from "./context";
import { evidenceSummary, UNVERIFIED_CONFIDENCE_CAP, verifyEvidence } from "./evidence";
import { buildRepairPrompt, buildUserPrompt, SYSTEM_PROMPT } from "./prompt";
import { introducedSyntaxErrors } from "./syntax";

/** Regression tests stay small: one focused test file. */
export const MAX_TEST_LINES = 200;

const LINE_PREFIX = /^\s*\d+\| ?/;

/** Models sometimes copy the "  42| " prefixes we add for reference. Strip them if every line has one. */
export function stripLineNumbers(text: string): string {
  const lines = text.split("\n");
  const nonEmpty = lines.filter((l) => l.trim() !== "");
  if (nonEmpty.length === 0 || !nonEmpty.every((l) => LINE_PREFIX.test(l))) return text;
  return lines.map((l) => l.replace(LINE_PREFIX, "")).join("\n");
}

export interface ValidatedFix {
  edits: FileEdit[];
  diff: string;
  /** Changed files whose syntax Hotfix can't parse (e.g. Python, Go). */
  syntaxUnchecked: string[];
}

/** Try to apply the model's edits to the real file contents. Returns per-edit errors on failure. */
export async function validateEdits(
  edits: FileEdit[],
  context: RepoContext,
  fetchFile: (path: string) => Promise<string | null>,
): Promise<{ ok: true; fix: ValidatedFix } | { ok: false; errors: string[] }> {
  const cleaned = edits.map((e) => ({
    path: e.path.replace(/^\.?\/+/, ""),
    search: stripLineNumbers(e.search),
    replace: stripLineNumbers(e.replace),
  }));
  // Only the files the model was shown may change (see packages/shared/src/patch/policy.ts).
  const shown = context.files.map((f) => f.path);
  const violations = [
    ...new Set(cleaned.map((e) => editPolicyViolation(e.path, shown)).filter((v) => v !== null)),
  ];
  if (violations.length) return { ok: false, errors: violations };
  const files: Record<string, string | null> = {};
  for (const f of context.files) files[f.path] = f.content;
  for (const e of cleaned) {
    if (e.path in files) continue;
    files[e.path] = context.allPaths.includes(e.path) ? await fetchFile(e.path) : null;
  }
  try {
    const patched = applyEdits(files, cleaned);
    if (patched.length === 0) return { ok: false, errors: ["The edits don't change anything"] };
    if (patched.some((f) => f.before === null))
      return { ok: false, errors: ["Creating new files is not allowed; edit the files shown"] };
    const diff = toUnifiedDiff(patched);
    const size = changedLines(diff);
    if (size > MAX_CHANGED_LINES)
      return {
        ok: false,
        errors: [
          `The patch changes ${size} lines; keep it under ${MAX_CHANGED_LINES} and fix only the root cause`,
        ],
      };
    // Parse every patched file. Nothing is executed.
    const syntax = introducedSyntaxErrors(patched);
    if (syntax.errors.length)
      return {
        ok: false,
        errors: syntax.errors.map((e) => `The patched code doesn't parse: ${e}`),
      };
    return { ok: true, fix: { edits: cleaned, diff, syntaxUnchecked: syntax.unchecked } };
  } catch (err) {
    if (err instanceof PatchError) return { ok: false, errors: [err.message] };
    throw err;
  }
}

/**
 * The model's regression test: a new test file, named like a test, outside protected paths,
 * small, and parseable. It runs only inside the project's own test command in the sandbox.
 */
export function validateRegressionTest(
  test: { path: string; content: string } | null | undefined,
  context: Pick<RepoContext, "allPaths">,
): { ok: true; test: { path: string; content: string } } | { ok: false; errors: string[] } {
  if (!test)
    return {
      ok: false,
      errors: ["regressionTest is missing; write one that reproduces the failure"],
    };
  const path = test.path.trim().replace(/^\.?\/+/, "");
  const content = stripLineNumbers(test.content);
  const errors: string[] = [];
  if (path.includes("..") || path.startsWith("/") || path.includes("\0"))
    errors.push(`The regression test path ${path} is outside the repository`);
  else if (protectedPathReason(path))
    errors.push(`The regression test can't be written to ${path} (${protectedPathReason(path)})`);
  else if (!TEST_FILE.test(path))
    errors.push(`${path} doesn't look like a test file; name it like the project's existing tests`);
  else if (context.allPaths.includes(path))
    errors.push(`${path} already exists; the regression test must be a new file`);
  const lines = content.split("\n").length;
  if (lines > MAX_TEST_LINES)
    errors.push(`The regression test has ${lines} lines; keep it under ${MAX_TEST_LINES}`);
  if (!content.trim()) errors.push("The regression test is empty");
  if (!errors.length) {
    const syntax = introducedSyntaxErrors([{ path, before: null, after: content }]);
    errors.push(...syntax.errors.map((e) => `The regression test doesn't parse: ${e}`));
  }
  return errors.length ? { ok: false, errors } : { ok: true, test: { path, content } };
}

export async function setFirstAnalysisTitle(
  tx: Prisma.TransactionClient,
  incidentId: string,
  title: string,
) {
  if (title)
    await tx.incident.updateMany({
      where: { id: incidentId, analyses: { none: { status: "completed" } } },
      data: { title: title.slice(0, 140) },
    });
}

async function failAnalysis(
  analysisId: string,
  incidentId: string,
  message: string,
  started: number,
) {
  await prisma.analysis.update({
    where: { id: analysisId },
    data: {
      status: "failed",
      error: message,
      completedAt: new Date(),
      durationMs: Date.now() - started,
    },
  });
  // Out of "analyzing" whatever the status, so nothing is left spinning; not over a stage that
  // something else set meanwhile (a merge, a new analysis).
  await prisma.incident.updateMany({
    where: { id: incidentId, stage: "analyzing" },
    data: { stage: "failed" },
  });
  await logActivity(incidentId, "analysis.failed", message);
}

/** Whether the incident is still open: a person may resolve or ignore it while Hotfix works. */
async function isOpen(incidentId: string) {
  const row = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: { status: true },
  });
  return row?.status === "open";
}

/**
 * The core pipeline step: gather context → ask the model → validate the patch
 * (with one self-repair round) → persist → hand off to PR creation / notifications.
 */
export async function runAnalysis(incidentId: string): Promise<void> {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    include: { project: true, events: { orderBy: { occurredAt: "desc" }, take: 6 } },
  });
  if (!incident) return;
  if (incident.status === "ignored") {
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "idle" } });
    return;
  }

  const { project } = incident;
  const secrets = await getSecrets(incident.workspaceId);
  const started = Date.now();
  const analysis = await prisma.analysis.create({
    data: {
      incidentId,
      status: "running",
      provider: secrets.llm?.provider,
      model: secrets.llm?.model,
    },
  });

  if (!secrets.llm) {
    await failAnalysis(
      analysis.id,
      incidentId,
      "No AI provider configured. Add your API key in Settings → AI provider.",
      started,
    );
    captureForIncident(incidentId, "diagnosis_completed", { outcome: "no_provider" });
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "idle" } });
    await enqueue("notify", { incidentId, kind: "new" });
    return;
  }

  await prisma.incident.update({ where: { id: incidentId }, data: { stage: "analyzing" } });
  await logActivity(incidentId, "analysis.started", `Analyzing with ${secrets.llm.model}`);

  // 1. Repository context (optional: works with just the stack trace too).
  const gh = project.githubInstallationId
    ? await githubForProject(project).catch((err) => {
        logger.warn("github access failed", { incidentId, err });
        return null;
      })
    : null;
  let context: RepoContext | null = null;
  const related = await relatedIncidents(incident);
  const stackFrames = (incident.events[0]?.frames as unknown as StackFrame[] | null) ?? [];
  // All frames inside a library (an ORM, a parser): the message may still name the app's line.
  const ownFrames = stackFrames.some((f) => f.inApp)
    ? stackFrames
    : [...framesFromMessage(incident.events[0]?.message ?? incident.message), ...stackFrames];
  if (gh) {
    try {
      const deploy = await findRecentDeploy(project.id, incident.firstSeenAt);
      context = await buildRepoContext(
        gh,
        project,
        ownFrames.length ? ownFrames : borrowedFrames(related),
        incident.route,
        deploy && { ...deploy, label: deployLabel(deploy) },
      );
    } catch (err) {
      logger.warn("repo context failed", { incidentId, err });
      context = null;
    }
  }

  // 2. Ask the model.
  let llm: LlmClient;
  try {
    llm = createLlmClient(secrets.llm);
  } catch (err) {
    await failAnalysis(analysis.id, incidentId, (err as Error).message, started);
    captureForIncident(incidentId, "diagnosis_completed", { outcome: "failed" });
    return;
  }

  const messages: ChatTurn[] = [
    {
      role: "user",
      content: buildUserPrompt({
        incident,
        project,
        events: incident.events,
        context,
        githubAvailable: !!context,
        related,
        failedFix: await prisma.fix.findFirst({
          where: { incidentId, outcome: "recurred" },
          orderBy: { mergedAt: "desc" },
          select: { diff: true, prNumber: true },
        }),
      }),
    },
  ];

  const trace: TraceStep[] = [
    ...(context?.trace ?? []),
    {
      kind: "event",
      label: `Read ${incident.events.length} recent occurrence${incident.events.length === 1 ? "" : "s"}`,
      detail: incident.events[0]?.stack ? "with stack trace" : "no stack trace",
    },
  ];
  const askModel = async () => {
    const t = Date.now();
    const r = await llm.diagnose({ system: SYSTEM_PROMPT, messages });
    trace.push({
      kind: "model",
      label: `Asked ${r.model}`,
      detail: `${r.usage.inputTokens} in / ${r.usage.outputTokens} out tokens`,
      ms: Date.now() - t,
    });
    return r;
  };

  let diagnosis: Diagnosis;
  let fix: ValidatedFix | null = null;
  let regressionTest: { path: string; content: string } | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let modelUsed = secrets.llm.model;
  const fixNotes: string[] = [];

  try {
    let result = await askModel();
    inputTokens += result.usage.inputTokens;
    outputTokens += result.usage.outputTokens;
    modelUsed = result.model;
    diagnosis = result.diagnosis;

    // 3. Validate edits against the real files; give the model one chance to repair them.
    if (diagnosis.fix && context && gh) {
      const fetchFile = (path: string) =>
        gh.getFile(project.repoOwner, project.repoName, path, context!.baseSha);
      let check = await validateEdits(diagnosis.fix.edits, context, fetchFile);
      let testCheck = validateRegressionTest(diagnosis.regressionTest, context);
      if (!check.ok || !testCheck.ok) {
        const errors = [
          ...(check.ok ? [] : check.errors),
          ...(testCheck.ok ? [] : testCheck.errors),
        ];
        logger.info("patch or test rejected, asking model to repair", { incidentId, errors });
        messages.push({ role: "assistant", content: result.rawText });
        messages.push({ role: "user", content: buildRepairPrompt(errors) });
        trace.push({
          kind: "check",
          label: check.ok
            ? "The regression test was rejected, asked for a corrected one"
            : "Patch didn't apply, asked for a corrected one",
          detail: errors.join("; ").slice(0, 300),
        });
        const previousTest = testCheck;
        result = await askModel();
        inputTokens += result.usage.inputTokens;
        outputTokens += result.usage.outputTokens;
        diagnosis = result.diagnosis;
        check = diagnosis.fix
          ? await validateEdits(diagnosis.fix.edits, context, fetchFile)
          : check;
        testCheck = validateRegressionTest(diagnosis.regressionTest, context);
        if (!testCheck.ok && previousTest.ok) testCheck = previousTest;
      }
      if (testCheck.ok) regressionTest = testCheck.test;
      else if (diagnosis.fix)
        fixNotes.push(
          `No usable regression test, so the failure can't be reproduced (${testCheck.errors.join("; ")}).`,
        );
      if (check.ok && diagnosis.fix) {
        fix = check.fix;
        trace.push({
          kind: "check",
          label: fix.syntaxUnchecked.length
            ? "Patch applies cleanly and passes the safety policy"
            : "Patch applies cleanly, parses, and passes the safety policy",
          detail: `${changedLines(fix.diff)} changed lines in ${new Set(fix.edits.map((e) => e.path)).size} file(s)${
            fix.syntaxUnchecked.length
              ? `; syntax not checked for ${fix.syntaxUnchecked.join(", ")}`
              : ""
          }`,
        });
      } else if (diagnosis.fix)
        fixNotes.push(
          `The suggested patch could not be applied automatically (${check.ok ? "" : check.errors.join("; ")}).`,
        );
    } else if (diagnosis.fix && !context) {
      fixNotes.push(
        "Install Hotfix's GitHub App on this repository so it can read your code and open pull requests.",
      );
    }
  } catch (err) {
    const message = err instanceof LlmError || err instanceof Error ? err.message : String(err);
    await failAnalysis(analysis.id, incidentId, message, started);
    if (err instanceof LlmError && err.retryable) throw err; // let the job retry
    captureForIncident(incidentId, "diagnosis_completed", { outcome: "failed" });
    if (await isOpen(incidentId)) await enqueue("notify", { incidentId, kind: "failed" });
    return;
  }

  // Every claim is checked against the real source; nothing verified = a guess.
  const evidence = verifyEvidence(diagnosis.evidence, context, incident.events);
  const verifiedCount = evidence.filter((e) => e.verified).length;
  const unverified = verifiedCount === 0;
  trace.push({
    kind: "check",
    label: evidence.length
      ? `Checked the evidence: ${evidenceSummary(evidence)}`
      : "The model cited no evidence",
  });
  const confidence = unverified
    ? Math.min(diagnosis.confidence, UNVERIFIED_CONFIDENCE_CAP)
    : diagnosis.confidence;

  // Patches that add network calls, process execution, env access etc. wait for a human.
  const heldFor = fix
    ? [
        ...new Set([
          ...suspiciousAdditions(fix.diff),
          ...(regressionTest
            ? suspiciousAdditions(
                regressionTest.content
                  .split("\n")
                  .map((l) => `+${l}`)
                  .join("\n"),
              ).map((r) => `regression test ${r}`)
            : []),
        ]),
      ]
    : [];
  if (heldFor.length)
    fixNotes.push(
      `Held for review: the patch ${heldFor.join(", ")}. Read the diff before opening a PR.`,
    );
  const stacklessGuess = needsFileEvidence(context, evidence);
  if (fix && stacklessGuess && !unverified)
    fixNotes.push(
      "Not opened automatically: no stack frame points into the repository and no file evidence verified. Check the diagnosis before opening a PR.",
    );
  if (fix && unverified)
    fixNotes.push(
      "Not opened automatically: none of the evidence for this diagnosis matched your code. Check the diagnosis before opening a PR.",
    );

  // 4. Persist. A PR opens automatically only after the failure is reproduced (reproduce_fix).
  const autoOpen =
    !!fix && project.autoOpenPr && !!gh && heldFor.length === 0 && !unverified && !stacklessGuess;
  // The stage, the patch and the job that carries it on land together, so a crash can't leave
  // the incident at "reproducing" with nothing queued to reproduce.
  const outcome = await prisma.$transaction(async (tx) => {
    // Still open and analyzing: move on to the patch. Resolved or ignored meanwhile: rest at
    // "diagnosed" (so nothing stays stuck at "analyzing" if it is reopened) and go no further.
    // Moved on to another stage (a merge, a new analysis): leave that stage alone.
    const { count } = await tx.incident.updateMany({
      where: { id: incidentId, status: "open", stage: "analyzing" },
      data: {
        severity: diagnosis.severity,
        stage: fix ? "reproducing" : "diagnosed",
      },
    });
    if (!count)
      await tx.incident.updateMany({
        where: { id: incidentId, stage: "analyzing" },
        data: { severity: diagnosis.severity, stage: "diagnosed" },
      });
    await setFirstAnalysisTitle(tx, incidentId, diagnosis.title);
    await tx.analysis.update({
      where: { id: analysis.id },
      data: {
        status: "completed",
        model: modelUsed,
        title: diagnosis.title,
        summary: diagnosis.summary,
        rootCause: diagnosis.rootCause,
        category: diagnosis.category,
        confidence,
        suspectCommit: diagnosis.suspectCommit,
        manualSteps: [...diagnosis.manualSteps, ...fixNotes],
        filesInspected: context?.files.map((f) => f.path) ?? [],
        raw: diagnosis as unknown as Prisma.InputJsonValue,
        evidence: evidence as unknown as Prisma.InputJsonValue,
        trace: trace as unknown as Prisma.InputJsonValue,
        durationMs: Date.now() - started,
        inputTokens,
        outputTokens,
        completedAt: new Date(),
      },
    });
    if (count !== 1) return null;
    if (fix && diagnosis.fix) {
      // Supersede older unshipped fixes.
      const superseded = await tx.fix.updateManyAndReturn({
        select: { id: true },
        where: { incidentId, status: { in: ["ready", "pending"] } },
        data: { status: "dismissed" },
      });
      const created = await tx.fix.create({
        data: {
          incidentId,
          analysisId: analysis.id,
          status: "ready",
          explanation: diagnosis.fix.explanation,
          edits: fix.edits as unknown as Prisma.InputJsonValue,
          diff: fix.diff,
          testPath: regressionTest?.path ?? null,
          testContent: regressionTest?.content ?? null,
          autoOpen,
        },
      });
      // Reproduces the failure, then opens the PR or hands off (and notifies either way).
      await enqueue("reproduce_fix", { fixId: created.id }, { maxAttempts: 2, db: tx });
      return { superseded: superseded.map((f) => f.id), patched: true };
    }
    // No patch: hand off when Hotfix could read the code; otherwise it's a plain diagnosis.
    await enqueue(
      "notify",
      context
        ? {
            incidentId,
            kind: "handoff",
            reason: unverified ? "unverified_evidence" : handoffReasonWithoutPatch(diagnosis),
          }
        : { incidentId, kind: "diagnosed" },
      { db: tx },
    );
    return { superseded: [], patched: false };
  });
  if (!outcome) {
    // The diagnosis is kept for reading, but the incident moved on: no patch, PR or message.
    await logActivity(
      incidentId,
      "analysis.completed",
      "Analysis finished after the incident changed (resolved, ignored, merged or re-queued). Its diagnosis is saved; no patch was started and no one was notified.",
    );
    return;
  }
  await logActivity(
    incidentId,
    "analysis.completed",
    `Root cause found (${Math.round(confidence * 100)}% confidence${evidence.length ? `, evidence ${evidenceSummary(evidence)}` : ""})`,
    { metadata: { model: modelUsed, inputTokens, outputTokens } },
  );
  captureForIncident(incidentId, "diagnosis_completed", {
    outcome: "completed",
    patched: outcome.patched,
  });
  await removeFixActions(incidentId, outcome.superseded);
  if (outcome.patched && fix)
    await logActivity(
      incidentId,
      "fix.ready",
      `Patch ready: ${fix.edits.length} edit(s)${regressionTest ? `, regression test ${regressionTest.path}` : ", no regression test"}`,
    );
}

/** Categories for causes outside the code, where no patch is the right answer. */
const NOT_CODE =
  /config|env|dependency|network|infra|external|third|outage|quota|credential|permission|data/i;

/** No patch: the cause is outside the code, or Hotfix couldn't produce one that applies. */
export function handoffReasonWithoutPatch(d: Pick<Diagnosis, "fix" | "category">) {
  return !d.fix && NOT_CODE.test(d.category) ? ("not_code" as const) : ("no_patch" as const);
}

export function needsFileEvidence(
  context: RepoContext | null,
  evidence: { kind: string; verified: boolean }[],
) {
  return !context?.mappedStack && !evidence.some((item) => item.kind === "file" && item.verified);
}
