"use client";

import type { IncidentDetailDTO } from "@hotfix/shared";
import { SectionHeading } from "@/components/app/primitives";
import { PixelChart } from "@/components/common/metrics";
import { Skeleton } from "@/components/ui/skeleton";
import { useIncidentMetrics } from "../hooks/use-incidents";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The last 3 hours on the route behind a spike or slowdown incident. */
export function RouteMetricsCard({ incident }: { incident: IncidentDetailDTO }) {
  const isSignal = incident.kind !== "error" && !!incident.route;
  const { data } = useIncidentMetrics(incident.id, isSignal);
  if (!isSignal) return null;
  const points = data?.points ?? [];
  const labels = points.map((p) => time(p.at));
  const series =
    incident.kind === "spike"
      ? [
          {
            key: "ok",
            label: "OK requests",
            color: "#f97316",
            values: points.map((p) => p.requests - p.errors),
          },
          { key: "errors", label: "5xx", color: "#ff6b6e", values: points.map((p) => p.errors) },
        ]
      : [
          {
            key: "p95",
            label: "p95 (ms)",
            color: "#f2b450",
            values: points.map((p) => p.p95Ms ?? 0),
          },
        ];

  return (
    <section>
      <SectionHeading
        quiet
        title={<span className="font-mono text-[13px]">{incident.route}</span>}
        actions={
          <div className="flex gap-4 text-[12px] text-muted-foreground">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-[2px]" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        }
      />
      <div className="space-y-3 py-4">
        {data ? (
          points.some((p) => p.requests > 0) ? (
            <PixelChart series={series} labels={labels} rows={10} />
          ) : (
            <p className="text-sm text-faint">No requests in the last 3 hours.</p>
          )
        ) : (
          <Skeleton className="h-[160px]" />
        )}
        <p className="text-xs text-faint">Last 3 hours, 5-minute buckets.</p>
      </div>
    </section>
  );
}
