import { type Fix, type Prisma, prisma } from "@hotfix/db";
import { env } from "../../config/env";
import { captureForIncident } from "../../lib/analytics";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { githubForProject } from "../github/github.app";
import { enqueue } from "../jobs/queue";
import { registerJobHandler } from "../jobs/registry";

/**
 * A merge isn't recovery. After a merge the incident stays open ("Fix merged, recovery
 * unconfirmed") until Hotfix sees events from a release that contains the merge commit. The
 * recurrence window starts then: no error for FIX_VERIFY_MINUTES confirms recovery, an error
 * from that release (or a later one) means the fix didn't hold. With no newer release, the
 * incident stays unconfirmed until a person closes it.
 */

const MIN = 60_000;

/** Errors this soon after a merge are expected (the deploy isn't out yet). Legacy fixes only. */
export function withinGrace(mergedAt: Date, at: Date): boolean {
  return at.getTime() - mergedAt.getTime() < env.FIX_GRACE_MINUTES * MIN;
}

/** The most recent merged fix that hasn't been judged yet, if any. */
export async function pendingMergedFix(incidentId: string) {
  return prisma.fix.findFirst({
    where: { incidentId, status: "merged", outcome: null, mergedAt: { not: null } },
    orderBy: { mergedAt: "desc" },
  });
}

/**
 * Does this event show the error after the fix went live? Events from a release first seen
 * before the fix's release are old code still running (rollout overlap) and don't count. Events
 * without a release count once the deploy grace period has passed.
 */
export function countsAsRecurrence(
  fix: Pick<Fix, "deployedAt">,
  event: { occurredAt: Date; release: string | null },
  releaseSeenAt: Date | null | undefined,
): boolean {
  if (!fix.deployedAt || event.occurredAt < fix.deployedAt) return false;
  if (!event.release)
    return event.occurredAt.getTime() - fix.deployedAt.getTime() >= env.FIX_GRACE_MINUTES * MIN;
  // A release with no deploy row yet is newer than every release seen so far.
  return !releaseSeenAt || releaseSeenAt >= fix.deployedAt;
}

export async function releaseSeenAt(projectId: string, release: string | null) {
  if (!release) return null;
  const deploy = await prisma.deploy.findUnique({
    where: { projectId_release: { projectId, release: release.trim().slice(0, 120) } },
    select: { at: true },
  });
  return deploy?.at ?? null;
}

/** For analytics, once the transaction that marked the recurrence has committed. */
export function captureRecurrence(incidentId: string, since: Date) {
  captureForIncident(incidentId, "fix_outcome_recorded", {
    outcome: "recurred",
    minutes_after: Math.max(1, Math.round((Date.now() - since.getTime()) / MIN)),
  });
}

/** The error came back after the fix went live: the fix didn't work. */
export async function markFixRecurred(
  fixId: string,
  incidentId: string,
  since: Date,
  db: Prisma.TransactionClient,
) {
  const minutes = Math.max(1, Math.round((Date.now() - since.getTime()) / MIN));
  const { count } = await db.fix.updateMany({
    where: { id: fixId, outcome: null },
    data: { outcome: "recurred", outcomeAt: new Date() },
  });
  if (!count) return false;
  const fix = await db.fix.findUnique({ where: { id: fixId } });
  await logActivity(
    incidentId,
    "fix.recurred",
    fix?.deployedRelease
      ? `The error came back ${minutes} min after release ${fix.deployedRelease.slice(0, 12)} with PR #${fix.prNumber} went live. The fix didn't hold.`
      : `The error came back ${minutes} min after PR #${fix?.prNumber} was merged. The fix didn't hold.`,
    { db },
  );
  await enqueue("notify", { incidentId, kind: "recurred" }, { db });
  return true;
}

/** After a merge: check the releases already seen since then (the merge may have been on GitHub). */
export async function scheduleDeployChecks(
  fixId: string,
  projectId: string,
  since: Date,
  db: Prisma.TransactionClient,
) {
  const deploys = await db.deploy.findMany({
    where: { projectId, sha: { not: null }, at: { gte: since } },
    orderBy: { at: "asc" },
    take: 10,
  });
  for (const d of deploys) await enqueue("check_fix_deploy", { fixId, release: d.release }, { db });
}

/** A release was seen for the first time: does it carry a merged fix that's waiting? */
export async function checkNewRelease(projectId: string, release: string) {
  const fixes = await prisma.fix.findMany({
    where: {
      status: "merged",
      outcome: null,
      deployedAt: null,
      mergeSha: { not: null },
      incident: { projectId },
    },
    select: { id: true },
  });
  for (const f of fixes) await enqueue("check_fix_deploy", { fixId: f.id, release });
}

