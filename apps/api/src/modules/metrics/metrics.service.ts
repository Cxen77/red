import { prisma } from "@hotfix/db";
import {
  addHistograms,
  aggregateSamples,
  emptyHistogram,
  percentile,
  type RequestSample,
  type WindowStats,
} from "@hotfix/shared/logs";
import { logger } from "../../lib/logger";

/** Requests older than this are dropped. */
export const METRIC_RETENTION_DAYS = 8;
/** Routes per batch, so one noisy client can't create thousands of rows at once. */
const MAX_ROUTES_PER_BATCH = 200;

/** Add a batch of request samples to the per-minute counters (merged in the database). */
export async function recordSamples(projectId: string, samples: RequestSample[]): Promise<void> {
  if (samples.length === 0) return;
  const cutoff = Date.now() - METRIC_RETENTION_DAYS * 24 * 60 * 60_000;
  const rows = aggregateSamples(samples)
    .filter((m) => m.minute.getTime() > cutoff && m.minute.getTime() < Date.now() + 5 * 60_000)
    .slice(0, MAX_ROUTES_PER_BATCH);
  for (const m of rows) {
    try {
      await prisma.$executeRaw`
        INSERT INTO "RouteMetric" (id, "projectId", route, minute, requests, "errors5xx", timed, latency)
        VALUES (gen_random_uuid()::text, ${projectId}, ${m.route}, ${m.minute}, ${m.requests},
                ${m.errors5xx}, ${m.timed}, ${m.latency}::int[])
        ON CONFLICT ("projectId", route, minute) DO UPDATE SET
          requests = "RouteMetric".requests + EXCLUDED.requests,
          "errors5xx" = "RouteMetric"."errors5xx" + EXCLUDED."errors5xx",
          timed = "RouteMetric".timed + EXCLUDED.timed,
          latency = ARRAY(
            SELECT COALESCE(t.a, 0) + COALESCE(t.b, 0)
              FROM unnest("RouteMetric".latency, EXCLUDED.latency) WITH ORDINALITY AS t(a, b, n)
             ORDER BY t.n
          )`;
    } catch (err) {
      logger.warn("could not record route metrics", { projectId, route: m.route, err });
    }
  }
}

export async function pruneMetrics(): Promise<void> {
  await prisma.routeMetric.deleteMany({
    where: { minute: { lt: new Date(Date.now() - METRIC_RETENTION_DAYS * 24 * 60 * 60_000) } },
  });
}

type Row = { route: string; minute: Date; requests: number; errors5xx: number; latency: number[] };

export function sumRows(rows: Row[]): WindowStats {
  return rows.reduce<WindowStats>(
    (acc, r) => ({
      requests: acc.requests + r.requests,
      errors5xx: acc.errors5xx + r.errors5xx,
      latency: addHistograms(acc.latency, r.latency),
    }),
    { requests: 0, errors5xx: 0, latency: emptyHistogram() },
  );
}

export interface MetricPoint {
  at: string;
  requests: number;
  errors: number;
  p95Ms: number | null;
}

/** A route's traffic in buckets of `bucketMinutes`, for the incident chart. */
export async function routeSeries(
  projectId: string,
  route: string,
  opts: { hours?: number; bucketMinutes?: number; until?: Date } = {},
): Promise<MetricPoint[]> {
  const hours = opts.hours ?? 3;
  const bucket = (opts.bucketMinutes ?? 5) * 60_000;
  const until = opts.until ?? new Date();
  const from = new Date(Math.floor((until.getTime() - hours * 3600_000) / bucket) * bucket);
  const rows = await prisma.routeMetric.findMany({
    where: { projectId, route, minute: { gte: from, lte: until } },
    select: { route: true, minute: true, requests: true, errors5xx: true, latency: true },
  });
  const points: MetricPoint[] = [];
  for (let t = from.getTime(); t <= until.getTime(); t += bucket) {
    const inBucket = rows.filter((r) => r.minute.getTime() >= t && r.minute.getTime() < t + bucket);
    const s = sumRows(inBucket);
    points.push({
      at: new Date(t).toISOString(),
      requests: s.requests,
      errors: s.errors5xx,
      p95Ms: percentile(s.latency, 0.95),
    });
  }
  return points;
}
