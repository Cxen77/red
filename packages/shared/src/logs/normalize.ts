import type { EventLevel, EventSource } from "../constants";
import type { GenericEventInput, TextIngestInput } from "../schemas";
import type { StackFrame } from "../types";
import { extractErrors } from "./detect";
import { methodOf, normalizeRoute } from "./route";
import { parseStack } from "./stack";

/** Source-agnostic error event, produced by every ingest adapter. */
export interface NormalizedEvent {
  source: EventSource;
  level: EventLevel;
  errorType: string | null;
  message: string;
  stack: string | null;
  frames: StackFrame[];
  environment: string | null;
  release: string | null;
  service: string | null;
  url: string | null;
  occurredAt: Date;
  metadata: Record<string, unknown>;
  /** Normalized route ("/users/:id") and HTTP method, when known. */
  route?: string | null;
  method?: string | null;
  /** HTTP status the request ended with, when the source reports it. */
  status?: number | null;
}

function toDate(value: unknown): Date {
  if (typeof value === "number") return new Date(value < 1e12 ? value * 1000 : value);
  if (typeof value === "string") {
    const n = Number(value);
    if (!Number.isNaN(n) && value.trim() !== "") return toDate(n);
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

// ── Generic JSON ───────────────────────────────────────────────────────────
export function normalizeGeneric(
  input: GenericEventInput,
  source: EventSource = input.source ?? (input.context?.source === "cli" ? "cli" : "http"),
): NormalizedEvent {
  const stack = input.stack ?? null;
  let errorType = input.errorType ?? null;
  let message = input.message;
  const http = {
    route: normalizeRoute(input.route ?? input.url),
    method: input.method?.toUpperCase() ?? methodOf(input.url),
    status: input.status ?? null,
  };
  // Allow `message` to contain a full "TypeError: x\n    at ..." blob.
  if (!stack && !errorType) {
    const [detected] = extractErrors(message);
    if (detected) {
      return {
        source,
        level: input.level ?? detected.level,
        errorType: detected.errorType,
        message: detected.message,
        stack: detected.stack,
        frames: detected.frames,
        environment: input.environment ?? null,
        release: input.release ?? null,
        service: input.service ?? null,
        url: input.url ?? null,
        occurredAt: toDate(input.timestamp),
        metadata: input.context ?? {},
        ...http,
      };
    }
  }
  const HEAD = /^((?:[A-Z][\w$]*)?(?:Error|Exception))\s*:\s*(.*)$/;
  if (!errorType && stack) {
    const head = HEAD.exec(stack.split("\n")[0] ?? "");
    if (head) {
      errorType = head[1]!;
      message = message || head[2]!;
    }
  }
  if (!errorType) {
    const head = HEAD.exec(message.split("\n")[0] ?? "");
    if (head) errorType = head[1]!;
  }
  // "TypeError: x" with errorType "TypeError" → message "x", so it groups with other sources.
  if (errorType && message.startsWith(`${errorType}: `))
    message = message.slice(errorType.length + 2);
  return {
    source,
    level: input.level ?? "error",
    errorType,
    message,
    stack,
    frames: stack ? parseStack(stack) : [],
    environment: input.environment ?? null,
    release: input.release ?? null,
    service: input.service ?? null,
    url: input.url ?? null,
    occurredAt: toDate(input.timestamp),
    metadata: input.context ?? {},
    ...http,
  };
}

// ── Raw text (CLI, docker logs, piped output) ──────────────────────────────
export function normalizeText(input: TextIngestInput): NormalizedEvent[] {
  return extractErrors(input.text).map((e) => ({
    source: input.source ?? "cli",
    level: e.level,
    errorType: e.errorType,
    message: e.message,
    stack: e.stack,
    frames: e.frames,
    environment: input.environment ?? "development",
    release: input.release ?? null,
    service: input.service ?? null,
    url: null,
    occurredAt: new Date(),
    metadata: {},
  }));
}

// ── Vercel log drain ───────────────────────────────────────────────────────
interface VercelLog {
  id?: string;
  message?: string;
  timestamp?: number;
  type?: string;
  source?: string;
  level?: string;
  statusCode?: number;
  host?: string;
  path?: string;
  environment?: string;
  deploymentId?: string;
  projectName?: string;
  requestId?: string;
  branch?: string;
  entrypoint?: string;
  proxy?: { statusCode?: number; path?: string; host?: string; method?: string };
}

export function parseVercelBody(body: unknown): VercelLog[] {
  if (Array.isArray(body)) return body as VercelLog[];
  if (typeof body === "string") {
    return body
      .split("\n")
      .filter((l) => l.trim())
      .flatMap((l) => {
        try {
          const v = JSON.parse(l);
          return Array.isArray(v) ? v : [v];
        } catch {
          return [];
        }
      });
  }
  if (body && typeof body === "object") return [body as VercelLog];
  return [];
}

function isErrorish(log: VercelLog): boolean {
  if (log.level === "error" || log.level === "fatal") return true;
  if (log.type === "stderr") return true;
  // A 5xx is a failure even when the function logged nothing.
  return (statusOf(log) ?? 0) >= 500;
}

function statusOf(log: VercelLog): number | null {
  // The proxy has the request's real status; function lines carry -1.
  const status = [log.proxy?.statusCode, log.statusCode].find(
    (s) => typeof s === "number" && s >= 100,
  );
  return status ?? null;
}

export const withSlash = (p: string | undefined) => (p && !p.startsWith("/") ? `/${p}` : p);

export function normalizeVercel(body: unknown): NormalizedEvent[] {
  const logs = parseVercelBody(body).filter((l) => l && typeof l === "object" && isErrorish(l));
  // A single request's stack trace may be split across log lines, so stitch them per request.
  const groups = new Map<string, VercelLog[]>();
  for (const log of logs) {
    const key = log.requestId ?? log.deploymentId ?? log.id ?? "_";
    const group = groups.get(key) ?? [];
    group.push(log);
    groups.set(key, group);
  }

  const events: NormalizedEvent[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    const first = group[0]!;
    const text = group.map((l) => l.message ?? "").join("\n");
    const detected = extractErrors(text);
    // Function log lines have a relative path and status -1; the proxy line has the request.
    const req = group.find((l) => l.proxy?.path) ?? first;
    const path = withSlash(req.proxy?.path ?? req.path ?? first.path);
    const route = normalizeRoute(path);
    const method = req.proxy?.method?.toUpperCase() ?? null;
    const statusCode = group
      .map((l) => Number(l.proxy?.statusCode ?? l.statusCode))
      .find((n) => n >= 100);
    const base = {
      route,
      method,
      source: "vercel" as const,
      environment: str(first.environment) ?? "production",
      release: str(first.deploymentId),
      service: str(first.projectName) ?? str(first.entrypoint),
      url:
        (req.proxy?.host ?? req.host ?? first.host)
          ? `https://${req.proxy?.host ?? req.host ?? first.host}${path ?? ""}`
          : null,
      occurredAt: toDate(first.timestamp),
      metadata: {
        requestId: first.requestId,
        deploymentId: first.deploymentId,
        branch: first.branch,
        statusCode: statusCode ?? first.statusCode ?? first.proxy?.statusCode,
        vercelSource: first.source,
      },
    };
    if (detected.length > 0) {
      for (const d of detected) {
        events.push({
          ...base,
          level: d.level,
          errorType: d.errorType,
          message: d.message,
          stack: d.stack,
          frames: d.frames,
        });
      }
    } else {
      // No stack trace: an error log line, or a 5xx with nothing logged.
      const status = group.map(statusOf).find((s) => s !== null && s >= 500) ?? null;
      if (first.level !== "error" && first.level !== "fatal" && status === null) continue;
      const fallback = status ? `${status} on ${method ? `${method} ` : ""}${route ?? "/"}` : "";
      const message = (text.trim().split("\n")[0] || fallback).slice(0, 2000);
      if (message) {
        events.push({
          ...base,
          level: first.level === "fatal" ? "fatal" : "error",
          errorType: null,
          message,
          stack: null,
          frames: [],
        });
      }
    }
  }
  return events;
}

// ── Sentry webhook ─────────────────────────────────────────────────────────
interface SentryFrame {
  filename?: string;
  abs_path?: string;
  module?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
}
interface SentryException {
  type?: string;
  value?: string;
  stacktrace?: { frames?: SentryFrame[] };
}
// biome-ignore lint/suspicious/noExplicitAny: Sentry payloads are loosely typed
type Loose = Record<string, any>;

function sentryFramesToStack(type: string, value: string, frames: StackFrame[]): string {
  return [
    `${type}: ${value}`,
    ...frames.map(
      (f) => `    at ${f.fn ?? "<anonymous>"} (${f.file}:${f.line ?? 0}:${f.column ?? 0})`,
    ),
  ].join("\n");
}

/** Sentry tags come as [["key","value"], ...] or [{ key, value }, ...]. */
function sentryTag(event: Loose, key: string): string | null {
  const tags: unknown[] = Array.isArray(event.tags) ? event.tags : [];
  for (const t of tags) {
    if (Array.isArray(t) && t[0] === key) return str(t[1]);
    if (t && typeof t === "object" && (t as Loose).key === key) return str((t as Loose).value);
  }
  return null;
}

export function normalizeSentry(body: unknown): NormalizedEvent[] {
  if (!body || typeof body !== "object") return [];
  const b = body as Loose;
  const event: Loose | undefined =
    b.data?.event ?? b.data?.error ?? b.event ?? (b.exception ? b : undefined);
  const issue: Loose | undefined = b.data?.issue;

  if (event) {
    const values: SentryException[] = event.exception?.values ?? event.exception ?? [];
    const exc = Array.isArray(values) ? values[values.length - 1] : undefined;
    const rawFrames: SentryFrame[] = exc?.stacktrace?.frames ?? event.stacktrace?.frames ?? [];
    // Sentry frames are oldest-first; we store most-recent-first.
    const frames: StackFrame[] = [...rawFrames].reverse().map((f) => ({
      file: f.abs_path || f.filename || f.module || "<unknown>",
      fn: f.function || undefined,
      line: f.lineno,
      column: f.colno,
      inApp: f.in_app ?? true,
    }));
    const errorType = exc?.type ?? null;
    const message =
      exc?.value ?? event.message ?? event.title ?? event.logentry?.formatted ?? "Sentry event";
    const levelRaw = String(event.level ?? "error");
    const level: EventLevel = (["fatal", "error", "warning", "info"] as const).includes(
      levelRaw as EventLevel,
    )
      ? (levelRaw as EventLevel)
      : "error";
    return [
      {
        source: "sentry",
        level,
        errorType,
        message: String(message),
        stack: frames.length
          ? sentryFramesToStack(errorType ?? "Error", String(message), frames)
          : null,
        frames,
        environment: str(event.environment) ?? sentryTag(event, "environment"),
        release: str(event.release) ?? sentryTag(event, "release"),
        service:
          str(event.server_name) ??
          sentryTag(event, "server_name") ??
          str(b.project_slug) ??
          str(b.project),
        url: str(event.request?.url) ?? str(event.web_url) ?? str(b.url),
        route: normalizeRoute(str(event.request?.url)),
        method: str(event.request?.method)?.toUpperCase() ?? null,
        occurredAt: toDate(event.timestamp ?? event.datetime ?? event.received),
        metadata: {
          sentryEventId: event.event_id,
          sentryIssueUrl: event.web_url ?? b.url,
          culprit: event.culprit,
        },
      },
    ];
  }

  // Issue webhooks also fire on resolve, ignore and assign; only a new issue is an error.
  if (issue && (b.action === undefined || b.action === "created")) {
    return [
      {
        source: "sentry",
        level: issue.level === "fatal" ? "fatal" : "error",
        errorType: str(issue.metadata?.type),
        message: String(issue.metadata?.value ?? issue.title ?? "Sentry issue"),
        stack: null,
        frames: [],
        environment: null,
        release: null,
        service: str(issue.project?.slug),
        url: null,
        occurredAt: toDate(issue.lastSeen ?? issue.firstSeen),
        metadata: {
          sentryIssueId: issue.id,
          sentryIssueUrl: issue.web_url ?? issue.permalink,
          culprit: issue.culprit,
        },
      },
    ];
  }
  return [];
}