registerJobHandler("check_fix_deploy", {
  async run({ fixId, release }) {
    const fix = await prisma.fix.findUnique({
      where: { id: fixId },
      include: { incident: { include: { project: true } } },
    });
    if (!fix?.mergeSha || fix.status !== "merged" || fix.outcome || fix.deployedAt) return;
    const { project } = fix.incident;
    const deploy = await prisma.deploy.findUnique({
      where: { projectId_release: { projectId: project.id, release } },
    });
    // Only releases that are commits can be checked against the merge.
    if (!deploy?.sha) return;
    const gh = await githubForProject(project);
    const contains = await gh.containsCommit(
      project.repoOwner,
      project.repoName,
      fix.mergeSha,
      deploy.sha,
    );
    if (!contains) return;

    const deployedAt = deploy.at;
    const recurred = await prisma.$transaction(async (tx) => {
      const { count } = await tx.fix.updateMany({
        where: { id: fix.id, deployedAt: null, outcome: null },
        data: { deployedAt, deployedRelease: release },
      });
      if (!count) return null;
      await logActivity(
        fix.incidentId,
        "fix.deployed",
        `Release ${release.slice(0, 12)} contains PR #${fix.prNumber}; watching for ${env.FIX_VERIFY_MINUTES} min`,
        { db: tx },
      );
      // An ignored incident doesn't recur, as in ingest: a person chose not to hear about it.
      const { status } = await tx.incident.findUniqueOrThrow({
        where: { id: fix.incidentId },
        select: { status: true },
      });
      // Errors that arrived before this check ran.
      const events = await tx.event.findMany({
        where: { incidentId: fix.incidentId, occurredAt: { gte: deployedAt } },
        select: { occurredAt: true, release: true },
        orderBy: { occurredAt: "asc" },
        take: 50,
      });
      for (const e of events) {
        const seen = e.release
          ? (
              await tx.deploy.findUnique({
                where: { projectId_release: { projectId: project.id, release: e.release } },
                select: { at: true },
              })
            )?.at
          : null;
        if (status !== "ignored" && countsAsRecurrence({ deployedAt }, e, seen)) {
          await markFixRecurred(fix.id, fix.incidentId, deployedAt, tx);
          await reopenForRecurrence(tx, fix.incidentId, project.autoAnalyze);
          return true;
        }
      }
      // Ignored: the deploy is recorded, but Hotfix neither confirms nor reports recovery.
      if (status === "ignored") return false;
      const due = deployedAt.getTime() + env.FIX_VERIFY_MINUTES * MIN;
      await enqueue("verify_fix", { fixId }, { db: tx, delayMs: Math.max(0, due - Date.now()) });
      return false;
    });
    if (recurred) captureRecurrence(fix.incidentId, deployedAt);
    logger.info("fix deploy checked", { fixId, release, recurred });
  },
});

/** The fix didn't hold: the incident is open again and goes back through the pipeline. */
export async function reopenForRecurrence(
  tx: Prisma.TransactionClient,
  incidentId: string,
  autoAnalyze: boolean,
) {
  // An ignored incident stays ignored, as when ingest sees a recurrence: a person chose not to
  // hear about it.
  const { count } = await tx.incident.updateMany({
    where: { id: incidentId, status: { not: "ignored" } },
    data: { status: "open", resolvedAt: null, stage: autoAnalyze ? "queued" : "idle" },
  });
  if (count && autoAnalyze) await enqueue("analyze_incident", { incidentId }, { db: tx });
}

/**
 * Whether request metrics recorded under `metricRoute` are for the incident's `route`. They can
 * differ in form: an error thrown before the router ran is reported with its raw path
 * ("/products/p_olive/image") while later requests carry the declared one ("/products/:id/image").
 */
export function sameRoute(route: string, metricRoute: string): boolean {
  if (route === metricRoute) return true;
  const a = route.split("/").filter(Boolean);
  const b = metricRoute.split("/").filter(Boolean);
  if (a.length !== b.length) return false;
  let literal = false;
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i]!, b[i]!];
    if (x === y) literal ||= !x.startsWith(":");
    else if (!x.startsWith(":") && !y.startsWith(":")) return false;
  }
  return literal;
}

/** Requests since `since` that show the fixed path was used: the route's, or any for errors without one. */
export async function trafficSince(
  projectId: string,
  route: string | null,
  since: Date,
): Promise<{ requests: number; measured: boolean }> {
  const minute = new Date(Math.floor(since.getTime() / MIN) * MIN);
  const rows = await prisma.routeMetric.groupBy({
    by: ["route"],
    where: { projectId, minute: { gte: minute } },
    _sum: { requests: true, errors5xx: true },
  });
  // Requests the fixed path served without a server error. Errors on it after the release are
  // recurrences, judged elsewhere; counting them as traffic would let a client that reports only
  // failures look like one that counts requests.
  const requests = rows
    .filter((r) => !route || sameRoute(route, r.route))
    .reduce((n, r) => n + Math.max(0, (r._sum.requests ?? 0) - (r._sum.errors5xx ?? 0)), 0);
  if (requests > 0) return { requests, measured: true };
  // Projects that never send request data can only be judged on time, route or not: errors from
  // Sentry or the CLI carry a route, but that doesn't mean anyone counts its requests. A client
  // that reports only failures (each with status 500) isn't counting requests either, so it
  // takes at least one request that wasn't a server error.
  const ever = await prisma.routeMetric.count({
    where: { projectId, requests: { gt: prisma.routeMetric.fields.errors5xx } },
    take: 1,
  });
  return { requests, measured: ever > 0 };
}

