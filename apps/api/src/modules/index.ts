import type { Router } from "express";
import { actionsRouter } from "./actions/actions.routes";
import { billingRouter } from "./billing/billing.routes";
import { githubRouter } from "./github/github.routes";
import { incidentsRouter } from "./incidents/incidents.routes";
import { ingestRouter } from "./ingest/ingest.routes";
import { channelsRouter } from "./notifications/notifications.routes";
import { slackRouter } from "./notifications/slack.routes";
import { projectsRouter } from "./projects/projects.routes";
import { settingsRouter } from "./settings/settings.routes";
import { statsRouter } from "./stats/stats.routes";

/**
 * Every feature lives in its own module folder (routes + service + mappers + jobs).
 * Modules register their routers here so `app.ts` stays tiny.
 */
export function registerModules(v1: Router) {
  v1.use("/ingest/:key", ingestRouter);
  v1.use("/actions", actionsRouter);
  v1.use("/github", githubRouter);
  v1.use("/slack", slackRouter);
  v1.use("/projects", projectsRouter);
  v1.use("/incidents", incidentsRouter);
  v1.use("/channels", channelsRouter);
  v1.use("/settings", settingsRouter);
  v1.use("/stats", statsRouter);
  v1.use("/billing", billingRouter);
}
