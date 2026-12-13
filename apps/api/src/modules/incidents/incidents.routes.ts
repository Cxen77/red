import { prisma } from "@hotfix/db";
import { updateIncidentSchema } from "@hotfix/shared";
import { Router } from "express";
import { z } from "zod";
import { badRequest } from "../../lib/errors";
import { param, parseBody, workspaceId } from "../../lib/http";
import { requireAuth } from "../../middleware/auth";
import { rateLimit } from "../../middleware/rate-limit";
import * as fixes from "../fixes/fixes.service";
import { routeSeries } from "../metrics/metrics.service";
import { buildAgentPrompt } from "./agent-prompt";
import { askAboutIncident, listIncidentMessages } from "./incident-chat";
import { loadIncidentForContext } from "./incident-context";
import * as incidents from "./incidents.service";

export const incidentsRouter = Router();
incidentsRouter.use(requireAuth);

async function actorName(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return user?.name ?? "someone";
}

incidentsRouter.get("/", async (req, res) => {
  res.json(await incidents.listIncidents(workspaceId(req), req.query as never));
});

incidentsRouter.get("/:id", async (req, res) => {
  res.json({ incident: await incidents.getIncidentDetail(workspaceId(req), param(req, "id")) });
});

incidentsRouter.get("/:id/events", async (req, res) => {
  const limit = Number(req.query.limit ?? 20) || 20;
  res.json({
    events: await incidents.listIncidentEvents(workspaceId(req), param(req, "id"), limit),
  });
});

/** Traffic on a spike/slow incident's route, for the chart. */
incidentsRouter.get("/:id/metrics", async (req, res) => {
  const incident = await prisma.incident.findFirst({
    where: { id: param(req, "id"), workspaceId: workspaceId(req) },
    select: { projectId: true, route: true },
  });
  if (!incident?.route) return void res.json({ route: null, points: [] });
  res.json({
    route: incident.route,
    points: await routeSeries(incident.projectId, incident.route),
  });
});

/** "Mute this route": no more spike/slowdown alerts for it; the incident is ignored. */
incidentsRouter.post("/:id/mute-route", async (req, res) => {
  const ws = workspaceId(req);
  const incident = await prisma.incident.findFirst({
    where: { id: param(req, "id"), workspaceId: ws },
    include: { project: { select: { id: true, mutedRoutes: true } } },
  });
  if (!incident?.route || incident.kind === "error")
    throw badRequest("Only spike and slowdown incidents can mute a route");
  if (!incident.project.mutedRoutes.includes(incident.route))
    await prisma.project.update({
      where: { id: incident.project.id },
      data: { mutedRoutes: { push: incident.route } },
    });
  const updated = await incidents.setIncidentStatus(
    ws,
    incident.id,
    "ignored",
    await actorName(req.auth!.userId),
  );
  res.json({ incident: updated });
});

incidentsRouter.patch("/:id", async (req, res) => {
  const { status } = parseBody(updateIncidentSchema, req);
  const incident = await incidents.setIncidentStatus(
    workspaceId(req),
    param(req, "id"),
    status,
    await actorName(req.auth!.userId),
  );
  res.json({ incident });
});

incidentsRouter.post("/:id/analyze", async (req, res) => {
  const incident = await incidents.requestReanalysis(
    workspaceId(req),
    param(req, "id"),
    await actorName(req.auth!.userId),
  );
  res.status(202).json({ incident });
});

incidentsRouter.delete("/:id", async (req, res) => {
  await incidents.deleteIncident(workspaceId(req), param(req, "id"));
  res.status(204).end();
});

// ── Fix actions ────────────────────────────────────────────────────────────
incidentsRouter.post("/:id/fix/open-pr", async (req, res) => {
  await fixes.requestOpenPullRequest(
    workspaceId(req),
    param(req, "id"),
    await actorName(req.auth!.userId),
  );
  res
    .status(202)
    .json({ incident: await incidents.getIncidentDetail(workspaceId(req), param(req, "id")) });
});

incidentsRouter.post("/:id/fix/merge", async (req, res) => {
  await fixes.mergeFixForIncident(
    workspaceId(req),
    param(req, "id"),
    await actorName(req.auth!.userId),
    req.body?.syncOnly === true,
  );
  res.json({ incident: await incidents.getIncidentDetail(workspaceId(req), param(req, "id")) });
});

incidentsRouter.post("/:id/fix/dismiss", async (req, res) => {
  await fixes.dismissFixForIncident(
    workspaceId(req),
    param(req, "id"),
    await actorName(req.auth!.userId),
  );
  res.json({ incident: await incidents.getIncidentDetail(workspaceId(req), param(req, "id")) });
});

// ── Ask about this incident ─────────────────────────────────────────────────
incidentsRouter.get("/:id/messages", async (req, res) => {
  res.json({ messages: await listIncidentMessages(workspaceId(req), param(req, "id")) });
});

incidentsRouter.post(
  "/:id/messages",
  rateLimit({ limit: 20, windowMs: 60_000, key: (req) => `chat:${req.auth?.userId}` }),
  async (req, res) => {
    const { content } = parseBody(z.object({ content: z.string().trim().min(1).max(2000) }), req);
    res.json({
      messages: await askAboutIncident(
        workspaceId(req),
        req.auth!.userId,
        param(req, "id"),
        content,
      ),
    });
  },
);

// ── Hand off to the user's own coding agent ────────────────────────────────
incidentsRouter.get("/:id/agent-prompt", async (req, res) => {
  const incident = await loadIncidentForContext(workspaceId(req), param(req, "id"));
  res.json({ prompt: buildAgentPrompt(incident) });
});
