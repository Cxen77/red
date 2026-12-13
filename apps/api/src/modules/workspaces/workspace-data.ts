import { type Prisma, prisma } from "@hotfix/db";

type Db = Prisma.TransactionClient | typeof prisma;

import { decryptJson } from "../../lib/crypto";
import { botHash } from "../notifications/telegram-chats";

/** Jobs that point at anything in the workspace, so the worker doesn't chase deleted rows. */
export async function deleteWorkspaceJobs(workspaceId: string, db: Db = prisma): Promise<void> {
  await db.$executeRaw`
    DELETE FROM "Job" WHERE status <> 'running' AND (
      payload->>'projectId' IN (SELECT id FROM "Project" WHERE "workspaceId" = ${workspaceId})
      OR payload->>'incidentId' IN (SELECT id FROM "Incident" WHERE "workspaceId" = ${workspaceId})
      OR payload->>'channelId' IN
        (SELECT id FROM "NotificationChannel" WHERE "workspaceId" = ${workspaceId})
      OR payload->>'fixId' IN (
        SELECT f.id FROM "Fix" f JOIN "Incident" i ON i.id = f."incidentId"
        WHERE i."workspaceId" = ${workspaceId}
      )
    )`;
}

/** Bot tokens of the workspace's Telegram channels. */
export async function telegramTokens(workspaceId: string, db: Db = prisma): Promise<string[]> {
  const channels = await db.notificationChannel.findMany({
    where: { workspaceId, type: "telegram" },
  });
  return channels
    .map((c) => decryptJson<{ botToken?: string }>(c.configEnc).botToken)
    .filter((t): t is string => !!t);
}

/** Drops the chats remembered for "Find my chat" of bots that no channel uses any more. */
export async function forgetUnusedTelegramBots(tokens: Iterable<string>): Promise<void> {
  const candidates = [...new Set(tokens)];
  if (!candidates.length) return;
  const remaining = await prisma.notificationChannel.findMany({ where: { type: "telegram" } });
  const inUse = new Set(
    remaining.map((c) => decryptJson<{ botToken?: string }>(c.configEnc).botToken),
  );
  const hashes = candidates.filter((t) => !inUse.has(t)).map(botHash);
  if (hashes.length) await prisma.telegramChat.deleteMany({ where: { botHash: { in: hashes } } });
}

/**
 * Deletes everything a workspace has collected or been given: projects (with incidents, events
 * and fixes), channels, queued jobs and saved keys. The workspace row and its members stay.
 * Returns the bot tokens of the deleted Telegram channels: pass them to forgetUnusedTelegramBots
 * once the transaction has committed.
 */
export async function clearWorkspaceData(
  workspaceId: string,
  db: Db = prisma,
): Promise<{ projects: number; telegramTokens: string[] }> {
  const tokens = await telegramTokens(workspaceId, db);
  await deleteWorkspaceJobs(workspaceId, db);
  const { count } = await db.project.deleteMany({ where: { workspaceId } });
  await db.notificationChannel.deleteMany({ where: { workspaceId } });
  await db.workspaceSettings.updateMany({
    where: { workspaceId },
    data: {
      llmProvider: null,
      llmModel: null,
      llmApiKeyEnc: null,
      llmApiKeyHint: null,
      llmBaseUrl: null,
      e2bApiKeyEnc: null,
      e2bApiKeyHint: null,
    },
  });
  return { projects: count, telegramTokens: tokens };
}
