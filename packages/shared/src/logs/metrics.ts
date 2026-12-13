import type { AlertSensitivity } from "../constants";
import type { GenericEventInput } from "../schemas";
import { parseVercelBody, withSlash } from "./normalize";
import { normalizeRoute } from "./route";

/**
 * Request metrics per route and minute, for error-rate spikes and slowdowns. Latency is kept
 * as a small fixed-bucket histogram (never raw values), so percentiles stay cheap to merge.
 */

/** Upper bounds (ms) of the latency buckets; one more bucket holds everything slower. */
export const LATENCY_BOUNDS = [50, 100, 200, 400, 800, 1600, 3200, 6400, 12800] as const;
export const LATENCY_BUCKETS = LATENCY_BOUNDS.length + 1;

export function emptyHistogram(): number[] {
  return new Array(LATENCY_BUCKETS).fill(0);
}

export function bucketFor(ms: number): number {
  const i = LATENCY_BOUNDS.findIndex((b) => ms <= b);
  return i === -1 ? LATENCY_BOUNDS.length : i;
}

/** Percentile (0..1) from a histogram, interpolated inside the bucket. Null when empty. */
export function percentile(hist: number[], p: number): number | null {
  const total = hist.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const target = p * total;
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    const n = hist[i] ?? 0;
    if (n > 0 && seen + n >= target) {
      const lo = i === 0 ? 0 : (LATENCY_BOUNDS[i - 1] ?? 0);
      const hi = LATENCY_BOUNDS[i] ?? lo * 2;
      return Math.round(lo + ((target - seen) / n) * (hi - lo));
    }
    seen += n;
  }
  return LATENCY_BOUNDS.at(-1)! * 2;
}

export function addHistograms(a: number[], b: number[]): number[] {
  return Array.from({ length: LATENCY_BUCKETS }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
}

export interface RequestSample {
  route: string;
  status: number | null;
  durationMs: number | null;
  at: Date;
  /** Deployment the request was served by (git SHA or platform deployment id). */
  release?: string | null;
}

export interface MinuteMetric {
  route: string;
  minute: Date;
  requests: number;
  errors5xx: number;
  /** Requests that reported a duration (the histogram's total). */
  timed: number;
  latency: number[];
}

/** Static assets and framework internals aren't endpoints worth alerting on. */
function isAsset(route: string): boolean {
  return /^\/(_next|_vercel|static|assets)\//.test(route) || /\.[a-z0-9]{2,5}$/i.test(route);
}

export function aggregateSamples(samples: RequestSample[]): MinuteMetric[] {
  const map = new Map<string, MinuteMetric>();
  for (const s of samples) {
    if (isAsset(s.route)) continue;
    const minute = new Date(Math.floor(s.at.getTime() / 60_000) * 60_000);
    const key = `${s.route}|${minute.getTime()}`;
    let m = map.get(key);
    if (!m) {
      m = {
        route: s.route,
        minute,
        requests: 0,
        errors5xx: 0,
        timed: 0,
        latency: emptyHistogram(),
      };
      map.set(key, m);
    }
    m.requests++;
    if (s.status !== null && s.status >= 500) m.errors5xx++;
    if (s.durationMs !== null && Number.isFinite(s.durationMs) && s.durationMs >= 0) {
      m.timed++;
      const b = bucketFor(s.durationMs);
      m.latency[b] = (m.latency[b] ?? 0) + 1;
    }
  }
  return [...map.values()];
}

const toDate = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  if (Number.isFinite(n) && n > 0) return new Date(n < 1e12 ? n * 1000 : n);
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? new Date() : d;
};

// biome-ignore lint/suspicious/noExplicitAny: drain payloads are loosely typed
type Loose = Record<string, any>;

function vercelDuration(log: Loose): number | null {
  for (const v of [log.proxy?.duration, log.duration, log.executionDuration]) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  const m = /Duration:\s*([\d.]+)\s*ms/i.exec(String(log.message ?? ""));
  return m ? Number(m[1]) : null;
}

/**
 * Every request in a Vercel drain batch (not just the errors), one sample per request id.
 * Runs before the errors-only filter in normalizeVercel.
 */
