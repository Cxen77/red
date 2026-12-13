import { prisma } from "@hotfix/db";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { lockIncident, settleWaitingStage } from "../fixes/fixes.service";

/** Busy stages last this long with no job behind them before they are released. */
export const STALE_STAGE_MS = 15 * 60_000;

/**
 * "queued", "analyzing", "reproducing" and "fixing" each mean a job is working on the incident.
 * A worker that died at the wrong moment, or a race between a person and a job, can leave one
 * with no job behind it; the incident would then show a spinner forever and refuse new work.
 * This finds those (no queued or running job for the incident or its patches, untouched for
 * STALE_STAGE_MS) and moves each to the stage its state allows. Runs from the worker.
 */
export async function releaseStuckStages(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - STALE_STAGE_MS);
  const stuck = await prisma.$queryRaw<{ id: string; stage: string }[]>`
    SELECT i.id, i.stage::text AS stage FROM "Incident" i
    WHERE i.stage IN ('queued', 'analyzing', 'reproducing', 'fixing')
      AND i."updatedAt" < ${before}
      AND NOT EXISTS (
        SELECT 1 FROM "Job" j
        WHERE j.status IN ('queued', 'running')
          AND (j.payload->>'incidentId' = i.id
            OR j.payload->>'fixId' IN (SELECT f.id FROM "Fix" f WHERE f."incidentId" = i.id))
      )
    LIMIT 50`;
  let released = 0;
  for (const { id, stage } of stuck) {
    const moved = await prisma.$transaction(async (tx) => {
      await lockIncident(tx, id);
      const ready = await tx.fix.count({ where: { incidentId: id, status: "ready" } });
      // An analysis that never finished: "failed", so Re-analyze is offered.
      if (stage === "queued" || stage === "analyzing") {
        const { count } = await tx.incident.updateMany({
          where: { id, stage },
          data: { stage: "failed" },
        });
        return count === 1;
      }
      // A patch that was being reproduced or opened: back to it if it's still there, else to
      // whatever PRs remain.
      if (ready) {
        const { count } = await tx.incident.updateMany({
          where: { id, stage: stage as "reproducing" | "fixing" },
          data: { stage: "fix_ready" },
        });
        return count === 1;
      }
      const before = await tx.incident.findUnique({ where: { id }, select: { stage: true } });
      if (before?.stage !== stage) return false;
      await tx.incident.update({ where: { id }, data: { stage: "diagnosed" } });
      await settleWaitingStage(tx, id, ["diagnosed"]);
      return true;
    });
    if (!moved) continue;
    released++;
    await logActivity(
      id,
      "analysis.failed",
      `Hotfix stopped while ${stage} and nothing was left running, so the incident was released. Re-analyze or open the patch again to continue.`,
    );
  }
  if (released) logger.warn(`released ${released} incident(s) stuck in a busy stage`);
  return released;
}
