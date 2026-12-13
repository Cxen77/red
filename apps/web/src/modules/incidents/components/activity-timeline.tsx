"use client";

import type { ActivityDTO, ActivityType } from "@hotfix/shared";
import { plainDashes } from "@hotfix/shared";
import { useState } from "react";
import { cn } from "@/lib/utils";

const SHOWN = 3;

/** A short title per event; the full message sits underneath. */
const TITLE: Partial<Record<ActivityType, string>> = {
  "incident.created": "Incident opened",
  "incident.regressed": "Came back",
  "incident.resolved": "Resolved",
  "incident.reopened": "Reopened",
  "analysis.started": "Diagnosing",
  "analysis.completed": "Diagnosed",
  "analysis.failed": "Diagnosis failed",
  "fix.ready": "Patch ready",
  "fix.reproduced": "Failure reproduced",
  "fix.not_reproduced": "Not reproduced",
  "fix.deployed": "Fix deployed",
  "fix.awaiting_traffic": "Waiting for traffic",
  "fix.verified": "Recovery confirmed",
  "fix.recurred": "Fix didn't hold",
  "pr.opened": "PR opened",
  "pr.merged": "PR merged",
  "pr.failed": "PR failed",
  "pr.merge_blocked": "Merge blocked",
  "pr.closed": "PR closed",
  "ci.passed": "CI passed",
  "ci.failed": "CI failed",
  "ci.unknown": "CI unknown",
  "ci.repaired": "Patch corrected",
  "notification.sent": "Notified",
  "notification.failed": "Notification failed",
};

/** Server messages, made easier to scan: short SHAs, plain plurals. */
function tidy(message: string): string {
  return plainDashes(message)
    .replace(/\b([0-9a-f]{7})[0-9a-f]{5,33}\b/g, "$1")
    .replace(/\b1 (edit|request|channel)\(s\)/g, "1 $1")
    .replace(/\b(\d[\d,]*) (edit|channel)\(s\)/g, "$1 $2s")
    .replace(/\b(\d[\d,]*) request\(s\)/g, (_, n: string) => `${n} request${n === "1" ? "" : "s"}`);
}

/** The message under its title, without repeating the title ("Recovery confirmed: …"). */
function detail(message: string, title: string): string {
  const text = tidy(message);
  const lead = `${title.toLowerCase()}:`;
  if (!text.toLowerCase().startsWith(lead)) return text;
  const rest = text.slice(lead.length).trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** "2d", "4h", "12m": the timeline's own compact clock. */
function shortAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** Newest first. Only the latest entry stands out; the rest is history. */
export function ActivityTimeline({ activity }: { activity: ActivityDTO[] }) {
  const [all, setAll] = useState(false);
  if (activity.length === 0)
    return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  const items = all ? activity : activity.slice(0, SHOWN);
  return (
    <div>
      <ol className="relative space-y-3.5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[3px] before:w-px before:bg-white/[0.06]">
        {items.map((a, i) => (
          <li key={a.id} className="relative pl-5">
            <span
              className={cn(
                "absolute top-[5.5px] left-0 size-[7px] rounded-full ring-2 ring-background",
                i === 0 ? "bg-foreground" : "bg-white/[0.18]",
              )}
            />
            <div className="flex items-baseline justify-between gap-3">
              <p
                className={cn(
                  "text-[13px] leading-[18px]",
                  i === 0 ? "font-medium text-foreground" : "text-foreground/80",
                )}
              >
                {TITLE[a.type] ?? tidy(a.message)}
              </p>
              <span className="t-12 shrink-0 whitespace-nowrap text-muted-foreground/70">
                {shortAgo(a.createdAt)}
              </span>
            </div>
            {TITLE[a.type] && (
              <p
                className="t-12 mt-0.5 line-clamp-3 leading-[17px] text-muted-foreground"
                title={tidy(a.message)}
              >
                {detail(a.message, TITLE[a.type]!)}
              </p>
            )}
            {a.actor && <p className="t-12 mt-0.5 text-muted-foreground/70">by {a.actor}</p>}
          </li>
        ))}
      </ol>
      {activity.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="t-12 mt-3 pl-5 text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          {all ? "Show less" : `Show all ${activity.length}`}
        </button>
      )}
    </div>
  );
}
