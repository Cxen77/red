import { ANALYTICS_RANGES, type AnalyticsRange } from "@hotfix/shared";
import { Router } from "express";
import { workspaceId } from "../../lib/http";
import { requireAuth } from "../../middleware/auth";
import { getAnalytics } from "./analytics.service";
import { getOverview } from "./stats.service";

export const statsRouter = Router();
statsRouter.use(requireAuth);

statsRouter.get("/overview", async (req, res) => {
  const days = Math.min(90, Math.max(1, Number(req.query.days ?? 14) || 14));
  res.json({ stats: await getOverview(workspaceId(req), days) });
});

statsRouter.get("/analytics", async (req, res) => {
  const raw = String(req.query.range ?? "7d");
  const range: AnalyticsRange = (ANALYTICS_RANGES as readonly string[]).includes(raw)
    ? (raw as AnalyticsRange)
    : "7d";
  res.json({ analytics: await getAnalytics(workspaceId(req), range) });
});
