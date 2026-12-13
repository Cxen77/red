"use client";

import type { AnalyticsKpiDTO, AnalyticsRange, OverviewStatsDTO, Severity } from "@hotfix/shared";
import { plainDashes } from "@hotfix/shared";
import {
  ArrowRightIcon,
  BroadcastIcon,
  CalendarDotsIcon,
  ChartBarIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  SirenIcon,
  TimerIcon,
  WarningCircleIcon,
  WrenchIcon,
} from "@phosphor-icons/react";
import { addDays, format, isSameDay, startOfDay } from "date-fns";
import Link from "next/link";
import { useState } from "react";
import {
  Card,
  CardHeader,
  EmptyState,
  IconTile,
  StatWell,
  Tag,
  type Tone,
} from "@/components/app/primitives";
import { CodePanel, filesFromDiff } from "@/components/common/code-panel";
import { InlineMarkdown } from "@/components/common/markdown-text";
import { DeltaPill, PixelChart } from "@/components/common/metrics";
import { StatusPill } from "@/components/common/status-pill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { compactNumber, formatDuration, percent, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useIncident } from "@/modules/incidents/hooks/use-incidents";
import { SOURCE_COLORS, SOURCE_LABELS } from "../constants";
import { useAnalytics } from "../hooks/use-analytics";

const SEVERITY_TONE: Record<Severity, Tone> = {
  critical: "red",
  high: "red",
  medium: "amber",
  low: "neutral",
};
const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

/* ── Range switch ───────────────────────────────────────────────────────── */

