import type { IncidentStage, IncidentStatus, Severity } from "@hotfix/shared";
import { cn } from "@/lib/utils";

const NEUTRAL = "bg-white/[0.06] text-muted-foreground";
const AMBER = "bg-warning/12 text-warning";
const MINT = "bg-mint/12 text-mint";
const RED = "bg-destructive/12 text-destructive";

type StageDot = "green" | "amber" | "red" | "blue" | "grey";
const STAGE_DOT: Record<StageDot, string> = {
  green: "bg-mint",
  amber: "bg-warning",
  red: "bg-destructive",
  blue: "bg-info",
  grey: "bg-faint",
};

const STAGE: Record<IncidentStage, { label: string; dot: StageDot; live?: boolean }> = {
  queued: { label: "Queued", dot: "grey", live: true },
  analyzing: { label: "Analyzing", dot: "amber", live: true },
  diagnosed: { label: "Diagnosed", dot: "blue" },
  fixing: { label: "Opening PR", dot: "amber", live: true },
  fix_ready: { label: "Patch ready", dot: "blue" },
  reproducing: { label: "Reproducing", dot: "amber", live: true },
  pr_open: { label: "PR open", dot: "blue" },
  merged: { label: "Awaiting recovery", dot: "amber" },
  recovered: { label: "Recovered", dot: "green" },
  failed: { label: "Needs you", dot: "red" },
  needs_human: { label: "CI failed", dot: "red" },
  idle: { label: "New", dot: "grey" },
};

const base =
  "inline-flex h-[22px] items-center gap-1.5 rounded-md px-1.5 text-[11.5px] font-medium whitespace-nowrap";

/** Pipeline stage as a neutral pill; the small dot carries the color. */
export function StageBadge({ stage, className }: { stage: IncidentStage; className?: string }) {
  const s = STAGE[stage];
  return (
    <span className={cn(quiet, className)}>
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          STAGE_DOT[s.dot],
          s.live && "motion-safe:animate-pulse",
        )}
      />
      <span className="cap-trim text-foreground/85">{s.label}</span>
    </span>
  );
}

const SEVERITY: Record<Severity, { label: string; className: string }> = {
  critical: { label: "Critical", className: RED },
  high: { label: "High", className: RED },
  medium: { label: "Medium", className: AMBER },
  low: { label: "Low", className: NEUTRAL },
};

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const s = SEVERITY[severity];
  return (
    <span className={cn(base, s.className, className)}>
      <SeverityDot severity={severity} />
      <span className="cap-trim">{s.label}</span>
    </span>
  );
}

export function SeverityDot({ severity }: { severity: Severity }) {
  return (
    <span
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        severity === "critical" && "bg-destructive",
        severity === "high" && "bg-destructive/70",
        severity === "medium" && "bg-warning",
        severity === "low" && "bg-faint",
      )}
      title={`${severity} severity`}
      role="img"
      aria-label={`${severity} severity`}
    />
  );
}

const STATUS: Record<IncidentStatus, { label: string; className: string }> = {
  open: { label: "Open", className: NEUTRAL },
  resolved: { label: "Resolved", className: MINT },
  ignored: { label: "Ignored", className: "bg-white/[0.04] text-faint" },
};

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const s = STATUS[status];
  return (
    <span className={cn(base, s.className)}>
      <span className="cap-trim">{s.label}</span>
    </span>
  );
}

type Dot = "green" | "amber" | "red" | "blue" | "grey";
const DOT: Record<Dot, string> = {
  green: "bg-mint",
  amber: "bg-warning",
  red: "bg-destructive",
  blue: "bg-info",
  grey: "bg-faint",
};

/** One status for the whole incident: where it stands now, in words, with a small dot. */
export function incidentState(i: {
  status: IncidentStatus;
  stage: IncidentStage;
  fix?: { status: string; reproduction: { status: string } | null } | null;
}): { label: string; dot: Dot; live?: boolean } {
  const unverified =
    !!i.fix?.reproduction &&
    i.fix.reproduction.status !== "reproduced" &&
    (i.fix.status === "ready" || i.fix.status === "failed" || i.fix.status === "pr_open");
  if (i.status === "ignored") return { label: "Ignored", dot: "grey" };
  if (i.stage === "recovered") return { label: "Recovered", dot: "green" };
  if (i.status === "resolved") return { label: "Resolved", dot: "green" };
  switch (i.stage) {
    case "queued":
    case "analyzing":
      return { label: "Diagnosing", dot: "amber", live: true };
    case "reproducing":
      return { label: "Reproducing", dot: "amber", live: true };
    case "fixing":
      return { label: "Opening PR", dot: "amber", live: true };
    case "fix_ready":
      return unverified
        ? { label: "Not verified", dot: "amber" }
        : { label: "Fix ready", dot: "blue" };
    case "pr_open":
      return {
        label: unverified ? "PR open, not verified" : "PR open",
        dot: unverified ? "amber" : "blue",
      };
    case "merged":
      return { label: "Awaiting recovery", dot: "amber" };
    case "failed":
    case "needs_human":
      return { label: "Needs you", dot: "red" };
    case "diagnosed":
      return { label: "Diagnosed", dot: "blue" };
    default:
      return { label: "Open", dot: "grey" };
  }
}

const quiet =
  "inline-flex h-[22px] items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11.5px] font-medium whitespace-nowrap text-muted-foreground shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04)]";

export function StatePill({ incident }: { incident: Parameters<typeof incidentState>[0] }) {
  const s = incidentState(incident);
  return (
    <span className={quiet}>
      <span
        className={cn("size-1.5 rounded-full", DOT[s.dot], s.live && "motion-safe:animate-pulse")}
      />
      <span className="cap-trim text-foreground/85">{s.label}</span>
    </span>
  );
}

/** Severity without a colored background; the dot carries it, grey once it's over. */
export function QuietSeverity({ severity, muted }: { severity: Severity; muted?: boolean }) {
  return (
    <span className={quiet}>
      <span
        className={cn(
          "size-1.5 rounded-full",
          muted
            ? "bg-faint"
            : severity === "critical" || severity === "high"
              ? "bg-destructive"
              : severity === "medium"
                ? "bg-warning"
                : "bg-faint",
        )}
      />
      <span className="cap-trim">
        {muted ? `Was ${SEVERITY[severity].label.toLowerCase()}` : SEVERITY[severity].label}
      </span>
    </span>
  );
}
