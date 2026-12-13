import { type Incident, type Prisma, type Project, prisma } from "@hotfix/db";
import type { AlertSensitivity, IncidentKind } from "@hotfix/shared";
import {
  evaluateRoute,
  formatMs,
  formatRate,
  type SlowFinding,
  type SpikeFinding,
} from "@hotfix/shared/logs";
import { captureNewIncident } from "../../lib/analytics";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { workspaceHasAccess } from "../billing/billing.service";
import { enqueue } from "../jobs/queue";
import { claimNewIncident } from "../quotas/quotas";
import { pruneMetrics, sumRows } from "./metrics.service";

/**
 * Every couple of minutes: compare each route's last 10 minutes with what's normal for it,
 * and open (or resolve) spike / slowdown incidents. Thresholds come from the project's
 * Low / Normal / High alert sensitivity.
 */

export const DETECT_EVERY_MS = 2 * 60_000;
const WINDOW_MS = 10 * 60_000;
/** A spike incident resolves itself after this long back at normal. */
export const CALM_MS = 15 * 60_000;
const DAY = 24 * 60 * 60_000;

/** Baseline windows: the same hour on each of the last 7 days, or the last 6 hours for new projects. */
export function baselineWindows(now: Date, hasHistory: boolean): { from: Date; to: Date }[] {
  const t = now.getTime();
  if (!hasHistory) return [{ from: new Date(t - 6 * 3600_000), to: new Date(t - WINDOW_MS) }];
  return Array.from({ length: 7 }, (_, i) => ({
    from: new Date(t - (i + 1) * DAY - 30 * 60_000),
    to: new Date(t - (i + 1) * DAY + 30 * 60_000),
  }));
}

export type Finding = SpikeFinding | SlowFinding;

/** Plain-words title and explanation, e.g. "5xx on /api/checkout went from 0.4% to 6%". */
export function describeFinding(
  route: string,
  f: Finding,
  opts: { hasHistory: boolean; deploy?: string | null },
): { title: string; message: string } {
  const after = opts.deploy ? ` after deploy ${opts.deploy}` : "";
  const normal = opts.hasHistory ? "the same hour over the last 7 days" : "the last 6 hours";
  if (f.kind === "spike") {
    return {
      title: `5xx on ${route} went from ${formatRate(f.baseRate)} to ${formatRate(f.rate)}${after}`,
      message: `${f.errors} of ${f.requests} requests to ${route} failed with a 5xx in the last 10 minutes (${formatRate(f.rate)}). Normal for this route is ${formatRate(f.baseRate)}, based on ${normal}.`,
    };
  }
  return {
    title: `${route} got slower: p95 ${formatMs(f.baseP95)} → ${formatMs(f.p95)}${after}`,
    message: `The slowest 5% of requests to ${route} took ${formatMs(f.p95)} or more in the last 10 minutes (${f.requests} requests). Normal is about ${formatMs(f.baseP95)}, based on ${normal}.`,
  };
}

function severityFor(f: Finding): "medium" | "high" | "critical" {
  if (f.kind === "slow") return f.p95 >= 5 * f.baseP95 ? "high" : "medium";
  return f.rate >= 0.5 ? "critical" : f.rate >= 0.1 ? "high" : "medium";
}

/** Hook for deploy linking (Step 3c): the deploy that went out shortly before `at`, if any. */
export type DeployLookup = (
  projectId: string,
  at: Date,
) => Promise<{ label: string; release: string } | null>;
let findRecentDeploy: DeployLookup = async () => null;
export function setDeployLookup(fn: DeployLookup) {
  findRecentDeploy = fn;
}

