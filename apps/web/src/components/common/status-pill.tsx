import type { IncidentStage } from "@hotfix/shared";
import {
  CheckIcon,
  CircleNotchIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  MagnifyingGlassIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const PILL: Record<IncidentStage, { label: string; className: string; icon: React.ReactNode }> = {
  queued: {
    label: "Queued",
    className: "bg-white/[0.06] text-muted-foreground",
    icon: <span className="size-1.5 animate-pulse rounded-full bg-current" />,
  },
  analyzing: {
    label: "Analyzing…",
    className: "bg-warning/10 text-warning",
    icon: <CircleNotchIcon className="size-3 animate-spin" />,
  },
  diagnosed: {
    label: "Diagnosed",
    className: "bg-info/10 text-info",
    icon: <MagnifyingGlassIcon className="size-3" />,
  },
  fixing: {
    label: "Opening PR…",
    className: "bg-mint/10 text-mint",
    icon: <CircleNotchIcon className="size-3 animate-spin" />,
  },
  fix_ready: {
    label: "Patch ready",
    className: "bg-mint/10 text-mint",
    icon: <CheckIcon className="size-3" weight="bold" />,
  },
  reproducing: {
    label: "Reproducing…",
    className: "bg-warning/10 text-warning",
    icon: <CircleNotchIcon className="size-3 animate-spin" />,
  },
  pr_open: {
    label: "PR open",
    className: "bg-mint/10 text-mint",
    icon: <GitPullRequestIcon className="size-3" />,
  },
  merged: {
    label: "Fix merged, recovery unconfirmed",
    className: "bg-warning/10 text-warning",
    icon: <GitMergeIcon className="size-3" />,
  },
  recovered: {
    label: "Recovery confirmed",
    className: "bg-mint/15 text-mint",
    icon: <CheckIcon className="size-3" weight="bold" />,
  },
  needs_human: {
    label: "CI failed",
    className: "bg-destructive/10 text-destructive",
    icon: <WarningIcon className="size-3" />,
  },
  failed: {
    label: "Needs you",
    className: "bg-destructive/10 text-destructive",
    icon: <WarningIcon className="size-3" />,
  },
  idle: {
    label: "New",
    className: "bg-white/[0.06] text-muted-foreground",
    icon: <span className="size-1.5 rounded-full bg-current" />,
  },
};

/** Live status chip for an incident's pipeline stage (spins while IncidentLens is working). */
export function StatusPill({ stage, className }: { stage: IncidentStage; className?: string }) {
  const p = PILL[stage];
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[11.5px] font-medium whitespace-nowrap",
        p.className,
        className,
      )}
    >
      {p.icon}
      <span className="cap-trim">{p.label}</span>
    </span>
  );
}