export type RecoveryCheck =
  | { verdict: "confirm"; requests: number; measured: boolean }
  | { verdict: "wait" }
  | { verdict: "give_up" };

/** After the quiet window: confirm only when the path saw enough traffic, else wait (bounded). */
export function judgeRecovery(input: {
  deployedAt: Date;
  now: Date;
  traffic: { requests: number; measured: boolean };
}): RecoveryCheck {
  const { traffic } = input;
  if (!traffic.measured || traffic.requests >= env.FIX_VERIFY_MIN_REQUESTS)
    return { verdict: "confirm", ...traffic };
  const waited = input.now.getTime() - input.deployedAt.getTime();
  return waited >= env.FIX_VERIFY_MAX_WAIT_HOURS * 60 * MIN
    ? { verdict: "give_up" }
    : { verdict: "wait" };
}

registerJobHandler("verify_fix", {
  async run({ fixId }) {
    const pre = await prisma.fix.findUnique({
      where: { id: fixId },
      include: { incident: { select: { projectId: true, route: true, status: true } } },
    });
    if (!pre?.deployedAt || pre.outcome || pre.status !== "merged") return;
    // Ignored: no recovery is confirmed or reported, so there's nothing to wait for either.
    if (pre.incident.status === "ignored") return;
    if (Date.now() < pre.deployedAt.getTime() + env.FIX_VERIFY_MINUTES * MIN - 1000) return;
    const traffic = await trafficSince(pre.incident.projectId, pre.incident.route, pre.deployedAt);
    const check = judgeRecovery({ deployedAt: pre.deployedAt, now: new Date(), traffic });
    const path = pre.incident.route ?? "the app";
    if (check.verdict !== "confirm") {
      const waiting = await prisma.activity.count({
        where: {
          incidentId: pre.incidentId,
          type: "fix.awaiting_traffic",
          createdAt: { gte: pre.deployedAt },
        },
      });
      if (check.verdict === "give_up") {
        await logActivity(
          pre.incidentId,
          "fix.awaiting_traffic",
          `Only ${traffic.requests} request(s) to ${path} in ${env.FIX_VERIFY_MAX_WAIT_HOURS} h since release ${pre.deployedRelease?.slice(0, 12)} went live. Recovery stays unconfirmed until someone closes the incident.`,
        );
        return;
      }
      if (!waiting)
        await logActivity(
          pre.incidentId,
          "fix.awaiting_traffic",
          `No errors since release ${pre.deployedRelease?.slice(0, 12)}, but only ${traffic.requests} request(s) to ${path} so far. Waiting for ${env.FIX_VERIFY_MIN_REQUESTS} before confirming recovery.`,
        );
      await enqueue("verify_fix", { fixId }, { delayMs: env.FIX_VERIFY_MINUTES * MIN });
      return;
    }

    const fix = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Fix" WHERE id = ${fixId} FOR UPDATE`;
      const fix = await tx.fix.findUnique({ where: { id: fixId } });
      if (!fix?.deployedAt || fix.outcome || fix.status !== "merged") return null;
      const incident = await tx.incident.findUniqueOrThrow({ where: { id: fix.incidentId } });
      // Ignored after this check was scheduled: no "recovered" and no message, as for a
      // recurrence on an ignored incident.
      if (incident.status === "ignored") return null;
      const { count } = await tx.fix.updateMany({
        where: { id: fix.id, outcome: null },
        data: { outcome: "verified", outcomeAt: new Date() },
      });
      if (count !== 1) return null;
      await tx.incident.update({
        where: { id: fix.incidentId },
        data: {
          stage: "recovered",
          ...(incident.status === "open" ? { status: "resolved", resolvedAt: new Date() } : {}),
        },
      });
      return fix;
    });
    if (!fix) return;
    captureForIncident(fix.incidentId, "fix_outcome_recorded", {
      outcome: "verified",
      measured: check.measured,
    });
    await logActivity(
      fix.incidentId,
      "fix.verified",
      `Recovery confirmed: no new errors in the ${env.FIX_VERIFY_MINUTES} min after release ${fix.deployedRelease?.slice(0, 12)} went live${
        check.measured
          ? `, across ${check.requests} request(s) to ${path}`
          : " (no request data from this project, so judged on time only)"
      }`,
    );
    await enqueue("notify", { incidentId: fix.incidentId, kind: "verified", fixId: fix.id });
  },
});