export function extractRequestMetrics(body: unknown): RequestSample[] {
  const byRequest = new Map<string, Loose[]>();
  for (const log of parseVercelBody(body) as Loose[]) {
    if (!log || typeof log !== "object") continue;
    const id = log.requestId ?? log.id;
    if (!id) continue;
    const list = byRequest.get(id) ?? [];
    list.push(log);
    byRequest.set(id, list);
  }
  const samples: RequestSample[] = [];
  for (const logs of byRequest.values()) {
    // Function log lines carry statusCode -1; the request's real status is on another line.
    const withStatus =
      logs.find((l) => Number(l.proxy?.statusCode) >= 100) ??
      logs.find((l) => Number(l.statusCode) >= 100);
    const head = withStatus ?? logs[0]!;
    const route = normalizeRoute(withSlash(head.proxy?.path ?? head.path));
    if (!route) continue;
    const status = withStatus
      ? Number(
          Number(withStatus.proxy?.statusCode) >= 100
            ? withStatus.proxy?.statusCode
            : withStatus.statusCode,
        )
      : null;
    // Requests without a status line can't be counted for the error rate.
    if (status === null || status < 100) continue;
    const duration = logs.map(vercelDuration).find((d) => d !== null) ?? null;
    samples.push({
      route,
      status,
      durationMs: duration,
      at: toDate(head.timestamp),
      release: typeof head.deploymentId === "string" ? head.deploymentId : null,
    });
  }
  return samples;
}

/** Generic events that carry request info (status and/or duration). */
export function samplesFromGeneric(list: GenericEventInput[]): RequestSample[] {
  const samples: RequestSample[] = [];
  for (const e of list) {
    if (e.status === undefined && e.durationMs === undefined) continue;
    const route = normalizeRoute(e.route ?? e.url);
    if (!route) continue;
    samples.push({
      route,
      status: e.status ?? (e.level === "error" || e.level === "fatal" ? 500 : 200),
      durationMs: e.durationMs ?? null,
      at: e.timestamp !== undefined ? toDate(e.timestamp) : new Date(),
      release: e.release ?? null,
    });
  }
  return samples;
}

// ── Detection rules ──────────────────────────────────────────────────────

export interface WindowStats {
  requests: number;
  errors5xx: number;
  latency: number[];
}

export interface Thresholds {
  /** Error rate must reach this multiple of normal. */
  errorFactor: number;
  /** …with at least this many 5xx in the window. */
  minErrors: number;
  /** p95 must reach this multiple of normal. */
  slowFactor: number;
}

export const SENSITIVITY_THRESHOLDS: Record<AlertSensitivity, Thresholds> = {
  high: { errorFactor: 2, minErrors: 5, slowFactor: 1.5 },
  normal: { errorFactor: 3, minErrors: 20, slowFactor: 2 },
  low: { errorFactor: 5, minErrors: 50, slowFactor: 3 },
};

/** A 0% baseline counts as this, so one error on a quiet route isn't an "infinite" spike. */
const BASE_RATE_FLOOR = 0.005;
/** Too few requests to say anything. */
const MIN_REQUESTS = 20;
/** Slowdowns below this p95 aren't worth waking anyone for. */
const MIN_SLOW_P95_MS = 300;
/** Baselines need some traffic to be trusted. */
const MIN_BASE_REQUESTS = 50;

export interface SpikeFinding {
  kind: "spike";
  rate: number;
  baseRate: number;
  errors: number;
  requests: number;
}
export interface SlowFinding {
  kind: "slow";
  p95: number;
  baseP95: number;
  requests: number;
}

export function evaluateRoute(
  current: WindowStats,
  baseline: WindowStats,
  sensitivity: AlertSensitivity,
): { spike: SpikeFinding | null; slow: SlowFinding | null } {
  const t = SENSITIVITY_THRESHOLDS[sensitivity];
  let spike: SpikeFinding | null = null;
  let slow: SlowFinding | null = null;
  if (current.requests >= MIN_REQUESTS) {
    const rate = current.errors5xx / current.requests;
    const baseRate =
      baseline.requests >= MIN_BASE_REQUESTS ? baseline.errors5xx / baseline.requests : 0;
    if (
      current.errors5xx >= t.minErrors &&
      rate >= t.errorFactor * Math.max(baseRate, BASE_RATE_FLOOR)
    )
      spike = {
        kind: "spike",
        rate,
        baseRate,
        errors: current.errors5xx,
        requests: current.requests,
      };
    const p95 = percentile(current.latency, 0.95);
    const baseP95 = percentile(baseline.latency, 0.95);
    const timedBase = baseline.latency.reduce((a, b) => a + b, 0);
    if (
      p95 !== null &&
      baseP95 !== null &&
      timedBase >= MIN_BASE_REQUESTS &&
      p95 >= MIN_SLOW_P95_MS &&
      p95 >= t.slowFactor * baseP95
    )
      slow = { kind: "slow", p95, baseP95, requests: current.requests };
  }
  return { spike, slow };
}

export function formatRate(r: number): string {
  const pct = r * 100;
  if (pct === 0) return "0%";
  if (pct < 10) return `${pct.toFixed(1).replace(/\.0$/, "")}%`;
  return `${Math.round(pct)}%`;
}

export function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1).replace(/\.0$/, "")}s` : `${Math.round(ms)}ms`;
}
