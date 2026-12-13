import { prisma } from "@hotfix/db";
import { HttpError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { logActivity } from "../activity/activity.service";
import { workspaceHasAccess } from "../billing/billing.service";
import { githubForProject } from "../github/github.app";
import { removeFixActions } from "../notifications/notifications.service";
import { lockIncident, mergeFix, settleWaitingStage } from "./fixes.service";

/** How often the worker looks for PRs merged or closed on GitHub. */
export const PR_SYNC_EVERY_MS = 2 * 60_000;
/** Open PRs checked per pass, least recently checked first. */
const BATCH = 25;
/** Same expiry as claimFixAction: a claim older than this was abandoned. */
const CLAIM_TTL_MS = 120_000;

const unclaimed = () => ({
  OR: [{ actionClaim: null }, { actionClaimAt: { lt: new Date(Date.now() - CLAIM_TTL_MS) } }],
});

/**
 * Hotfix's GitHub App subscribes to no events (GitHub rejects webhook URLs that aren't public),
 * so a PR merged or closed on GitHub is found by polling. A merged PR is recorded exactly like a
 * merge from Hotfix (recovery checks start), and a closed one stops offering Merge.
 */
export async function syncOpenPullRequests(): Promise<void> {
  const fixes = await prisma.fix.findMany({
    where: { status: "pr_open", prNumber: { not: null }, ...unclaimed() },
    orderBy: { updatedAt: "asc" },
    take: BATCH,
    select: { id: true, incident: { select: { workspaceId: true } } },
  });
  for (const { id, incident } of fixes) {
    if (await workspaceHasAccess(incident.workspaceId))
      await syncPullRequest(id).catch((err) =>
        logger.warn("pull request sync failed", { fixId: id, err }),
      );
    // Checked, whatever happened: a PR that keeps failing (repo deleted, app removed) moves to
    // the back of the queue instead of taking a slot from every other PR on every pass.
    await prisma.fix.updateMany({
      where: { id, status: "pr_open" },
      data: { updatedAt: new Date() },
    });
  }
}

export async function syncPullRequest(fixId: string): Promise<void> {
  const fix = await prisma.fix.findUnique({
    where: { id: fixId },
    include: { incident: { include: { project: true } } },
  });
  if (fix?.status !== "pr_open" || !fix.prNumber) return;
  const { project } = fix.incident;
  const gh = await githubForProject(project);
  const pr = await gh.getPullRequest(project.repoOwner, project.repoName, fix.prNumber);
  if (pr.merged) {
    try {
      // Sync only: the PR is merged, so mergeFix records it without calling GitHub's merge.
      await mergeFix(fix.id, "GitHub", { syncOnly: true, via: "github" });
    } catch (err) {
      // Someone else is acting on this fix, or GitHub didn't answer: the next pass tries again.
      if (!(err instanceof HttpError)) throw err;
      logger.info("pull request sync deferred", { fixId: fix.id, reason: err.message });
    }
    return;
  }
  if (pr.state === "closed") {
    const { count } = await prisma.$transaction(async (tx) => {
      const res = await tx.fix.updateMany({
        where: { id: fix.id, status: "pr_open", ...unclaimed() },
        data: { status: "closed", actionClaim: null, actionClaimAt: null },
      });
      if (res.count) {
        await lockIncident(tx, fix.incidentId);
        // Only if the incident was waiting on PRs (CI failed or not), not when a newer fix
        // moved it on. Another PR may still be open: a re-analysis can open one meanwhile.
        await settleWaitingStage(tx, fix.incidentId, ["pr_open", "needs_human"]);
      }
      return res;
    });
    if (!count) return;
    await removeFixActions(fix.incidentId, [fix.id]);
    await logActivity(
      fix.incidentId,
      "pr.closed",
      `PR #${fix.prNumber} was closed on GitHub without merging`,
      { actor: "GitHub" },
    );
  }
}
