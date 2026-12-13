import type { Analysis, Fix, Incident, Project } from "@hotfix/db";
import {
  formatShortId,
  type Reproduction,
  type TraceStep,
  truncate,
  type VerifiedEvidence,
} from "@hotfix/shared";
import { diffStats } from "@hotfix/shared/patch";
import { appUrl, env } from "../../config/env";
import { actionUrl } from "../actions/actions.service";
import type { HandoffReason, NotifyKind } from "../jobs/queue";

export interface NotificationButton {
  label: string;
  /** Telegram callback (handled by the poller). */
  callback?: string;
  /** Plain link (PR, dashboard, signed action link). */
  url?: string;
  style?: "primary" | "danger";
}

/** Channel-agnostic notification, rendered by each sender. */
export interface NotificationMessage {
  kind: NotifyKind;
  emoji: string;
  heading: string;
  title: string;
  subtitle: string;
  sections: { label: string; text: string }[];
  footer: string | null;
  /** The actual change (trimmed unified diff), so people approve code, not a summary. */
  diff: string | null;
  buttons: NotificationButton[];
  incidentUrl: string;
  prUrl: string | null;
  color: number;
}

const HEADINGS: Record<NotifyKind, [string, string, number]> = {
  new: ["🔴", "New error", 0xef4444],
  regressed: ["♻️", "Regression", 0xf59e0b],
  diagnosed: ["🔍", "Root cause found", 0x3b82f6],
  pr_opened: ["🩹", "Fix ready to merge", 0x3eeba3],
  merged: ["✅", "Fix merged, recovery unconfirmed", 0x22c55e],
  failed: ["⚠️", "Couldn't auto-fix", 0xf59e0b],
  ci_failed: ["🧪", "Needs a human: CI failed", 0xef4444],
  verified: ["🛡️", "Recovery confirmed", 0x22c55e],
  recurred: ["🔁", "The fix didn't hold", 0xef4444],
  resolved: ["✔︎", "Resolved", 0x22c55e],
  handoff: ["🧑‍🔧", "Needs you", 0xf59e0b],
  test: ["👋", "Hotfix is connected", 0x3eeba3],
};

