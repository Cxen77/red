import { type Prisma, prisma } from "@hotfix/db";

type Db = Prisma.TransactionClient | typeof prisma;

import { type ChannelType, HOSTED_LIMITS } from "@hotfix/shared";
import { isHosted } from "../../config/env";
import { HttpError } from "../../lib/errors";
import { logger } from "../../lib/logger";

export { HOSTED_LIMITS };

const limitReached = (message: string) => new HttpError(403, "limit_reached", message);

/** Call before anything that talks to GitHub, so a workspace at its limit costs nothing. */
export async function assertCanAddProject(workspaceId: string): Promise<void> {
  if (!isHosted()) return;
  const count = await prisma.project.count({ where: { workspaceId } });
  if (count >= HOSTED_LIMITS.projects)
    throw limitReached(
      `This workspace has ${HOSTED_LIMITS.projects} projects, the most the hosted plan allows. Delete one first, or self-host Hotfix for no limits.`,
    );
}

/** Call before checking the channel with Telegram or Slack. */
export async function assertCanAddChannel(workspaceId: string, type: ChannelType): Promise<void> {
  if (!isHosted()) return;
  const [all, telegram] = await Promise.all([
    prisma.notificationChannel.count({ where: { workspaceId } }),
    type === "telegram"
      ? prisma.notificationChannel.count({ where: { workspaceId, type: "telegram" } })
      : Promise.resolve(0),
  ]);
  if (all >= HOSTED_LIMITS.channels)
    throw limitReached(
      `This workspace has ${HOSTED_LIMITS.channels} channels, the most the hosted plan allows. Delete one first.`,
    );
  if (telegram >= HOSTED_LIMITS.telegramChannels)
    throw limitReached(
      `The hosted plan allows ${HOSTED_LIMITS.telegramChannels} Telegram ${HOSTED_LIMITS.telegramChannels === 1 ? "channel" : "channels"} per workspace. Delete one first.`,
    );
}

// One warning per project per hour is enough for the logs.
const warned = new Map<string, number>();
function warnOnce(key: string, message: string, meta: Record<string, unknown>) {
  const now = Date.now();
  if ((warned.get(key) ?? 0) > now - 60 * 60_000) return;
  if (warned.size > 10_000) warned.clear();
  warned.set(key, now);
  logger.warn(message, meta);
}

/**
 * Takes one of today's (UTC) slots for `kind` in the workspace, or returns false when there are
 * none left. The count lives in its own table, so deleting incidents or projects doesn't give
 * the slots back.
 */
async function claimDaily(
  db: Db,
  workspaceId: string,
  kind: string,
  limit: number,
): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "UsageCounter" ("workspaceId", kind, day, count)
    VALUES (${workspaceId}, ${kind}, ${day}::date, 1)
    ON CONFLICT ("workspaceId", kind, day)
    DO UPDATE SET count = "UsageCounter".count + 1 WHERE "UsageCounter".count < ${limit}
    RETURNING count`;
  if (rows.length > 0) return true;
  warnOnce(`${kind}:${workspaceId}`, `daily ${kind} limit reached; skipping new ones`, {
    workspaceId,
  });
  return false;
}

/**
 * Call inside the transaction that opens a new incident, so a rollback (two requests racing to
 * open the same one) gives the slot back. False on the hosted instance past the daily limit.
 */
export async function claimNewIncident(db: Db, workspaceId: string): Promise<boolean> {
  return !isHosted() || claimDaily(db, workspaceId, "incidents", HOSTED_LIMITS.incidentsPerDay);
}

/** Like claimNewIncident, inside the transaction that records a new release. */
export async function claimNewRelease(db: Db, projectId: string): Promise<boolean> {
  if (!isHosted()) return true;
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { workspaceId: true },
  });
  return !!project && claimDaily(db, project.workspaceId, "releases", HOSTED_LIMITS.releasesPerDay);
}

/** Counters older than a week aren't needed for anything. */
export async function pruneUsageCounters(): Promise<void> {
  await prisma.$executeRaw`DELETE FROM "UsageCounter" WHERE day < current_date - 7`;
}
