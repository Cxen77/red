import { prisma } from "@hotfix/db";
import type { AnalyticsDTO, AnalyticsKpiDTO, AnalyticsRange, EventSource } from "@hotfix/shared";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RANGE_MS: Record<AnalyticsRange, number> = {
  "24h": DAY,
  "7d": 7 * DAY,
  "14d": 14 * DAY,
  "30d": 30 * DAY,
};

/** Counts and timings for one window [from, to). */
async function windowStats(workspaceId: string, projectIds: string[], from: Date, to: Date) {
  const [events, incidents, prs, merged] = await Promise.all([
    prisma.event.count({
      where: { projectId: { in: projectIds }, receivedAt: { gte: from, lt: to } },
    }),
    prisma.incident.count({ where: { workspaceId, firstSeenAt: { gte: from, lt: to } } }),
    prisma.fix.count({
      where: {
        incident: { workspaceId },
        prNumber: { not: null },
        createdAt: { gte: from, lt: to },
      },
    }),
    prisma.fix.findMany({
      where: { incident: { workspaceId }, status: "merged", mergedAt: { gte: from, lt: to } },
      select: { mergedAt: true, incident: { select: { firstSeenAt: true } } },
    }),
  ]);
  const ttf = merged.map(
    (f) => (f.mergedAt!.getTime() - f.incident.firstSeenAt.getTime()) / 60_000,
  );
  return {
    events,
    incidents,
    prs,
    merged: merged.length,
    fixRate: incidents ? Math.min(1, merged.length / incidents) : null,
    mttf: ttf.length ? Math.round(ttf.reduce((a, b) => a + b, 0) / ttf.length) : null,
  };
}

export async function getAnalytics(
  workspaceId: string,
  range: AnalyticsRange,
): Promise<AnalyticsDTO> {
  const now = new Date();
  const span = RANGE_MS[range];
  const granularity = range === "24h" ? "hour" : "day";
  const step = granularity === "hour" ? HOUR : DAY;

  // Align buckets to whole hours/days so labels read naturally.
  const end = new Date(now);
  if (granularity === "hour") end.setUTCMinutes(0, 0, 0);
  else end.setUTCHours(0, 0, 0, 0);
  const bucketCount = Math.round(span / step);
  const start = new Date(end.getTime() - (bucketCount - 1) * step);
  const prevStart = new Date(start.getTime() - span);

  const projects = await prisma.project.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
  });
  const projectIds = projects.map((p) => p.id);

  const [
    current,
    previous,
    eventRows,
    incidentRows,
    fixRows,
    sourceRows,
    perProjectEvents,
    perProjectIncidents,
    openRows,
    usage,
  ] = await Promise.all([
    windowStats(workspaceId, projectIds, start, now),
    windowStats(workspaceId, projectIds, prevStart, start),
    prisma.event.findMany({
      where: { projectId: { in: projectIds }, receivedAt: { gte: start } },
      select: { receivedAt: true },
    }),
    prisma.incident.findMany({
      where: { workspaceId, firstSeenAt: { gte: start } },
      select: { firstSeenAt: true, projectId: true },
    }),
    prisma.fix.findMany({
      where: {
        incident: { workspaceId },
        OR: [{ createdAt: { gte: start }, prNumber: { not: null } }, { mergedAt: { gte: start } }],
      },
      select: {
        createdAt: true,
        mergedAt: true,
        prNumber: true,
        incident: { select: { projectId: true } },
      },
    }),
    prisma.event.groupBy({
      by: ["source"],
      where: { projectId: { in: projectIds }, receivedAt: { gte: start } },
      _count: { _all: true },
    }),
    prisma.event.groupBy({
      by: ["projectId"],
      where: { projectId: { in: projectIds }, receivedAt: { gte: start } },
      _count: { _all: true },
    }),
    prisma.incident.groupBy({
      by: ["projectId"],
      where: { workspaceId, firstSeenAt: { gte: start } },
      _count: { _all: true },
    }),
    prisma.incident.groupBy({
      by: ["projectId"],
      where: { workspaceId, status: "open" },
      _count: { _all: true },
    }),
    prisma.analysis.aggregate({
      where: {
        incident: { workspaceId },
        createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) },
      },
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true },
    }),
  ]);

  const buckets = Array.from({ length: bucketCount }, (_, i) => ({
    start: new Date(start.getTime() + i * step).toISOString(),
    events: 0,
    incidents: 0,
    prs: 0,
    merged: 0,
  }));
  const at = (d: Date) => {
    const idx = Math.floor((d.getTime() - start.getTime()) / step);
    return idx >= 0 && idx < bucketCount ? buckets[idx] : undefined;
  };
  for (const e of eventRows) {
    const b = at(e.receivedAt);
    if (b) b.events++;
  }
  for (const i of incidentRows) {
    const b = at(i.firstSeenAt);
    if (b) b.incidents++;
  }
  for (const f of fixRows) {
    if (f.prNumber) {
      const b = at(f.createdAt);
      if (b) b.prs++;
    }
    if (f.mergedAt) {
      const b = at(f.mergedAt);
      if (b) b.merged++;
    }
  }

  const kpi = (
    key: AnalyticsKpiDTO["key"],
    label: string,
    format: AnalyticsKpiDTO["format"],
    lowerIsBetter: boolean,
  ): AnalyticsKpiDTO => ({
    key,
    label,
    format,
    lowerIsBetter,
    value: current[key],
    previous: previous[key],
  });

  const totalEvents = sourceRows.reduce((a, r) => a + r._count._all, 0);
  const count = (rows: { projectId: string; _count: { _all: number } }[], id: string) =>
    rows.find((r) => r.projectId === id)?._count._all ?? 0;

  return {
    range,
    granularity,
    buckets,
    kpis: [
      kpi("events", "Error events", "count", true),
      kpi("incidents", "New incidents", "count", true),
      kpi("prs", "Fix PRs opened", "count", false),
      kpi("merged", "Fixes merged", "count", false),
      kpi("fixRate", "Fix rate", "percent", false),
      kpi("mttf", "Mean time to fix", "minutes", true),
    ],
    sources: sourceRows
      .map((r) => ({
        source: r.source as EventSource,
        count: r._count._all,
        pct: totalEvents ? r._count._all / totalEvents : 0,
      }))
      .sort((a, b) => b.count - a.count),
    projects: projects
      .map((p) => {
        const incidents = count(perProjectIncidents, p.id);
        const merged = fixRows.filter((f) => f.mergedAt && f.incident.projectId === p.id).length;
        return {
          id: p.id,
          name: p.name,
          events: count(perProjectEvents, p.id),
          incidents,
          open: count(openRows, p.id),
          merged,
          fixRate: incidents ? Math.min(1, merged / incidents) : null,
        };
      })
      .sort((a, b) => b.events - a.events),
    usage: {
      since: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
      analyses: usage._count._all,
      inputTokens: usage._sum.inputTokens ?? 0,
      outputTokens: usage._sum.outputTokens ?? 0,
    },
  };
}
