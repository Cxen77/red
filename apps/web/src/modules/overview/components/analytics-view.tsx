"use client";

import type { AnalyticsDTO, AnalyticsKpiDTO, AnalyticsRange } from "@hotfix/shared";
import { DownloadSimpleIcon, FolderIcon, PlugsIcon, PulseIcon } from "@phosphor-icons/react";
import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useState } from "react";
import { Card, CardHeader, IconTile, StatWell } from "@/components/app/primitives";
import { DeltaPill, PixelChart, Ring, StripedBar } from "@/components/common/metrics";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { compactNumber, formatDuration, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SOURCE_COLORS, SOURCE_LABELS } from "../constants";
import { useAnalytics } from "../hooks/use-analytics";
import { KPI_ICON, RangeSwitch } from "./dashboard-cards";

const RANGE_LABEL: Record<AnalyticsRange, string> = {
  "24h": "24 hours",
  "7d": "7 days",
  "14d": "14 days",
  "30d": "30 days",
};

function fmtKpi(k: AnalyticsKpiDTO, v: number | null) {
  if (v == null) return "n/a";
  if (k.format === "percent") return percent(v);
  if (k.format === "minutes") return formatDuration(v);
  return compactNumber(v);
}

function KpiRow({ data }: { data?: AnalyticsDTO }) {
  const kpis = data?.kpis.filter((k) => ["events", "incidents", "merged", "mttf"].includes(k.key));
  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {(kpis ?? [null, null, null, null]).map((k, i) =>
        k ? (
          <StatWell
            key={k.key}
            icon={KPI_ICON[k.key]?.icon}
            tone={KPI_ICON[k.key]?.tone}
            label={k.label}
            value={fmtKpi(k, k.value)}
            delta={
              <DeltaPill value={k.value} previous={k.previous} lowerIsBetter={k.lowerIsBetter} />
            }
            className="shadow-(--shadow-card)"
          />
        ) : (
          <Skeleton key={i} className="h-[112px] rounded-[14px]" />
        ),
      )}
    </div>
  );
}

const METRICS = [
  { key: "events", label: "Error events" },
  { key: "incidents", label: "New incidents" },
  { key: "fixes", label: "Fixes" },
] as const;

function TrendCard({ data, range }: { data?: AnalyticsDTO; range: AnalyticsRange }) {
  const [metric, setMetric] = useState<(typeof METRICS)[number]["key"]>("events");
  const labels =
    data?.buckets.map((b) =>
      format(parseISO(b.start), data.granularity === "hour" ? "HH:mm" : "MMM d"),
    ) ?? [];
  const totals = {
    events: data?.buckets.reduce((a, b) => a + b.events, 0) ?? 0,
    incidents: data?.buckets.reduce((a, b) => a + b.incidents, 0) ?? 0,
    fixes: data?.buckets.reduce((a, b) => a + b.prs + b.merged, 0) ?? 0,
  };
  const series = !data
    ? []
    : metric === "events"
      ? [
          {
            key: "events",
            label: "Events",
            color: "#ff6b6e",
            values: data.buckets.map((b) => b.events),
          },
        ]
      : metric === "incidents"
        ? [
            {
              key: "incidents",
              label: "Incidents",
              color: "#f2b450",
              values: data.buckets.map((b) => b.incidents),
            },
          ]
        : [
            {
              key: "merged",
              label: "Merged",
              color: "#f97316",
              values: data.buckets.map((b) => b.merged),
            },
            {
              key: "prs",
              label: "PRs opened",
              color: "#6aa8f8",
              values: data.buckets.map((b) => b.prs),
            },
          ];

  function download() {
    if (!data) return;
    const rows = [
      "start,events,incidents,prs,merged",
      ...data.buckets.map((b) => `${b.start},${b.events},${b.incidents},${b.prs},${b.merged}`),
    ];
    const url = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: `hotfix-${range}.csv`,
    });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card>
      <div className="grid grid-cols-3 border-b border-border/70">
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMetric(m.key)}
            aria-pressed={metric === m.key}
            className={cn(
              "relative flex flex-col gap-2 px-4 py-4 text-left transition-colors duration-150 first:rounded-tl-[12px] last:rounded-tr-[12px]",
              metric === m.key ? "bg-transparent" : "bg-black/20 hover:bg-black/10",
            )}
          >
            <span className="t-13 text-muted-foreground">{m.label}</span>
            <span className="t-20 font-medium tabular-nums text-foreground">
              {data ? compactNumber(totals[m.key]) : "…"}
            </span>
            {metric === m.key && (
              <span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-mint" />
            )}
          </button>
        ))}
      </div>
      <div className="p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-[12px] text-muted-foreground">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-[2px]" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={download} disabled={!data}>
            <DownloadSimpleIcon /> Export CSV
          </Button>
        </div>
        {data ? (
          <PixelChart series={series} labels={labels} rows={range === "30d" ? 10 : 12} />
        ) : (
          <Skeleton className="h-[200px]" />
        )}
      </div>
    </Card>
  );
}

