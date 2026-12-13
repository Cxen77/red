import type { IncidentDetailDTO } from "@hotfix/shared";
import { CheckIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/** Five stages a person cares about; catching and patching are implied by the ones after. */
const STEPS = ["Diagnosed", "Reproduced", "PR & CI", "Merged", "Recovered"] as const;

function progress(incident: IncidentDetailDTO): {
  reached: number;
  active: number | null;
  failed: boolean;
} {
  const { stage, analysis, fix } = incident;
  let reached = -1;
  if (analysis?.status === "completed") reached = 0;
  if (fix?.reproduction?.status === "reproduced") reached = 1;
  // "none" = the repo has no CI; the stage counts as passed (the fix says "untested").
  if (
    fix?.prNumber &&
    (fix.ciStatus === null || fix.ciStatus === "passed" || fix.ciStatus === "none")
  )
    reached = 2;
  if (fix?.status === "merged") reached = 3;
  if (fix?.outcome === "verified") reached = 4;
  const active =
    stage === "queued" || stage === "analyzing"
      ? 0
      : stage === "reproducing"
        ? 1
        : stage === "fixing" || (fix?.status === "pr_open" && fix.ciStatus === "pending")
          ? 2
          : fix?.status === "merged" && !fix.outcome
            ? 4
            : null;
  return { reached, active, failed: stage === "failed" || stage === "needs_human" };
}

type State =
  | "done"
  | "latest"
  | "complete"
  | "active"
  | "next"
  | "blocked"
  | "failed"
  | "pending"
  | "na";

/**
 * Where the incident is. Done stages stay grey and only the latest is in full contrast; color is
 * kept for what needs attention (a blocker) and for a confirmed recovery.
 */
export function PipelineSteps({
  incident,
  className,
}: {
  incident: IncidentDetailDTO;
  className?: string;
}) {
  const manual =
    incident.stage === "diagnosed" &&
    incident.analysis?.status === "completed" &&
    (!incident.fix ||
      (incident.fix.analysisId !== null && incident.fix.analysisId !== incident.analysis.id));
  const { reached, active, failed } = progress(manual ? { ...incident, fix: null } : incident);
  const fix = manual ? null : incident.fix;
  const repro = fix?.reproduction;
  // The stage that waits on a person: merging a proven PR, or opening one.
  const waitingOn =
    fix?.status === "pr_open" && fix.ciStatus === "passed"
      ? 3
      : (fix?.status === "ready" || fix?.status === "failed") && repro?.status === "reproduced"
        ? 2
        : null;

  const stateOf = (label: (typeof STEPS)[number], i: number): State => {
    if (manual && i >= 1) return "na";
    if (label === "Reproduced" && repro && repro.status !== "reproduced") return "blocked";
    if (
      label === "PR & CI" &&
      fix?.status === "pr_open" &&
      (fix.ciStatus === "unknown" || fix.ciStatus === "failed")
    )
      return fix.ciStatus === "failed" ? "failed" : "blocked";
    if (i <= reached)
      return fix?.outcome === "verified" && i === STEPS.length - 1
        ? "complete"
        : i === reached
          ? "latest"
          : "done";
    if (active === i) return "active";
    if (waitingOn === i) return "next";
    if (failed && i === reached + 1) return "failed";
    return "pending";
  };

  return (
    <ol
      aria-label="Progress"
      className={cn("flex flex-wrap items-center gap-x-1 gap-y-2", className)}
    >
      {STEPS.map((label, i) => {
        const state = stateOf(label, i);
        const text =
          manual && i === 1
            ? "No code fix"
            : state === "blocked" && label === "Reproduced"
              ? "Not reproduced"
              : state === "next" && label === "Merged"
                ? "Awaiting merge"
                : state === "next" && label === "PR & CI"
                  ? "Awaiting PR"
                  : state === "failed" && label === "PR & CI"
                    ? "CI failing"
                    : state === "blocked" && label === "PR & CI"
                      ? "CI unknown"
                      : label;
        return (
          <li key={label} className="flex flex-auto items-center gap-1.5 last:flex-none">
            <span className="sr-only">
              {label}: {state === "na" ? "not applicable" : state}
            </span>
            <span
              aria-hidden
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-full",
                state === "done" && "text-muted-foreground",
                state === "latest" && "text-muted-foreground",
                state === "next" && "ring-1 ring-info/80 ring-inset",
                state === "complete" && "bg-mint/15 text-mint",
                state === "active" && "ring-1 ring-foreground/60 ring-inset",
                state === "blocked" && "ring-1 ring-warning/70 ring-inset",
                state === "failed" && "ring-1 ring-destructive/70 ring-inset",
                (state === "pending" || state === "na") && "ring-1 ring-white/[0.14] ring-inset",
              )}
            >
              {(state === "done" || state === "latest" || state === "complete") && (
                <CheckIcon className="size-3" weight="bold" />
              )}
              {state === "active" && (
                <span className="size-1.5 rounded-full bg-foreground motion-safe:animate-pulse" />
              )}
            </span>
            <span
              aria-hidden
              className={cn(
                "t-12 shrink-0 whitespace-nowrap",
                state === "done" && "text-muted-foreground",
                state === "latest" && "text-muted-foreground",
                (state === "active" || state === "next") && "font-medium text-foreground",
                state === "complete" && "font-medium text-mint",
                state === "blocked" && "text-warning",
                state === "failed" && "text-destructive",
                (state === "pending" || state === "na") && "text-muted-foreground/70",
              )}
            >
              {text}
            </span>
            {i < STEPS.length - 1 && (
              <span aria-hidden className="mx-1.5 h-px min-w-3 flex-1 bg-white/[0.08]" />
            )}
          </li>
        );
      })}
    </ol>
  );
}
