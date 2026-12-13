import { type Prisma, prisma } from "@hotfix/db";
import type { ActivityType } from "@hotfix/shared";

export async function logActivity(
  incidentId: string,
  type: ActivityType,
  message: string,
  opts: {
    actor?: string | null;
    metadata?: Prisma.InputJsonValue;
    db?: Prisma.TransactionClient;
  } = {},
) {
  await (opts.db ?? prisma).activity.create({
    data: { incidentId, type, message, actor: opts.actor ?? null, metadata: opts.metadata },
  });
}
