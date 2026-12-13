"use client";

import type { IncidentDetailDTO } from "@hotfix/shared";
import { plainDashes } from "@hotfix/shared";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/format";
import { openIssue } from "@/lib/report-issue";
import { cn } from "@/lib/utils";
import { FixPrimaryAction } from "./fix-card";
import { PipelineSteps } from "./pipeline-steps";

type Tone = "green" | "amber" | "red" | "blue" | "grey" | "working";

const DOT: Record<Tone, string> = {
  green: "bg-mint",
  amber: "bg-warning",
  red: "bg-destructive",
  blue: "bg-info",
  grey: "bg-faint",
  working: "bg-foreground motion-safe:animate-pulse",
};

const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 7) : "");

/** Where the incident stands, in one line, and the evidence for it. */
export function outcomeOf(i: IncidentDetailDTO): { tone: Tone; title: string; detail: string } {
  const fix = i.fix && i.fix.status !== "dismissed" ? i.fix : null;
  const r = fix?.reproduction ?? null;
  const verified = r?.status === "reproduced";
  const pr = fix?.prNumber ? `PR #${fix.prNumber}` : "the PR";

  if (i.status === "ignored")
    return { tone: "grey", title: "Ignored", detail: "New events for this incident don't alert." };
  if (fix?.outcome === "recurred")
    return {
      tone: "red",
      title: "The fix didn't hold",
      detail: `The error came back after release ${short(fix.deployedRelease)} with ${pr} went live. IncidentLens is diagnosing it again with that in mind.`,
    };
  if (fix?.outcome === "verified")
    return {
      tone: "green",
      title: "Recovered",
      detail: `Fixed by ${pr}${fix.deployedRelease ? `, live in ${short(fix.deployedRelease)}` : ""}. Confirmed ${timeAgo(fix.outcomeAt ?? fix.updatedAt)}.`,
    };
  if (fix?.status === "merged" && i.status === "resolved")
    return {
      tone: "green",
      title: "Closed",
      detail: `${pr} is merged and the incident was closed by hand, before IncidentLens saw a release with the fix.`,
    };
  if (fix?.status === "merged")
    return {
      tone: "amber",
      title: "Fix merged, recovery unconfirmed",
      detail: fix.deployedRelease
        ? `${pr} is live in ${short(fix.deployedRelease)} since ${timeAgo(fix.deployedAt ?? fix.updatedAt)}. Recovery is confirmed once the route has had traffic without this error.`
        : `${pr} is merged. IncidentLens is waiting to see a release that contains it.`,
    };
  if (i.status === "resolved")
    return { tone: "green", title: "Resolved", detail: "Closed by hand." };

  switch (i.stage) {
    case "queued":
    case "analyzing":
      return {
        tone: "working",
        title: "Diagnosing",
        detail: "Reading the stack trace, your code, recent commits and the last deploy.",
      };
    case "reproducing":
      return {
        tone: "working",
        title: "Reproducing in a sandbox",
        detail:
          "Running the regression test on the commit production ran, then again with the patch.",
      };
    case "fixing":
      return {
        tone: "working",
        title: "Opening a pull request",
        detail: "Pushing the patch and the regression test.",
      };
    case "needs_human":
      return {
        tone: "red",
        title: "Needs you: CI still failing",
        detail: `CI failed on ${pr} after IncidentLens's one corrected patch. Check the failing checks on GitHub.`,
      };
    case "failed":
      return {
        tone: "red",
        title: "IncidentLens couldn't finish",
        detail: plainDashes(i.analysis?.error ?? fix?.error ?? "Re-analyze to try again."),
      };
  }

  if (fix?.status === "pr_open") {
    if (fix.ciStatus === "failed")
      return {
        tone: "red",
        title: `CI is failing on ${pr}`,
        detail: plainDashes(fix.ciSummary?.split("\n")[0] ?? ""),
      };
    if (fix.ciStatus === "pending")
      return {
        tone: "working",
        title: `Waiting for CI on ${pr}`,
        detail: verified
          ? `The fix is proven: the regression test failed on ${short(r?.revision)} with the production error and passes with the patch.`
          : "IncidentLens asks you to merge once your checks pass.",
      };
    return verified
      ? {
          tone: "blue",
          title: "Verified fix, ready to merge",
          detail: `The regression test failed on ${short(r?.revision)} with the production error and passes with the patch.${fix.ciStatus === "passed" ? " CI passed." : ""}`,
        }
      : {
          tone: "amber",
          title: `${pr} is open, but the fix isn't verified`,
          detail: plainDashes(
            r?.summary ?? "The failure wasn't reproduced. Review the diff closely.",
          ),
        };
  }
  if (fix && (fix.status === "ready" || fix.status === "failed")) {
    if (!r)
      return {
        tone: "working",
        title: "Reproducing in a sandbox",
        detail: "Running the regression test before opening a PR.",
      };
    return verified
      ? {
          tone: "blue",
          title: "Verified fix ready",
          detail: `The regression test failed on ${short(r.revision)} with the production error and passes with the patch. Open a PR to ship it.`,
        }
      : {
          tone: "amber",
          title: "Fix not verified, so no PR was opened",
          detail: `${plainDashes(r.summary)}.${r.after ? "" : " The patch wasn't run."}`,
        };
  }
  if (i.analysis?.status === "completed")
    return {
      tone: "blue",
      title: "Diagnosed, no code fix",
      detail: plainDashes(i.analysis.manualSteps[0] ?? i.analysis.summary ?? ""),
    };
  return { tone: "grey", title: "New", detail: "Not analyzed yet." };
}

