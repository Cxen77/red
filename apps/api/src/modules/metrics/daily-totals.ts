import { prisma } from "@hotfix/db";
import { HOSTED_PRICES } from "@hotfix/shared";
import { isHosted } from "../../config/env";
import { hasAccess } from "../billing/billing.service";

/**
 * Platform totals for the hosted instance, kept in Postgres as plain counts with no ids: one row
 * per UTC day (DailyTotal) and, each Monday, how each week's sign-ups and first payments are
 * doing (WeeklyCohort). They outlive workspace deletion, the 30-day purge and analytics
 * retention, so growth can be read back for as long as the service runs. Self-hosted installs
 * keep none of this.
 */
const DAY = 24 * 60 * 60_000;
const REAL = { NOT: { fingerprint: { startsWith: "sample:" } } };

/** Midnight UTC at the start of `at`'s day. */
export function utcDay(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/** Midnight UTC on the Monday of `at`'s week. */
export function utcWeek(at: Date): Date {
  const day = utcDay(at);
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY);
}

/** Workspaces with a real incident or a merged fix in [from, to). */
async function activeWorkspaceIds(from: Date, to: Date): Promise<Set<string>> {
  // groupBy, not findMany with distinct: only groupBy de-duplicates in Postgres.
  const rows = await prisma.incident.groupBy({
    by: ["workspaceId"],
    where: {
      ...REAL,
      OR: [
        { createdAt: { gte: from, lt: to } },
        { fixes: { some: { mergedAt: { gte: from, lt: to } } } },
      ],
    },
  });
  return new Set(rows.map((r) => r.workspaceId));
}

/** Hosted only: hasAccess treats every workspace as paid when self-hosted. */
async function paidWorkspaceIds(now: Date): Promise<Set<string>> {
  const rows = await prisma.workspace.findMany({
    where: { subscriptionStatus: "active" },
    select: { id: true, subscriptionStatus: true, currentPeriodEnd: true },
  });
  return new Set(rows.filter((w) => hasAccess(w, now)).map((w) => w.id));
}

/** The totals for the UTC day starting at `day`. Running totals are as of `now`. */
export async function dailyTotals(day: Date, now = new Date()) {
  const end = new Date(day.getTime() + DAY);
  const within = { gte: day, lt: end };
  // One query at a time: the pool is shared with live traffic, and this runs once a day.
  const users = await prisma.user.count();
  const workspaces = await prisma.workspace.count();
  const paid = await paidWorkspaceIds(now);
  const active = await activeWorkspaceIds(new Date(end.getTime() - 7 * DAY), end);
  const signups = await prisma.user.count({ where: { createdAt: within } });
  const newWorkspaces = await prisma.workspace.count({ where: { createdAt: within } });
  const firstPayments = await prisma.workspace.count({ where: { subscribedAt: within } });
  const incidents = await prisma.incident.count({ where: { createdAt: within, ...REAL } });
  const fixesOpened = await prisma.activity.count({
    where: { type: "pr.opened", createdAt: within, incident: REAL },
  });
  const fixesMerged = await prisma.fix.count({ where: { mergedAt: within, incident: REAL } });
  const fixesVerified = await prisma.fix.count({
    where: { outcome: "verified", outcomeAt: within, incident: REAL },
  });
  const fixesRecurred = await prisma.fix.count({
    where: { outcome: "recurred", outcomeAt: within, incident: REAL },
  });
  return {
    day,
    users,
    workspaces,
    paidWorkspaces: paid.size,
    // One plan, billed monthly, before tax.
    mrrCents: paid.size * HOSTED_PRICES.monthly * 100,
    activeWorkspaces: active.size,
    signups,
    newWorkspaces,
    firstPayments,
    incidents,
    fixesOpened,
    fixesMerged,
    fixesVerified,
    fixesRecurred,
  };
}

/** Each cohort week's workspaces, by when they started or first paid, as of `now`. */
export async function weeklyCohorts(now = new Date()) {
  const weekOf = utcWeek(now);
  // Every workspace row, as plain dates: small for years at this scale, and once a week.
  const all = await prisma.workspace.findMany({
    select: { id: true, createdAt: true, subscribedAt: true },
  });
  const paid = await paidWorkspaceIds(now);
  const active = await activeWorkspaceIds(new Date(weekOf.getTime() - 7 * DAY), weekOf);
  const rows = new Map<
    string,
    {
      kind: string;
      cohortWeek: Date;
      weekOf: Date;
      workspaces: number;
      paid: number;
      active: number;
    }
  >();
  const add = (kind: string, at: Date, id: string) => {
    const cohortWeek = utcWeek(at);
    if (cohortWeek >= weekOf) return; // this week's cohort is counted from next Monday
    const key = `${kind}:${cohortWeek.toISOString()}`;
    const row = rows.get(key) ?? { kind, cohortWeek, weekOf, workspaces: 0, paid: 0, active: 0 };
    row.workspaces++;
    if (paid.has(id)) row.paid++;
    if (active.has(id)) row.active++;
    rows.set(key, row);
  };
  for (const w of all) {
    add("signup", w.createdAt, w.id);
    if (w.subscribedAt) add("paid", w.subscribedAt, w.id);
  }
  return [...rows.values()];
}

/**
 * Called hourly by the worker. Writes yesterday's totals and this week's cohorts once; the
 * primary keys keep a second worker or a rerun from writing them twice.
 */
export async function recordDailyTotals(now = new Date()): Promise<void> {
  if (!isHosted()) return;
  const yesterday = new Date(utcDay(now).getTime() - DAY);
  if (!(await prisma.dailyTotal.findUnique({ where: { day: yesterday }, select: { day: true } })))
    await prisma.dailyTotal.createMany({
      data: [await dailyTotals(yesterday, now)],
      skipDuplicates: true,
    });
  const weekOf = utcWeek(now);
  if (!(await prisma.weeklyCohort.findFirst({ where: { weekOf }, select: { kind: true } }))) {
    const rows = await weeklyCohorts(now);
    if (rows.length) await prisma.weeklyCohort.createMany({ data: rows, skipDuplicates: true });
  }
}
