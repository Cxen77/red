import { prisma } from "@hotfix/db";
import { billingEnabled, isHosted } from "../../config/env";
import { logger } from "../../lib/logger";
import { clearWorkspaceData, forgetUnusedTelegramBots } from "../workspaces/workspace-data";
import { hasLapsed, RETENTION_DAYS, workspaceHasAccess } from "./billing.service";

/**
 * Where the paywall applies besides the API: background work for a workspace without a
 * subscription is skipped, not queued for later.
 */

type Payload = { incidentId?: string; fixId?: string; projectId?: string; channelId?: string };

/** The workspace a job belongs to, or null when it can't be told (the job then runs). */
export async function jobWorkspaceId(payload: unknown): Promise<string | null> {
  const p = (payload ?? {}) as Payload;
  if (p.incidentId) {
    const i = await prisma.incident.findUnique({
      where: { id: p.incidentId },
      select: { workspaceId: true },
    });
    if (i) return i.workspaceId;
  }
  if (p.fixId) {
    const f = await prisma.fix.findUnique({
      where: { id: p.fixId },
      select: { incident: { select: { workspaceId: true } } },
    });
    if (f) return f.incident.workspaceId;
  }
  if (p.projectId) {
    const pr = await prisma.project.findUnique({
      where: { id: p.projectId },
      select: { workspaceId: true },
    });
    if (pr) return pr.workspaceId;
  }
  if (p.channelId) {
    const c = await prisma.notificationChannel.findUnique({
      where: { id: p.channelId },
      select: { workspaceId: true },
    });
    if (c) return c.workspaceId;
  }
  return null;
}

/** False when the job is for a workspace whose subscription has ended. */
export async function jobAllowed(payload: unknown): Promise<boolean> {
  if (!isHosted()) return true;
  const workspaceId = await jobWorkspaceId(payload);
  return !workspaceId || (await workspaceHasAccess(workspaceId));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Hourly. Marks paid workspaces whose period ran out without a webhook saying so (an "active"
 * subscription well past its period end), and deletes
 * the data of workspaces lapsed for more than RETENTION_DAYS: projects (with their incidents,
 * events and fixes), channels, queued jobs and saved keys. The workspace and its members stay,
 * so subscribing again starts fresh. Each workspace is locked and checked again before anything
 * changes, so one that resubscribes meanwhile is left alone, and cleared ones aren't revisited.
 */
export async function sweepLapsedWorkspaces(now = new Date()): Promise<void> {
  if (!billingEnabled()) return;
  const unmarked = await prisma.workspace.findMany({
    where: { subscribedAt: { not: null }, lapsedAt: null },
    select: { id: true, subscriptionStatus: true, currentPeriodEnd: true },
  });
  for (const w of unmarked)
    if (hasLapsed(w, now))
      // Only if nothing changed since it was read (a webhook may have renewed it).
      await prisma.workspace.updateMany({
        where: {
          id: w.id,
          lapsedAt: null,
          subscriptionStatus: w.subscriptionStatus,
          currentPeriodEnd: w.currentPeriodEnd,
        },
        data: {
          lapsedAt: w.currentPeriodEnd && w.currentPeriodEnd < now ? w.currentPeriodEnd : now,
        },
      });

  const cutoff = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  const expired = await prisma.workspace.findMany({
    where: { lapsedAt: { lt: cutoff }, dataClearedAt: null },
    select: { id: true },
  });
  for (const { id } of expired) {
    const cleared = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${id} FOR UPDATE`;
        const w = await tx.workspace.findUnique({ where: { id } });
        if (!w || w.dataClearedAt || !w.lapsedAt || w.lapsedAt >= cutoff || !hasLapsed(w, now))
          return null;
        const result = await clearWorkspaceData(id, tx);
        await tx.workspace.update({ where: { id }, data: { dataClearedAt: now } });
        return result;
      },
      { timeout: 120_000 },
    );
    if (!cleared) continue;
    await forgetUnusedTelegramBots(cleared.telegramTokens);
    logger.info("deleted the data of a lapsed workspace", {
      workspaceId: id,
      projects: cleared.projects,
    });
  }
}