export function buildMessage(input: {
  kind: NotifyKind;
  /** May be null only for `kind: "test"`. */
  incident: Incident;
  project: Project;
  analysis: Analysis | null;
  fix: Fix | null;
  /** Why Hotfix stopped (kind "handoff"). */
  reason?: HandoffReason;
}): NotificationMessage {
  const { incident, project, analysis, fix } = input;
  // Older queued jobs still say "ci_failed"; it's a handoff now.
  const kind: NotifyKind = input.kind === "ci_failed" ? "handoff" : input.kind;
  const reason: HandoffReason | undefined = input.kind === "ci_failed" ? "ci_failed" : input.reason;
  const unknownCi = kind === "pr_opened" && fix?.ciStatus === "unknown";
  const [emoji, heading, color] = HEADINGS[unknownCi ? "failed" : kind];
  if (kind === "test") {
    return {
      kind,
      emoji,
      heading,
      title: "Test notification",
      subtitle: "You'll get root causes and one-tap merge buttons here.",
      sections: [],
      footer: null,
      diff: null,
      buttons: [],
      incidentUrl: appUrl,
      prUrl: null,
      color,
    };
  }
  const shortId = formatShortId(incident.seq);
  const incidentUrl = `${appUrl}/incidents/${incident.id}`;
  const prUrl = fix?.prUrl ?? null;

  const subtitle = [
    project.name,
    incident.environment,
    `${incident.occurrences} event${incident.occurrences === 1 ? "" : "s"}`,
    incident.severity !== "medium" ? incident.severity : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const sections: NotificationMessage["sections"] = [];
  const closed = kind === "merged" || kind === "verified" || kind === "resolved";
  if (kind === "merged" && fix)
    sections.push({
      label: "Recovery",
      text: `Not confirmed yet. Hotfix confirms recovery once it sees events from a release that contains ${fix.mergeSha ? fix.mergeSha.slice(0, 7) : `PR #${fix.prNumber}`}, then ${env.FIX_VERIFY_MINUTES} min without this error${incident.route ? ` and at least ${env.FIX_VERIFY_MIN_REQUESTS} requests to ${incident.route}` : ""}. Until then the incident stays open.`,
    });
  if (kind === "verified" && fix?.mergedAt)
    sections.push({
      label: "Recovered",
      text: `No new errors in the ${env.FIX_VERIFY_MINUTES} min after release ${fix.deployedRelease ? fix.deployedRelease.slice(0, 12) : "with the fix"} (containing PR #${fix.prNumber}) went live.`,
    });
  const reproduction = (fix?.reproduction as unknown as Reproduction | null) ?? null;
  const unverifiedFix =
    !!fix && fix.status !== "dismissed" && reproduction?.status !== "reproduced";
  if (kind === "recurred" && fix?.mergedAt)
    sections.push({
      label: "Came back",
      text: `This error happened again ${minutesBetween(fix.mergedAt, new Date())} after PR #${fix.prNumber} was merged. Hotfix is diagnosing it again with that in mind.`,
    });
  const buttons: NotificationButton[] = [];
  let footer: string | null = null;

  if (kind === "handoff") {
    sections.push(...handoffSections({ incident, analysis, fix, reproduction, reason }));
  } else if (analysis?.status === "completed") {
    if (analysis.summary)
      sections.push({ label: "What happened", text: truncate(analysis.summary, 400) });
    if (analysis.rootCause)
      sections.push({ label: "Root cause", text: truncate(analysis.rootCause, 700) });
    const evidence = Array.isArray(analysis.evidence)
      ? (analysis.evidence as unknown as VerifiedEvidence[])
      : [];
    if (evidence.length && !closed) {
      const ok = evidence.filter((e) => e.verified).length;
      sections.push({
        label: "Evidence",
        text: `${ok}/${evidence.length} verified${ok === 0 ? " · treat this diagnosis as a guess" : ""}`,
      });
    }
  } else {
    sections.push({ label: "Error", text: truncate(incident.message, 500) });
    if (incident.culprit) sections.push({ label: "Where", text: incident.culprit });
    if (analysis?.status === "failed" && analysis.error)
      sections.push({ label: "Why no fix", text: truncate(analysis.error, 300) });
  }

  if (fix && fix.status !== "dismissed") {
    const s = diffStats(fix.diff ?? "");
    const conf =
      analysis?.confidence != null ? ` · ${Math.round(analysis.confidence * 100)}% confidence` : "";
    const stats = `+${s.additions} −${s.deletions} in ${s.files} file${s.files === 1 ? "" : "s"}${conf}`;
    if (closed) footer = `Merged PR #${fix.prNumber} · ${stats}`;
    else if (fix.prNumber) footer = `PR #${fix.prNumber} · ${stats}`;
    else footer = `Patch ready · ${stats}`;
    if (fix.explanation && !closed)
      sections.push({
        label: unverifiedFix ? "Proposed patch (Incident fix unverified)" : "Fix",
        text: truncate(fix.explanation, 400),
      });
    if (reproduction && !closed && kind !== "handoff")
      sections.push({ label: "Reproduction", text: truncate(reproduction.summary, 300) });
  } else if (analysis?.manualSteps.length && !closed && kind !== "handoff") {
    sections.push({
      label: "Next steps",
      text: analysis.manualSteps
        .slice(0, 4)
        .map((s) => `• ${s}`)
        .join("\n"),
    });
  }

  if (fix && fix.status !== "dismissed" && fix.prNumber && !closed) {
    const ci = ciLine(fix);
    if (ci) sections.push({ label: "CI", text: ci });
  }

  if ((kind === "pr_opened" || kind === "handoff") && fix?.status === "pr_open") {
    // Merge only once the repo's own CI passed, or (when the project allows it) CI reported
    // nothing. GitHub still enforces required checks and branch protection on top of this.
    if (kind === "pr_opened" && ciAllowsMerge(fix.ciStatus, project.requireCi))
      buttons.push({
        label: fix.ciStatus === "passed" ? "✅ Merge" : "Merge without CI results",
        callback: `m:${fix.id}`,
        url: actionUrl("merge", incident.workspaceId, incident.id, fix.id),
        style: "primary",
      });
    buttons.push({
      label: "🙈 Dismiss",
      callback: `d:${fix.id}`,
      url: actionUrl("dismiss", incident.workspaceId, incident.id, fix.id),
      style: "danger",
    });
  } else if (fix?.status === "ready" && !closed) {
    buttons.push({
      label: unverifiedFix ? "🚀 Open PR (unverified)" : "🚀 Open PR",
      callback: `p:${incident.id}`,
      url: actionUrl("open_pr", incident.workspaceId, incident.id, fix.id),
      style: "primary",
    });
  } else if (
    kind === "new" ||
    kind === "regressed" ||
    kind === "recurred" ||
    kind === "diagnosed" ||
    kind === "failed" ||
    kind === "handoff"
  ) {
    buttons.push({
      label: "✔︎ Resolve",
      callback: `r:${incident.id}`,
      url: actionUrl("resolve", incident.workspaceId, incident.id),
    });
  }
  buttons.push(...notificationLinks(incidentUrl, fix));

  return {
    kind,
    emoji,
    heading: unknownCi
      ? "CI status unknown"
      : kind === "pr_opened" &&
          fix?.status === "pr_open" &&
          fix.ciStatus !== "passed" &&
          !ciAllowsMerge(fix.ciStatus, project.requireCi)
        ? "PR open, no CI results: merge needs passing CI"
        : kind === "handoff" && reason
          ? `Needs you: ${HANDOFF_HEADINGS[reason]}`
          : heading,
    title: `${shortId} · ${truncate(analysis?.title ?? incident.title, 100)}`,
    subtitle,
    sections,
    footer,
    diff: fix && fix.status !== "dismissed" && !closed ? compactDiff(fix.diff ?? "") : null,
    buttons,
    incidentUrl,
    prUrl,
    color,
  };
}

/** Changed lines with file names and a little context, capped for chat apps. */
export function compactDiff(diff: string, maxLines = 40): string | null {
  const out: string[] = [];
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) out.push(`# ${line.slice(4).replace(/^b\//, "")}`);
    else if (line.startsWith("--- ") || line.startsWith("Index:") || line.startsWith("diff "))
      continue;
    else if (line.startsWith("@@")) out.push("…");
    else if (line !== "") out.push(line);
  }
  if (out.length === 0) return null;
  if (out.length > maxLines)
    return `${out.slice(0, maxLines).join("\n")}\n… ${out.length - maxLines} more lines, see the PR`;
  return out.join("\n");
}