/** The numbers behind a recovery (or the wait for one), from the fix and its activity. */
/** A patch that exists but wasn't proven: the next step is reading why, not shipping it. */
function unverifiedPatch(i: IncidentDetailDTO) {
  const fix = i.fix;
  return (
    !!fix?.reproduction &&
    fix.reproduction.status !== "reproduced" &&
    (fix.status === "ready" || fix.status === "failed")
  );
}

function recoveryStats(i: IncidentDetailDTO): { label: string; value: string }[] {
  const fix = i.fix;
  if (fix?.status !== "merged") return [];
  const release = fix.deployedRelease ? short(fix.deployedRelease) : "not seen yet";
  if (fix.outcome === "verified") {
    const msg = i.activity.find((a) => a.type === "fix.verified")?.message ?? "";
    const requests = /across ([\d,]+) request/.exec(msg)?.[1];
    const window = /in the (\d+) min/.exec(msg)?.[1];
    return [
      { label: "Errors on the new release", value: "0" },
      ...(requests ? [{ label: "Requests checked", value: requests }] : []),
      ...(window ? [{ label: "Watched", value: `${window} min` }] : []),
    ];
  }
  if (fix.outcome === "recurred") return [];
  return [
    { label: "Release with the fix", value: release },
    ...(fix.deployedAt ? [{ label: "Live since", value: timeAgo(fix.deployedAt) }] : []),
  ];
}

export function OutcomeCard({ incident }: { incident: IncidentDetailDTO }) {
  const o = outcomeOf(incident);
  const stats = recoveryStats(incident);
  // Two actions (look first, override second) sit under the explanation so it keeps its width.
  const stacked = unverifiedPatch(incident);
  return (
    <section
      aria-label="Status"
      className="rounded-xl border border-white/[0.08] bg-white/[0.03] shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]"
    >
      <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2.5 text-[18px] leading-tight font-semibold tracking-[-0.015em] text-foreground">
            <span className={cn("size-2 shrink-0 rounded-full", DOT[o.tone])} />
            {o.title}
          </h2>
          {o.detail && (
            <p className="t-13 mt-2 max-w-[78ch] pl-[18px] leading-relaxed text-pretty text-muted-foreground">
              {o.detail}
            </p>
          )}
          {incident.status === "open" && incident.stage === "failed" && (
            // The error text can quote customer code or data, so the report carries the stage only.
            <p className="t-12 mt-2 pl-[18px] text-faint">
              Looks like a IncidentLens bug?{" "}
              <button
                type="button"
                onClick={() => openIssue(["Incident stage: failed"])}
                className="text-mint hover:underline"
              >
                Report it on GitHub
              </button>
            </p>
          )}
          {stacked && (
            <div className="mt-3.5 flex items-center gap-1.5 pl-[18px]">
              <Button asChild variant="inverse" size="sm">
                <a href="#verification">
                  {!incident.fix?.reproduction?.before ? "See why" : "Inspect test failure"}
                </a>
              </Button>
              <FixPrimaryAction incident={incident} />
            </div>
          )}
        </div>
        {!stacked && (
          <div className="flex shrink-0 items-center gap-1.5 sm:pt-0.5">
            <FixPrimaryAction incident={incident} />
          </div>
        )}
      </div>
      {stats.length > 0 && (
        <dl className="grid border-t border-white/[0.06] sm:grid-cols-3 sm:divide-x sm:divide-white/[0.04]">
          {stats.map((s) => (
            <div key={s.label} className="px-5 py-3">
              <dt className="t-12 text-muted-foreground">{s.label}</dt>
              <dd className="mt-1 text-[20px] leading-tight font-normal tracking-[-0.02em] text-foreground tabular-nums">
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {incident.kind === "error" && (
        <div className="border-t border-white/[0.06] px-5 py-3">
          <PipelineSteps incident={incident} />
        </div>
      )}
    </section>
  );
}
