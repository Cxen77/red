import { type Deploy, Prisma, prisma } from "@hotfix/db";
import { logger } from "../../lib/logger";
import { checkNewRelease } from "../fixes/verify";
import { githubForProject } from "../github/github.app";
import { enqueue } from "../jobs/queue";
import { registerJobHandler } from "../jobs/registry";
import { setDeployLookup } from "../metrics/detector";
import { claimNewRelease } from "../quotas/quotas";

/**
 * Deploys, inferred from the `release` on incoming events and requests: the first time a new
 * release shows up, that's when it went live. A problem that starts within 30 minutes after a
 * deploy is linked to it, and the deploy's commits become the main suspects.
 */

export const DEPLOY_LINK_MS = 30 * 60_000;

const SHA = /^[0-9a-f]{7,40}$/i;

export function shaOf(release: string): string | null {
  return SHA.test(release) ? release.toLowerCase() : null;
}

/** Short label for titles: "abc1234" for a SHA, else the release itself (trimmed). */
export function deployLabel(d: Pick<Deploy, "release" | "sha">): string {
  return d.sha ? d.sha.slice(0, 7) : d.release.slice(0, 16);
}

export async function recordReleases(
  projectId: string,
  items: { release?: string | null; at?: Date; occurredAt?: Date }[],
): Promise<void> {
  const first = new Map<string, Date>();
  for (const i of items) {
    const release = i.release?.trim().slice(0, 120);
    const at = i.at ?? i.occurredAt;
    if (!release || !at) continue;
    const seen = first.get(release);
    if (!seen || at < seen) first.set(release, at);
  }
  for (const [release, at] of first) {
    try {
      const existing = await prisma.deploy.findUnique({
        where: { projectId_release: { projectId, release } },
      });
      if (existing) {
        if (at < existing.at)
          await prisma.deploy.update({ where: { id: existing.id }, data: { at } });
        continue;
      }
      // One transaction, so losing a race to record the same release returns the daily slot.
      const recorded = await prisma.$transaction(async (tx) => {
        if (!(await claimNewRelease(tx, projectId))) return false;
        const previous = await tx.deploy.findFirst({
          where: { projectId, at: { lte: at } },
          orderBy: { at: "desc" },
        });
        await tx.deploy.create({
          data: {
            projectId,
            release,
            sha: shaOf(release),
            previousRelease: previous?.release ?? null,
            previousSha: previous?.sha ?? null,
            at,
          },
        });
        return true;
      });
      if (!recorded) continue;
      // A merged fix may be waiting for the release that carries it.
      if (shaOf(release)) await checkNewRelease(projectId, release);
      else if (VERCEL_DEPLOYMENT.test(release))
        await enqueue("resolve_release", { projectId, release });
    } catch (err) {
      // Two batches raced to create the same release: fine.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      logger.warn("could not record deploy", { projectId, release, err });
    }
  }
}

const VERCEL_DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;

/**
 * Vercel releases are deployment ids, not commits. Find the commit through the status Vercel
 * posts on it, so the release can be checked for merged fixes and reproduced on.
 */
registerJobHandler("resolve_release", {
  async run({ projectId, release }) {
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) return;
    const deploy = await prisma.deploy.findUnique({
      where: { projectId_release: { projectId, release } },
    });
    if (!deploy || deploy.sha) return;
    const gh = await githubForProject(project);
    const sha = await gh.commitForVercelDeployment(
      project.repoOwner,
      project.repoName,
      project.defaultBranch,
      release,
    );
    if (!sha) {
      logger.info("no commit found for release", { projectId, release });
      return;
    }
    await prisma.deploy.update({ where: { id: deploy.id }, data: { sha } });
    await prisma.deploy.updateMany({
      where: { projectId, previousRelease: release, previousSha: null },
      data: { previousSha: sha },
    });
    await checkNewRelease(projectId, release);
  },
});

/** The deploy that went live in the 30 minutes before `at` (not the first release ever seen). */
export async function findRecentDeploy(projectId: string, at: Date): Promise<Deploy | null> {
  return prisma.deploy.findFirst({
    where: {
      projectId,
      previousRelease: { not: null },
      at: { lte: at, gte: new Date(at.getTime() - DEPLOY_LINK_MS) },
    },
    orderBy: { at: "desc" },
  });
}

setDeployLookup(async (projectId, at) => {
  const d = await findRecentDeploy(projectId, at);
  return d ? { label: deployLabel(d), release: d.release } : null;
});
