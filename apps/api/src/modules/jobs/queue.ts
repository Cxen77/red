import { type Job, type Prisma, prisma } from "@hotfix/db";
import type { JobType } from "@hotfix/shared";
import { isPermanent } from "../../lib/errors";
import { handleFinalFailure } from "./registry";

export interface JobPayloads {
  analyze_incident: { incidentId: string };
  open_pull_request: { fixId: string };
  merge_pull_request: { fixId: string; actor?: string };
  notify: { incidentId: string; kind: NotifyKind; fixId?: string; reason?: HandoffReason };
  verify_fix: { fixId: string };
  watch_ci: { fixId: string; headSha?: string };
  reproduce_fix: { fixId: string };
  check_fix_deploy: { fixId: string; release: string };
  /** A platform release (a Vercel deployment id): find the commit it was built from. */
  resolve_release: { projectId: string; release: string };
  /** Retry of one failed destination (the others already got the message). */
  notify_channel: {
    incidentId: string;
    kind: NotifyKind;
    fixId?: string;
    reason?: HandoffReason;
    channelId: string;
  };
}

/** Why Hotfix stopped and handed the incident to a person. */
export type HandoffReason =
  /** None of the evidence for the diagnosis matched the code. */
  | "unverified_evidence"
  /** The regression test didn't reproduce the production failure (or the patch didn't fix it). */
  | "not_reproduced"
  /** CI still failed after Hotfix's one corrected patch. */
  | "ci_failed"
  /** The cause is outside the code (config, dependency, infrastructure). */
  | "not_code"
  /** Hotfix found no patch that applies. */
  | "no_patch"
  /** The patch is verified but needs a human look (risky additions or weak evidence). */
  | "held";
export type NotifyKind =
  | "new"
  | "diagnosed"
  | "pr_opened"
  | "merged"
  | "failed"
  | "regressed"
  /** The merged fix held: no recurrence in the watch window. */
  | "verified"
  /** CI failed on the PR, and the one repair attempt didn't fix it. */
  | "ci_failed"
  /** The error came back after the fix was merged. */
  | "recurred"
  /** Resolved by hand (closes PagerDuty incidents; chat apps skip it). */
  | "resolved"
  /** Hotfix stopped: what broke, what it checked, why it stopped, what to check next. */
  | "handoff"
  | "test";

export async function enqueue<T extends JobType>(
  type: T,
  payload: JobPayloads[T],
  opts: { delayMs?: number; maxAttempts?: number; db?: Prisma.TransactionClient } = {},
): Promise<Job> {
  return (opts.db ?? prisma).job.create({
    data: {
      type,
      payload: payload as object,
      maxAttempts: opts.maxAttempts ?? 3,
      runAt: new Date(Date.now() + (opts.delayMs ?? 0)),
    },
  });
}

/** Atomically claim the next due job (FOR UPDATE SKIP LOCKED → safe across workers). */
export async function claimNextJob(workerId: string): Promise<Job | null> {
  const rows = await prisma.$queryRaw<Job[]>`
    UPDATE "Job"
       SET status = 'running'::"JobStatus",
           "lockedAt" = now(),
           "lockedBy" = ${workerId},
           attempts = attempts + 1,
           "updatedAt" = now()
     WHERE id = (
       SELECT id FROM "Job"
        WHERE status = 'queued'::"JobStatus" AND "runAt" <= now()
        ORDER BY "runAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
 RETURNING *`;
  return rows[0] ?? null;
}

function leaseOwner(job: Job) {
  return { id: job.id, status: "running" as const, lockedBy: job.lockedBy, attempts: job.attempts };
}

export async function renewJobLease(job: Job): Promise<boolean> {
  const { count } = await prisma.job.updateMany({
    where: leaseOwner(job),
    data: { lockedAt: new Date() },
  });
  return count === 1;
}

export async function completeJob(job: Job): Promise<boolean> {
  const { count } = await prisma.job.updateMany({
    where: leaseOwner(job),
    data: { status: "done", lockedAt: null, lockedBy: null },
  });
  return count === 1;
}

/** Retry with exponential backoff or mark failed, provided this attempt still owns the job. */
/** Out of attempts, or an error that retrying can't fix. */
export const isFinalFailure = (job: Job, error: unknown) =>
  job.attempts >= job.maxAttempts || isPermanent(error);

export async function failJob(job: Job, error: unknown): Promise<boolean> {
  const message = error instanceof Error ? error.message : String(error);
  const final = isFinalFailure(job, error);
  const { count } = await prisma.job.updateMany({
    where: leaseOwner(job),
    data: {
      status: final ? "failed" : "queued",
      lastError: message.slice(0, 2000),
      lockedAt: null,
      lockedBy: null,
      runAt: final ? undefined : new Date(Date.now() + 2 ** job.attempts * 10_000),
    },
  });
  return count === 1;
}

/**
 * A worker shutting down (a deploy, a restart) hands back the jobs it couldn't finish, so the
 * next worker starts them right away instead of after the stale-job timeout. The interrupted
 * attempt isn't counted against the job.
 */
export async function releaseJobs(workerId: string): Promise<number> {
  const { count } = await prisma.job.updateMany({
    where: { status: "running", lockedBy: { startsWith: `${workerId}#` }, attempts: { gt: 0 } },
    data: {
      status: "queued",
      lockedAt: null,
      lockedBy: null,
      attempts: { decrement: 1 },
      // A few seconds, so this process has exited before another worker starts the job again.
      runAt: new Date(Date.now() + 5_000),
    },
  });
  return count;
}

/** Recover jobs whose worker died mid-run. */
export async function recoverStaleJobs(staleAfterMs = 10 * 60_000) {
  const where = {
    status: "running" as const,
    lockedAt: { lt: new Date(Date.now() - staleAfterMs) },
  };
  const data = { lockedAt: null, lockedBy: null };
  const lastError = "worker stopped during the job";
  const [failed, queued] = await prisma.$transaction([
    prisma.job.updateManyAndReturn({
      where: { ...where, attempts: { gte: prisma.job.fields.maxAttempts } },
      data: { ...data, status: "failed", lastError },
    }),
    prisma.job.updateMany({
      where: { ...where, attempts: { lt: prisma.job.fields.maxAttempts } },
      data: { ...data, status: "queued" },
    }),
  ]);
  for (const job of failed) await handleFinalFailure(job, new Error(lastError));
  return failed.length + queued.count;
}

/** Drop finished jobs older than a week to keep the table small. */
export async function pruneJobs() {
  await prisma.job.deleteMany({
    where: {
      status: { in: ["done", "failed"] },
      updatedAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60_000) },
    },
  });
}