function SourcesCard({ data }: { data?: AnalyticsDTO }) {
  return (
    <Card>
      <CardHeader
        icon={
          <IconTile>
            <PlugsIcon weight="fill" />
          </IconTile>
        }
        title="Where errors come from"
        description="Share of events by source"
      />
      <div className="space-y-4 p-4">
        {!data ? (
          <Skeleton className="h-32" />
        ) : data.sources.length === 0 ? (
          <p className="t-13 py-6 text-center text-muted-foreground">No events in this range.</p>
        ) : (
          data.sources.map((s) => (
            <div key={s.source}>
              <div className="t-13 mb-2 flex items-center justify-between">
                <span className="text-foreground">{SOURCE_LABELS[s.source]}</span>
                <span className="tabular-nums text-muted-foreground">
                  {compactNumber(s.count)} <span className="text-faint">· {percent(s.pct)}</span>
                </span>
              </div>
              <StripedBar value={s.pct} color={SOURCE_COLORS[s.source]} />
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

function ProjectsCard({ data }: { data?: AnalyticsDTO }) {
  return (
    <Card>
      <CardHeader
        icon={
          <IconTile>
            <FolderIcon weight="fill" />
          </IconTile>
        }
        title="Projects"
        description="Events and how many incidents got fixed"
      />
      {!data ? (
        <Skeleton className="m-4 h-32" />
      ) : (
        <div className="overflow-x-auto px-3 pb-3">
          <table className="t-13 w-full min-w-[400px] text-left">
            <thead className="t-12 text-muted-foreground">
              <tr className="[&>th]:bg-(--well) [&>th:first-child]:rounded-l-lg [&>th:last-child]:rounded-r-lg">
                <th className="px-2.5 py-2 font-normal">Project</th>
                <th className="px-2.5 py-2 text-right font-normal">Events</th>
                <th className="px-2.5 py-2 text-right font-normal">Open</th>
                <th className="px-2.5 py-2 text-right font-normal">Fix rate</th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((p) => (
                <tr key={p.id} className="transition-colors duration-150 hover:bg-white/[0.03]">
                  <td className="rounded-l-lg px-2.5 py-2.5">
                    <Link
                      href={`/projects/${p.id}`}
                      className="font-medium text-foreground hover:text-mint"
                    >
                      {p.name}
                    </Link>
                  </td>
                  <td className="px-2.5 py-2.5 text-right tabular-nums text-muted-foreground">
                    {compactNumber(p.events)}
                  </td>
                  <td
                    className={cn(
                      "px-2.5 py-2.5 text-right tabular-nums",
                      p.open ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {p.open}
                  </td>
                  <td className="rounded-r-lg px-2.5 py-2.5">
                    <span className="flex items-center justify-end gap-2 tabular-nums text-muted-foreground">
                      {percent(p.fixRate)}
                      <Ring value={p.fixRate} size={18} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function AnalyticsView() {
  const [range, setRange] = useState<AnalyticsRange>("7d");
  const { data, isFetching } = useAnalytics(range);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="t-13 flex items-center gap-2 text-muted-foreground">
          <PulseIcon className="size-4 text-faint" />
          Compared with the previous {RANGE_LABEL[range]}
          {isFetching && <span className="size-1.5 animate-pulse rounded-full bg-mint" />}
        </p>
        <RangeSwitch value={range} onChange={setRange} options={["24h", "7d", "14d", "30d"]} />
      </div>
      <KpiRow data={data} />
      <TrendCard data={data} range={range} />
      <div className="grid gap-4 lg:grid-cols-2">
        <SourcesCard data={data} />
        <ProjectsCard data={data} />
      </div>
    </div>
  );
}