export function RangeSwitch({
  value,
  onChange,
  options = ["24h", "7d", "30d"],
}: {
  value: AnalyticsRange;
  onChange: (r: AnalyticsRange) => void;
  options?: AnalyticsRange[];
}) {
  return (
    <div className="flex rounded-lg bg-white/[0.04] p-0.5 shadow-[0_0_0_1px_rgb(255_255_255/0.05)]">
      {options.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={cn(
            "h-6 rounded-md px-2 text-[12px] font-medium tabular-nums transition-colors duration-150",
            r === value
              ? "bg-selected text-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_1px_2px_rgb(0_0_0/0.3)]"
              : "text-faint hover:text-muted-foreground",
          )}
        >
          {r.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/* ── Overview card: three numbers + activity ────────────────────────────── */

function fmt(k: AnalyticsKpiDTO, v: number | null) {
  if (v == null) return "n/a";
  if (k.format === "percent") return percent(v);
  if (k.format === "minutes") return formatDuration(v);
  return compactNumber(v);
}

export const KPI_ICON: Record<string, { icon: React.ReactNode; tone: Tone }> = {
  events: { icon: <WarningCircleIcon weight="fill" />, tone: "red" },
  incidents: { icon: <SirenIcon weight="fill" />, tone: "amber" },
  merged: { icon: <GitMergeIcon weight="fill" />, tone: "mint" },
  mttf: { icon: <TimerIcon weight="fill" />, tone: "blue" },
};

export function OverviewCard() {
  const [range, setRange] = useState<AnalyticsRange>("7d");
  const { data } = useAnalytics(range);
  const kpis = data?.kpis.filter(
    (k) => k.key === "events" || k.key === "incidents" || k.key === "merged",
  );
  const labels =
    data?.buckets.map((b) =>
      format(new Date(b.start), data.granularity === "hour" ? "HH:mm" : "MMM d"),
    ) ?? [];

  return (
    <Card>
      <CardHeader
        icon={
          <IconTile>
            <ChartBarIcon weight="fill" />
          </IconTile>
        }
        title="Activity"
        description={`Compared with the previous ${range === "24h" ? "24 hours" : range === "7d" ? "7 days" : "30 days"}`}
        actions={<RangeSwitch value={range} onChange={setRange} />}
      />
      <div className="grid grid-cols-1 gap-3 px-5 sm:grid-cols-3">
        {(kpis ?? [null, null, null]).map((k, i) =>
          k ? (
            <StatWell
              key={k.key}
              icon={KPI_ICON[k.key]?.icon}
              tone={KPI_ICON[k.key]?.tone}
              label={k.label}
              value={fmt(k, k.value)}
              delta={
                <DeltaPill value={k.value} previous={k.previous} lowerIsBetter={k.lowerIsBetter} />
              }
            />
          ) : (
            <Skeleton key={i} className="h-[112px] rounded-[14px]" />
          ),
        )}
      </div>
      <div className="px-5 pt-5 pb-4">
        {data ? (
          <PixelChart
            rows={9}
            labels={labels}
            series={[
              {
                key: "fixes",
                label: "Fixes",
                color: "#f97316",
                values: data.buckets.map((b) => b.prs + b.merged),
              },
              {
                key: "events",
                label: "Errors",
                color: "#ff6b6e",
                values: data.buckets.map((b) => b.events),
              },
            ]}
          />
        ) : (
          <Skeleton className="h-[130px]" />
        )}
        {data && (
          <div className="t-12 mt-4 flex items-center justify-center gap-5 text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-[#ff6b6e]" /> Errors
              <span className="text-foreground tabular-nums">
                {compactNumber(data.buckets.reduce((a, b) => a + b.events, 0))}
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-mint" /> Fixes
              <span className="text-foreground tabular-nums">
                {compactNumber(data.buckets.reduce((a, b) => a + b.prs + b.merged, 0))}
              </span>
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}

/* ── What IncidentLens is working on ──────────────────────────────────────────── */

function Preview({ id }: { id: string }) {
  const { data: incident } = useIncident(id);
  if (!incident) return <Skeleton className="h-36" />;
  if (incident.fix?.diff) {
    return (
      <div className="space-y-3">
        {incident.analysis?.summary && (
          <p className="t-13 text-pretty text-muted-foreground">
            <InlineMarkdown text={incident.analysis.summary} />
          </p>
        )}
        <CodePanel
          files={filesFromDiff(incident.fix.diff)}
          height={170}
          showModes={false}
          showTree={false}
        />
      </div>
    );
  }
  if (incident.analysis?.status === "completed") {
    return (
      <p className="t-13 text-pretty text-muted-foreground">
        <InlineMarkdown text={incident.analysis.summary ?? ""} />
      </p>
    );
  }
  return (
    <p className="t-13 flex items-center gap-2 text-muted-foreground">
      <CircleNotchIcon className="size-3.5 animate-spin text-warning" />
      Reading the stack trace and the files involved…
    </p>
  );
}

export function WorkingOnCard({ stats }: { stats?: OverviewStatsDTO }) {
  const items = stats?.inFlight ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const active = selected ?? items[0]?.id ?? null;

  return (
    <Card>
      <CardHeader
        icon={
          <IconTile>
            <WrenchIcon weight="fill" />
          </IconTile>
        }
        title="IncidentLens is working on"
        description={
          stats
            ? `${stats.workingCount} incident${stats.workingCount === 1 ? "" : "s"} in the pipeline`
            : undefined
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/incidents">View all</Link>
          </Button>
        }
      />
      {!stats ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<CheckCircleIcon />}
          title="Nothing in the pipeline"
          hint="When something breaks, you'll see IncidentLens work through it here."
        />
      ) : (
        <ul className="p-1.5">
          {items.map((i) => {
            const open = i.id === active;
            return (
              <li key={i.id} className="border-b border-border/60 last:border-b-0">
                <button
                  type="button"
                  onClick={() => setSelected(i.id)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.025]"
                >
                  <Tag tone={SEVERITY_TONE[i.severity]} className="w-[58px] justify-center">
                    {SEVERITY_LABEL[i.severity]}
                  </Tag>
                  <span className="min-w-0 flex-1">
                    <span className="t-14 block truncate font-medium text-foreground">
                      {plainDashes(i.title)}
                    </span>
                    <span className="t-12 block truncate text-faint">
                      {i.shortId} · {i.projectName}
                      {i.culprit ? ` · ${i.culprit}` : ""}
                    </span>
                  </span>
                  <StatusPill stage={i.stage} />
                </button>
                {open && (
                  <div className="px-2.5 pt-1 pb-3 sm:pl-[82px]">
                    <Preview id={i.id} />
                    <Link
                      href={`/incidents/${i.id}`}
                      className="t-12 mt-3 inline-flex items-center gap-1 font-medium text-mint hover:underline"
                    >
                      Open incident <ArrowRightIcon className="size-3" />
                    </Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ── On call: week strip + milestone cards ──────────────────────────────── */

const KIND: Record<
  "opened" | "pr" | "merged",
  { label: string; tone: Tone; icon: React.ReactNode }
> = {
  opened: { label: "New incident", tone: "red", icon: <WarningCircleIcon weight="fill" /> },
  pr: { label: "PR opened", tone: "blue", icon: <GitPullRequestIcon weight="bold" /> },
  merged: { label: "Merged", tone: "mint", icon: <GitMergeIcon weight="bold" /> },
};

export function OnCallCard({ stats }: { stats?: OverviewStatsDTO }) {
  const today = startOfDay(new Date());
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const [day, setDay] = useState(today);
  const items = (stats?.timeline ?? []).filter((t) => isSameDay(new Date(t.at), day)).reverse();

  return (
    <Card>
      <CardHeader
        icon={
          <IconTile>
            <CalendarDotsIcon weight="fill" />
          </IconTile>
        }
        title="On call"
        description="What happened, day by day"
      />
      <div className="grid grid-cols-7 border-b border-border/70 px-1.5">
        {days.map((d) => {
          const selected = isSameDay(d, day);
          const count = stats?.timeline.filter((t) => isSameDay(new Date(t.at), d)).length ?? 0;
          return (
            <button
              key={d.toISOString()}
              type="button"
              onClick={() => setDay(d)}
              aria-pressed={selected}
              className={cn(
                "relative flex flex-col items-center gap-1 py-2.5 transition-colors duration-150",
                selected ? "text-foreground" : "text-faint hover:text-muted-foreground",
              )}
            >
              <span className="text-[11.5px]">{format(d, "EEE")}</span>
              <span className="text-[14px] font-medium tabular-nums">{format(d, "d")}</span>
              <span
                className={cn(
                  "size-1 rounded-full",
                  count ? (selected ? "bg-mint" : "bg-faint") : "bg-transparent",
                )}
              />
              {selected && (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-mint" />
              )}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-2 p-3">
        {!stats ? (
          <Skeleton className="h-24" />
        ) : items.length === 0 ? (
          <EmptyState
            className="py-8"
            icon={<CalendarDotsIcon />}
            title={isSameDay(day, today) ? "Quiet so far today" : "Nothing on this day"}
            hint="New incidents, pull requests and merges show up here."
          />
        ) : (
          items.slice(0, 4).map((t) => (
            <Link
              key={`${t.incidentId}-${t.kind}-${t.at}`}
              href={`/incidents/${t.incidentId}`}
              className="press rounded-lg bg-white/[0.025] p-3 shadow-[0_0_0_1px_rgb(255_255_255/0.05)] hover:bg-white/[0.045]"
            >
              <div className="flex items-center gap-2">
                <Tag tone={KIND[t.kind].tone} icon={KIND[t.kind].icon}>
                  {KIND[t.kind].label}
                </Tag>
                <span className="t-12 ml-auto tabular-nums text-faint">
                  {format(new Date(t.at), "HH:mm")}
                </span>
              </div>
              <p className="t-14 mt-2.5 line-clamp-2 font-medium text-pretty text-foreground">
                {t.title}
              </p>
              <p className="t-12 mt-1 text-faint">{t.shortId}</p>
            </Link>
          ))
        )}
        {items.length > 4 && (
          <p className="t-12 px-1 text-faint">+{items.length - 4} more that day</p>
        )}
      </div>
    </Card>
  );
}

/* ── Signals: the latest raw events ─────────────────────────────────────── */

export function SignalsCard({ stats }: { stats?: OverviewStatsDTO }) {
  return (
    <Card>
      <CardHeader
        icon={
          <IconTile>
            <BroadcastIcon weight="fill" />
          </IconTile>
        }
        title="Signals"
        description={
          stats?.lastEventAt ? `Last event ${timeAgo(stats.lastEventAt)}` : "Waiting for events"
        }
      />
      <ul className="p-1.5">
        {!stats ? (
          <Skeleton className="m-2 h-24" />
        ) : stats.signals.length === 0 ? (
          <EmptyState
            className="py-8"
            title="No events yet"
            hint="Send a test error from a project's Connect tab."
          />
        ) : (
          stats.signals.slice(0, 5).map((s) => (
            <li key={s.id}>
              <Link
                href={`/incidents/${s.incidentId}`}
                className="flex items-start gap-3 rounded-lg px-2.5 py-2 transition-colors duration-150 hover:bg-white/[0.03]"
              >
                <span
                  className="mt-[5.5px] size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: SOURCE_COLORS[s.source] }}
                />
                <span className="min-w-0 flex-1">
                  <span className="t-13 block truncate text-foreground">{s.message}</span>
                  <span className="t-12 block truncate text-faint">
                    {SOURCE_LABELS[s.source]} · {s.projectName} · {timeAgo(s.occurredAt)}
                  </span>
                </span>
              </Link>
            </li>
          ))
        )}
      </ul>
    </Card>
  );
}
