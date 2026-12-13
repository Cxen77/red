import { prisma } from "@hotfix/db";
import { createApp } from "./app";
import { env, isProd, trustProxy } from "./config/env";
import { shutdownAnalytics } from "./lib/analytics";
import { logger } from "./lib/logger";
import { VERSION } from "./lib/version";

const app = createApp();
const server = app.listen(env.API_PORT, () => {
  if (env.HOSTED) logger.info("hosted mode: shared-instance checks and limits are on");
  if (env.HOSTED && !env.POLAR_ACCESS_TOKEN)
    logger.warn("hosted mode without POLAR_* billing variables: no workspace has access yet");
  if (isProd && !trustProxy) {
    logger.warn(
      "Hotfix sign-in rate limits are shared per path. Set TRUST_PROXY=1 behind an HTTPS reverse proxy that overwrites X-Forwarded-For.",
    );
  }
  logger.info(`hotfix api ${VERSION} listening on http://localhost:${env.API_PORT}`);
});

let stopWorker: (() => Promise<void>) | undefined;
if (env.RUN_WORKER_IN_PROCESS) {
  const { startWorker } = await import("./modules/jobs/worker");
  stopWorker = startWorker();
}

async function shutdown(signal: string) {
  logger.info(`received ${signal}, shutting down`);
  server.close();
  await stopWorker?.();
  await shutdownAnalytics();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