function minutesBetween(a: Date, b: Date): string {
  const m = Math.max(1, Math.round((b.getTime() - a.getTime()) / 60_000));
  return m < 120 ? `${m} min` : `${Math.round(m / 60)} h`;
}

/**
 * Merge is offered when CI passed. When the project doesn't require passing CI, also when CI
 * reported nothing (none, unknown, or a fix from before CI checks); that merge reads
 * "Merge without CI results". Pending or failed CI never allows a merge.
 */
export function ciAllowsMerge(
  ciStatus: string | null,
  requireCi: boolean,
  ciSha?: string | null,
  prHeadSha?: string,
): boolean {
  const ok =
    ciStatus === "passed" ||
    (!requireCi && (ciStatus === null || ciStatus === "none" || ciStatus === "unknown"));
  return ok && (!ciSha || ciSha === prHeadSha);
}

const HANDOFF_HEADINGS: Record<HandoffReason, string> = {
  unverified_evidence: "diagnosis not backed by the code",
  not_reproduced: "fix not verified",
  ci_failed: "CI still failing",
  not_code: "not a code bug",
  no_patch: "no patch that applies",
  held: "patch needs review",
};

/** What broke, what Hotfix checked, why it stopped, and what to check next. */
export function handoffSections(input: {
  incident: Incident;
  analysis: Analysis | null;
  fix: Fix | null;
  reproduction: Reproduction | null;
  reason?: HandoffReason;
}): NotificationMessage["sections"] {
  const { incident, analysis, fix, reproduction, reason } = input;
  const done = analysis?.status === "completed";
  const sections: NotificationMessage["sections"] = [];
  const error = `${incident.errorType ? `${incident.errorType}: ` : ""}${incident.message.split("\n")[0]}`;
  sections.push({
    label: "What broke",
    text: truncate(
      `${done && analysis.summary ? `${analysis.summary}\n` : ""}${error}${incident.culprit ? ` (${incident.culprit})` : ""}`,
      500,
    ),
  });

  const checked: string[] = [];
  const trace =
    done && Array.isArray(analysis.trace) ? (analysis.trace as unknown as TraceStep[]) : [];
  const files = trace.filter((t) => t.kind === "file").map((t) => t.label.replace(/^Read /, ""));
  if (files.length)
    checked.push(
      `Read ${files.slice(0, 4).join(", ")}${files.length > 4 ? ` and ${files.length - 4} more` : ""}`,
    );
  const commits = trace.filter((t) => t.kind === "commit").length;
  if (commits)
    checked.push(`Looked at ${commits} commit${commits === 1 ? "" : "s"} and deploy changes`);
  const evidence =
    done && Array.isArray(analysis.evidence)
      ? (analysis.evidence as unknown as VerifiedEvidence[])
      : [];
  if (evidence.length)
    checked.push(
      `${evidence.filter((e) => e.verified).length}/${evidence.length} evidence quotes matched the code`,
    );
  if (done && analysis.rootCause) checked.push(`Root cause: ${truncate(analysis.rootCause, 300)}`);
  if (reproduction) checked.push(reproduction.summary);
  if (fix?.prNumber && fix.ciStatus)
    checked.push(
      `CI on PR #${fix.prNumber}: ${truncate((fix.ciSummary ?? fix.ciStatus).split("\n")[0] ?? "", 200)}`,
    );
  if (checked.length)
    sections.push({ label: "What Hotfix checked", text: checked.map((c) => `• ${c}`).join("\n") });

  const steps = done ? analysis.manualSteps : [];
  let why: string;
  let next: string;
  switch (reason) {
    case "unverified_evidence":
      why = "None of the evidence for the diagnosis matched the code, so treat it as a guess.";
      next =
        steps[0] ?? "Open the stack trace in the incident and check the failing line yourself.";
      break;
    case "not_code":
      why = `The cause is outside the code${done && analysis.category ? ` (${analysis.category})` : ""}, so there is nothing safe to patch.`;
      next = steps[0] ?? "Check the configuration and dependencies the error points at.";
      break;
    case "no_patch":
      why = "Hotfix found the cause but couldn't produce a patch that applies cleanly.";
      next = steps[0] ?? "Apply the change described in the root cause by hand.";
      break;
    case "ci_failed":
      why = `CI still fails on PR #${fix?.prNumber ?? "?"} after Hotfix's one corrected patch.`;
      next = `Open the failing checks on PR #${fix?.prNumber ?? "?"} and decide whether the failure comes from the patch or was already there.`;
      break;
    case "held":
      why =
        "The fix is verified, but the patch or the analysis needs a human look before a PR opens.";
      next = steps.at(-1) ?? "Read the diff; if it's right, open the PR from Hotfix.";
      break;
    default:
      why = `${reproduction?.summary ?? "The failure wasn't reproduced"}. Hotfix doesn't open a PR for an unverified fix.`;
      next = nextAfterReproduction(reproduction, fix, incident);
  }
  sections.push({ label: "Why it stopped", text: why });
  sections.push({ label: "Check next", text: next });
  return sections;
}