export async function runDetector(now = new Date()): Promise<void> {
  await pruneMetrics().catch(() => {});
  // Claim projects atomically, so several workers don't evaluate the same project twice.
  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "Project" SET "lastDetectAt" = now()
     WHERE ("lastDetectAt" IS NULL OR "lastDetectAt" < now() - interval '100 seconds')
       AND (
         id IN (SELECT DISTINCT "projectId" FROM "RouteMetric" WHERE minute > now() - interval '15 minutes')
         OR id IN (SELECT "projectId" FROM "Incident" WHERE kind <> 'error' AND status = 'open')
       )
 RETURNING id`;
  for (const { id } of claimed) {
    try {
      await detectProject(id, now);
    } catch (err) {
      logger.warn("detector failed", { projectId: id, err });
    }
  }
}

export async function detectProject(projectId: string, now = new Date()): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || !(await workspaceHasAccess(project.workspaceId))) return;
  const sensitivity = (project.alertSensitivity as AlertSensitivity) ?? "normal";
  const windowStart = new Date(now.getTime() - WINDOW_MS);

  const current = await prisma.routeMetric.findMany({
    where: { projectId, minute: { gte: windowStart, lte: now } },
  });
  const routes = [...new Set(current.map((r) => r.route))];
  const hasHistory = !!(await prisma.routeMetric.findFirst({
    where: { projectId, minute: { lt: new Date(now.getTime() - DAY) } },
    select: { id: true },
  }));
  const windows = baselineWindows(now, hasHistory);
  const baseline = routes.length
    ? await prisma.routeMetric.findMany({
        where: {
          projectId,
          route: { in: routes },
          OR: windows.map((w) => ({ minute: { gte: w.from, lt: w.to } })),
        },
      })
    : [];

  const firing = new Map<string, Finding>(); // key: `${kind}:${route}`
  for (const route of routes) {
    if (project.mutedRoutes.includes(route)) continue;
    const cur = sumRows(current.filter((r) => r.route === route));
    const base = sumRows(baseline.filter((r) => r.route === route));
    const { spike, slow } = evaluateRoute(cur, base, sensitivity);
    if (spike) firing.set(`spike:${route}`, spike);
    if (slow) firing.set(`slow:${route}`, slow);
  }

  // Open signal incidents: still firing → keep open; calm for 15 minutes → resolve.
  const open = await prisma.incident.findMany({
    where: { projectId, kind: { in: ["spike", "slow"] }, status: "open" },
  });
  for (const incident of open) {
    const key = `${incident.kind}:${incident.route}`;
    if (firing.has(key) && !project.mutedRoutes.includes(incident.route ?? "")) {
      if (incident.calmSince)
        await prisma.incident.update({ where: { id: incident.id }, data: { calmSince: null } });
      continue;
    }
    if (!incident.calmSince) {
      await prisma.incident.update({ where: { id: incident.id }, data: { calmSince: now } });
    } else if (now.getTime() - incident.calmSince.getTime() >= CALM_MS) {
      await prisma.incident.update({
        where: { id: incident.id },
        data: { status: "resolved", resolvedAt: now, stage: "idle" },
      });
      await logActivity(incident.id, "incident.resolved", "Back to normal for 15 minutes");
      await enqueue("notify", { incidentId: incident.id, kind: "resolved" });
    }
  }

  for (const [key, finding] of firing) {
    const route = key.slice(key.indexOf(":") + 1);
    await upsertSignalIncident(project, finding, route, now, hasHistory);
  }
}

async function upsertSignalIncident(
  project: Project,
  finding: Finding,
  route: string,
  now: Date,
  hasHistory: boolean,
): Promise<void> {
  const kind: IncidentKind = finding.kind;
  const fp = `${kind}:${route}`;
  const existing = await prisma.incident.findUnique({
    where: { projectId_fingerprint: { projectId: project.id, fingerprint: fp } },
  });
  if (existing?.status === "open") {
    await prisma.incident.update({
      where: { id: existing.id },
      data: { lastSeenAt: now, calmSince: null },
    });
    return;
  }
  if (existing?.status === "ignored") return;

  const deploy = await findRecentDeploy(project.id, now).catch(() => null);
  const { title, message } = describeFinding(route, finding, {
    hasHistory,
    deploy: deploy?.label,
  });
  const severity = severityFor(finding);
  let incident: Incident;
  let isNew = false;
  if (existing) {
    incident = await prisma.incident.update({
      where: { id: existing.id },
      data: {
        status: "open",
        resolvedAt: null,
        calmSince: null,
        title,
        message,
        severity,
        occurrences: { increment: 1 },
        lastSeenAt: now,
        stage: "idle",
      },
    });
  } else {
    const created = await prisma.$transaction(async (tx) => {
      if (!(await claimNewIncident(tx, project.workspaceId))) return null;
      const ws = await tx.workspace.update({
        where: { id: project.workspaceId },
        data: { incidentSeq: { increment: 1 } },
        select: { incidentSeq: true },
      });
      return tx.incident.create({
        data: {
          workspaceId: project.workspaceId,
          projectId: project.id,
          seq: ws.incidentSeq,
          fingerprint: fp,
          kind,
          route,
          title,
          errorType: kind === "spike" ? "Error rate spike" : "Slowdown",
          message,
          culprit: route,
          severity,
          stage: "idle",
          firstSeenAt: now,
          lastSeenAt: now,
        },
      });
    });
    if (!created) return; // hosted daily limit for new incidents
    captureNewIncident(project.workspaceId, created, kind, "metrics");
    incident = created;
    isNew = true;
  }
  // One event per detection, so the incident page and the diagnosis have the numbers.
  await prisma.event.create({
    data: {
      incidentId: incident.id,
      projectId: project.id,
      level: "error",
      source: "http",
      message,
      errorType: incident.errorType,
      release: deploy?.release ?? null,
      metadata: { route, ...finding } as unknown as Prisma.InputJsonValue,
      occurredAt: now,
    },
  });
  await logActivity(
    incident.id,
    isNew ? "incident.created" : "incident.regressed",
    isNew ? "Detected from request metrics" : "Detected again",
  );
  // A spike right after a deploy is worth a diagnosis (the deploy's commits are the suspects).
  if (deploy && project.autoAnalyze) {
    await prisma.incident.update({ where: { id: incident.id }, data: { stage: "queued" } });
    await enqueue("analyze_incident", { incidentId: incident.id });
  } else {
    await enqueue("notify", { incidentId: incident.id, kind: isNew ? "new" : "regressed" });
  }
}
