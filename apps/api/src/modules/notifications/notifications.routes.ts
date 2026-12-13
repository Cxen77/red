import { createChannelSchema, updateChannelSchema } from "@hotfix/shared";
import { Router } from "express";
import { z } from "zod";
import { param, parseBody, workspaceId } from "../../lib/http";
import { requireAuth } from "../../middleware/auth";
import * as notifications from "./notifications.service";

export const channelsRouter = Router();
channelsRouter.use(requireAuth);

channelsRouter.get("/", async (req, res) => {
  res.json({ channels: await notifications.listChannels(workspaceId(req)) });
});

channelsRouter.post("/telegram/detect", async (req, res) => {
  const { botToken } = parseBody(z.object({ botToken: z.string().trim().min(10) }), req);
  res.json(await notifications.detectTelegramChats(botToken));
});

channelsRouter.post("/", async (req, res) => {
  const channel = await notifications.createChannel(
    workspaceId(req),
    parseBody(createChannelSchema, req),
  );
  res.status(201).json({ channel });
});

channelsRouter.patch("/:id", async (req, res) => {
  const channel = await notifications.updateChannel(
    workspaceId(req),
    param(req, "id"),
    parseBody(updateChannelSchema, req),
  );
  res.json({ channel });
});

channelsRouter.delete("/:id", async (req, res) => {
  await notifications.deleteChannel(workspaceId(req), param(req, "id"));
  res.status(204).end();
});

channelsRouter.post("/:id/test", async (req, res) => {
  res.json(await notifications.testChannel(workspaceId(req), param(req, "id")));
});