/** The first line of test output that names an error. */
function firstErrorLine(output: string | undefined): string | null {
  return (
    output
      ?.split("\n")
      .map((l) => l.trim())
      .find((l) => /^\w*Error\b|^\w+Error:|Cannot |not found/.test(l)) ?? null
  );
}

function nextAfterReproduction(
  r: Reproduction | null,
  fix: Fix | null,
  incident: Incident,
): string {
  const test = fix?.testPath ? `\`${fix.testPath}\`` : "the regression test";
  switch (r?.status) {
    case "no_sandbox":
      return "Configure a sandbox (an E2B key in Settings, or SANDBOX_RUNNER=docker) and a test command on the project, then re-run the analysis. Or review the patch and open the PR yourself.";
    case "no_test":
      return `Write a test that triggers "${truncate(incident.message.split("\n")[0] ?? "", 120)}" and check the patch against it before opening the PR.`;
    case "not_reproduced":
      return `The test passed on the production revision, so the real input differs from what ${test} uses. Compare it with the event payload in Hotfix.`;
    case "different_failure": {
      const line = firstErrorLine(r.before?.output);
      return `${test} fails for another reason, not with the production error${line ? ` (${truncate(line, 160)})` : ""}. Check whether the test builds the production input, or whether the patch targets the right cause.`;
    }
    case "flaky":
      return `The failure is intermittent. Look for a race, a missing await or shared state around ${incident.culprit ?? "the failing code"}; one passing run proves nothing.`;
    case "fix_failed": {
      const line = firstErrorLine(r.after?.output);
      return `With the patch, ${test} still fails${line ? ` (${truncate(line, 160)})` : ""}. Decide whether the patch or the test is wrong; the "with the fix" output is in Hotfix.`;
    }
    default:
      return "Check the project's install and test commands, then re-run the analysis.";
  }
}

function ciLine(fix: Pick<Fix, "ciStatus" | "ciSummary">): string | null {
  switch (fix.ciStatus) {
    case "passed":
      return `✅ ${fix.ciSummary ?? "CI passed"}`;
    case "none":
      return `⚪ Untested: ${fix.ciSummary ?? "no CI checks ran on this PR"}. Review the diff.`;
    case "failed":
      return `❌ ${truncate(fix.ciSummary ?? "CI failed", 600)}`;
    case "unknown":
      return `⚠️ CI status unknown: ${fix.ciSummary ?? "Review the checks on GitHub."}`;
    case "pending":
      return "⏳ Waiting for CI";
    default:
      return null;
  }
}

export function notificationLinks(
  incidentUrl: string,
  fix: Pick<Fix, "prNumber" | "prUrl"> | null,
): NotificationButton[] {
  const links = [];
  if (fix?.prUrl) links.push({ label: `🔗 PR #${fix.prNumber}`, url: fix.prUrl });
  links.push({ label: "📋 Details", url: incidentUrl });
  return links;
}
