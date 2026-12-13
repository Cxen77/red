import type { IncidentSummaryDTO } from "@hotfix/shared";
import { plainDashes } from "@hotfix/shared";
import { GitPullRequestIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { Tag } from "@/components/app/primitives";
import { compactNumber, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SeverityDot, StageBadge } from "./badges";

/**
 * One grid for the header and every row, so each column lines up exactly:
 * incident, stage, PR, events, last seen. Below md only the incident and its stage show.
 */
const COLS =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 md:grid-cols-[minmax(0,1fr)_120px_52px_56px_112px]";

/** Severity dot plus the gap to the title; the meta line and the header indent by the same amount. */
const TITLE_INDENT = "pl-4";

export function IncidentRow({
  incident,
  showProject = true,
}: {
  incident: IncidentSummaryDTO;
  showProject?: boolean;
}) {
  const meta = [
    showProject ? incident.projectName : null,
    incident.environment,
    incident.culprit,
  ].filter(Boolean);

  return (
    <Link
      href={`/incidents/${incident.id}`}
      className={cn(
        COLS,
        "group items-center rounded-lg px-3 py-3 transition-colors duration-150 hover:bg-white/[0.03]",
        // Fade the content, never the row, so the hover fill stays even.
        incident.status !== "open" && "*:opacity-55",
      )}
    >
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <SeverityDot severity={incident.severity} />
          {incident.kind !== "error" && (
            <Tag tone={incident.kind === "spike" ? "red" : "amber"} className="shrink-0">
              {incident.kind === "spike" ? "Spike" : "Slow"}
            </Tag>
          )}
          <span className="t-14 truncate font-medium text-foreground">
            {plainDashes(incident.title)}
          </span>
        </div>
        <div className={cn("t-12 mt-1 flex min-w-0 items-center text-faint", TITLE_INDENT)}>
          <span className="shrink-0 font-mono text-muted-foreground">{incident.shortId}</span>
          {meta.length > 0 && (
            <span className="truncate">
              {meta.map((m) => (
                <span key={m}>
                  {/* One separator style, so every gap in the line is the same width. */}
                  <span className="px-1.5">·</span>
                  {m}
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
      <div className="flex justify-end md:justify-start">
        <StageBadge stage={incident.stage} />
      </div>
      <div className="t-13 hidden text-muted-foreground tabular-nums md:block">
        {incident.prNumber ? (
          <span className="inline-flex items-center gap-1">
            <GitPullRequestIcon className="size-3.5 text-faint" />#{incident.prNumber}
          </span>
        ) : (
          <span className="text-faint">None</span>
        )}
      </div>
      <div className="t-13 hidden text-right text-foreground tabular-nums md:block">
        {compactNumber(incident.occurrences)}
      </div>
      <div className="t-13 hidden whitespace-nowrap text-right text-muted-foreground tabular-nums md:block">
        {timeAgo(incident.lastSeenAt)}
      </div>
    </Link>
  );
}

export function IncidentListHeader() {
  return (
    <div
      className={cn(
        COLS,
        "t-12 hidden rounded-lg bg-(--well) px-3 py-2 text-muted-foreground md:grid",
      )}
    >
      <span className={TITLE_INDENT}>Incident</span>
      <span>Stage</span>
      <span>PR</span>
      <span className="text-right">Events</span>
      <span className="text-right">Last seen</span>
    </div>
  );
}

/** The list's container: rows are inset fills inside the card, the header shares their edges. */
export const INCIDENT_LIST = "surface-card flex flex-col gap-0.5 p-1.5";
