import { hostname } from "node:os";
import { env } from "../../config/env";
import { logger } from "../../lib/logger";
import {
  claimNextJob,
  completeJob,
  failJob,
  isFinalFailure,
  pruneJobs,
  recoverStaleJobs,
  releaseJobs,
  renewJobLease,
} from "./queue";
import { getJobHandler, handleFinalFailure } from "./registry";
// Side-effect imports: each module registers its job handlers.
import "../analysis/analysis.jobs";
import "../fixes/fixes.jobs";
import "../fixes/verify";
import "../notifications/notifications.jobs";
import "../deploys/deploys.service"; // links spikes to deploys
import { errorText, telemetryHeartbeat, telemetryStarted } from "../../lib/telemetry";
import { VERSION } from "../../lib/version";
import { jobAllowed, sweepLapsedWorkspaces } from "../billing/gate";
import { PR_SYNC_EVERY_MS, syncOpenPullRequests } from "../fixes/pr-sync";
import { releaseStuckStages } from "../incidents/stage-sweep";
import { recordDailyTotals } from "../metrics/daily-totals";
import { DETECT_EVERY_MS, runDetector } from "../metrics/detector";
import { startTelegramPoller } from "../notifications/telegram.poller";
import { pruneUsageCounters } from "../quotas/quotas";
import { dockerUnavailableReason } from "../sandbox/docker";

const IDLE_DELAY_MS = 1000;

export function startWorker(): () => Promise<void> {
  const workerId = `${hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 6)}`;
  let running = true;
  let lastClaimErrorAt = 0;
  const inFlight = new Set<Promise<void>>();

  async function loop(slot: number) {
    while (running) {
      let job: Awaited<ReturnType<typeof claimNextJob>> = null;
      try {
        job = await claimNextJob(`${workerId}#${slot}`);
      } catch (err) {
        // DB unreachable: log once every 30s instead of every tick.
        if (Date.now() - lastClaimErrorAt > 30_000) {
          lastClaimErrorAt = Date.now();
          logger.error("failed to claim job (is the database reachable?)", {
            message: (err as Error).message.split("\n").filter(Boolean).pop(),
          });
        }
        await Bun.sleep(IDLE_DELAY_MS * 3);
      }
      if (!job) {
        await Bun.sleep(IDLE_DELAY_MS);
        continue;
      }
      // Shutting down: leave a job claimed just now untouched for releaseJobs to hand back.
      if (!running) break;
      const handler = getJobHandler(job.type);
      const started = Date.now();
      const claimed = job;
      let lost = false;
      const lostLease = () => {
        if (!lost) logger.warn("lost lease", { id: claimed.id, attempt: claimed.attempts });
        lost = true;
      };
      const heartbeat = setInterval(() => {
        if (!lost)
          renewJobLease(claimed)
            .then((owned) => {
              if (!owned) lostLease();
            })
            .catch((err) => logger.warn("job lease renewal failed", { id: claimed.id, err }));
      }, 60_000);
      try {
        if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
        // A workspace whose subscription ended: done without running, not retried later.
        if (await jobAllowed(job.payload)) await handler.run(job.payload as never);
        else logger.info("job skipped: no subscription", { type: job.type, id: job.id });
        if (!(await completeJob(job))) {
          lostLease();
          continue;
        }
        logger.info("job done", { type: job.type, id: job.id, ms: Date.now() - started });
      } catch (err) {
        if (!(await failJob(job, err))) {
          lostLease();
          continue;
        }
        const final = isFinalFailure(job, err);
        logger.warn("job failed", {
          type: job.type,
          id: job.id,
          attempt: job.attempts,
          final,
          err,
        });
        if (final) await handleFinalFailure(job, err);
      } finally {
        clearInterval(heartbeat);
      }
    }
  }

  for (let i = 0; i < env.WORKER_CONCURRENCY; i++) {
    const p = loop(i).finally(() => inFlight.delete(p));
    inFlight.add(p);
  }

  const maintenance = setInterval(() => {
    recoverStaleJobs()
      .then((n) => n && logger.warn(`recovered ${n} stale job(s)`))
      .catch(() => {});
    pruneJobs().catch(() => {});
    pruneUsageCounters().catch(() => {});
    releaseStuckStages().catch((err) => logger.warn("stage sweep failed", { err }));
  }, 60_000);

  // Error-rate spikes and slowdowns (projects are claimed atomically, so this is safe to run
  // on every worker).
  const detector = setInterval(() => {
    runDetector().catch((err) => logger.warn("detector tick failed", { err }));
  }, DETECT_EVERY_MS);

  // PRs merged or closed on GitHub (the GitHub App gets no webhooks).
  let syncing = false;
  const prSync = setInterval(() => {
    if (syncing) return;
    syncing = true;
    syncOpenPullRequests()
      .catch((err) => logger.warn("pull request sync failed", { err }))
      .finally(() => {
        syncing = false;
      });
  }, PR_SYNC_EVERY_MS);

  // Hosted billing: notice ended subscriptions and delete data past the retention period.
  const billingSweep = setInterval(() => {
    sweepLapsedWorkspaces().catch((err) => logger.warn("billing sweep failed", { err }));
  }, 60 * 60_000);

  // Self-hosted anonymous usage stats (lib/telemetry.ts): a no-op on hosted and when turned off.
  const heartbeat = () =>
    telemetryHeartbeat().catch((err) =>
      logger.debug("telemetry heartbeat not sent", { err: errorText(err) }),
    );
  // Hosted platform totals (metrics/daily-totals.ts): a no-op when self-hosted.
  const totals = () =>
    recordDailyTotals().catch((err) => logger.warn("daily totals failed", { err }));
  const hourly = () => {
    heartbeat();
    totals();
  };
  const firstHeartbeat = setTimeout(hourly, 60_000);
  const telemetry = setInterval(hourly, 60 * 60_000);

  const stopPoller = startTelegramPoller();
  if (env.SANDBOX_RUNNER === "docker")
    dockerUnavailableReason().then((reason) => {
      if (reason)
        logger.error(
          "SANDBOX_RUNNER=docker, but this worker can't reach Docker, so reproductions will fail. With Docker Compose, add docker-compose.sandbox.yml.",
          { reason },
        );
    });
  logger.info(`worker ${VERSION} started (${env.WORKER_CONCURRENCY} slots)`, { workerId });
  telemetryStarted();

  return async () => {
    running = false;
    clearInterval(maintenance);
    clearInterval(detector);
    clearInterval(prSync);
    clearInterval(billingSweep);
    clearTimeout(firstHeartbeat);
    clearInterval(telemetry);
    stopPoller();
    // Docker gives 10 seconds before SIGKILL (Render 30), so stop waiting a little sooner.
    await Promise.race([Promise.all(inFlight), Bun.sleep(8_000)]);
    const released = await releaseJobs(workerId).catch((err) => {
      logger.warn("couldn't hand back unfinished jobs; they recover after 10 minutes", { err });
      return 0;
    });
    if (released) logger.info(`handed back ${released} unfinished job(s)`);
  };
}
