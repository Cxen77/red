import type { Request, RequestHandler } from "express";
import { trustProxy } from "../config/env";
import { tooManyRequests } from "../lib/errors";

interface Bucket {
  tokens: number;
  updatedAt: number;
}

interface LimiterOptions {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
  /** Most keys kept at once; the least recently used are dropped first. */
  maxKeys?: number;
}

/**
 * In-memory token buckets. Good enough for a single instance; swap for Redis if you run several
 * API instances. Keys can come from the request (an ingest key, a link token), so the map is
 * capped: past maxKeys the least recently used bucket is dropped.
 */
export function createLimiter(opts: LimiterOptions) {
  const buckets = new Map<string, Bucket>();
  const refillPerMs = opts.limit / opts.windowMs;
  const maxKeys = opts.maxKeys ?? 10_000;

  setInterval(() => {
    const cutoff = Date.now() - opts.windowMs * 2;
    for (const [k, b] of buckets) if (b.updatedAt < cutoff) buckets.delete(k);
  }, opts.windowMs).unref?.();

  function refill(rawKey: string, now: number): [string, Bucket] {
    const key = rawKey.slice(0, 200);
    const bucket = buckets.get(key) ?? { tokens: opts.limit, updatedAt: now };
    bucket.tokens = Math.min(opts.limit, bucket.tokens + (now - bucket.updatedAt) * refillPerMs);
    bucket.updatedAt = now;
    // Map order is insertion order; re-inserting keeps the most recent at the end.
    buckets.delete(key);
    buckets.set(key, bucket);
    while (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value!);
    return [key, bucket];
  }

  const retryAfter = (b: Bucket) => Math.ceil((1 - b.tokens) / refillPerMs / 1000);

  return {
    /** Takes a token. Returns seconds to wait when none is left, otherwise 0. */
    take(key: string, now = Date.now()): number {
      const [, bucket] = refill(key, now);
      if (bucket.tokens < 1) return retryAfter(bucket);
      bucket.tokens -= 1;
      return 0;
    },
    /** Like take, without spending a token or remembering a key it hasn't seen. */
    peek(rawKey: string, now = Date.now()): number {
      const bucket = buckets.get(rawKey.slice(0, 200));
      if (!bucket) return 0;
      const tokens = Math.min(opts.limit, bucket.tokens + (now - bucket.updatedAt) * refillPerMs);
      return tokens < 1 ? Math.ceil((1 - tokens) / refillPerMs / 1000) : 0;
    },
    size: () => buckets.size,
  };
}

export function rateLimit(
  opts: LimiterOptions & { key?: (req: Request) => string },
): RequestHandler {
  const limiter = createLimiter(opts);
  return (req, res, next) => {
    const wait = limiter.take(opts.key?.(req) ?? req.ip ?? "anon");
    if (wait) {
      res.setHeader("Retry-After", wait);
      return next(tooManyRequests());
    }
    next();
  };
}

/** Client IPs mean something only behind a proxy that sets X-Forwarded-For (TRUST_PROXY). */
export const clientIpKnown = () => !!trustProxy;

/**
 * Limits failed attempts per client IP: requests with a token that doesn't exist or has expired.
 * Someone cycling through made-up tokens never hits a per-token limit, so this caps them. Only
 * counts responses with the given statuses, so normal traffic is unaffected. Off without
 * TRUST_PROXY, when every request would share the proxy's IP and one client could block all.
 *
 * Not for routes that services call (log drains, Slack): they send from shared addresses, so one
 * tenant's mistakes would block everyone else's traffic.
 */
export function limitFailures(
  opts: LimiterOptions & { name: string; statuses?: number[]; enabled?: () => boolean },
): RequestHandler {
  const limiter = createLimiter(opts);
  const statuses = new Set(opts.statuses ?? [401, 403, 404]);
  return (req, res, next) => {
    if (!(opts.enabled ?? clientIpKnown)()) return next();
    const key = `${opts.name}:${req.ip ?? "anon"}`;
    const wait = limiter.peek(key);
    if (wait) {
      res.setHeader("Retry-After", wait);
      return next(tooManyRequests());
    }
    res.on("finish", () => {
      if (statuses.has(res.statusCode)) limiter.take(key);
    });
    next();
  };
}
