import { prisma } from "@hotfix/db";
import { isSlackHookUrl } from "@hotfix/shared";
import { Router } from "express";
import { decryptJson } from "../../lib/crypto";
import { HttpError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { postJson } from "../../lib/outbound";
import { clientIpKnown, rateLimit } from "../../middleware/rate-limit";
import { parseChatAction, runChatAction } from "./chat-actions";
import { canActInSlack, type SlackAppConfig, verifySlackSignature } from "./senders/slack";

interface SlackBlockActions {
  type: string;
  user: { id: string; username?: string; name?: string };
  channel?: { id: string };
  actions?: { action_id: string; value?: string }[];
  response_url?: string;
  message?: { blocks?: { type: string; elements?: unknown[] }[] };
}

/** Slack interactivity endpoint (button presses). Signed with the Slack app's signing secret. */
export const slackRouter = Router();
// Per IP behind a trusted proxy, so someone posting fakes can't use up Slack's budget. Slack's
// own requests come from a handful of shared addresses, hence the high limit.
slackRouter.use(
  rateLimit({
    limit: 300,
    windowMs: 60_000,
    key: (req) => (clientIpKnown() ? `slack:${req.ip}` : "slack"),
  }),
);

slackRouter.post("/interactions", async (req, res) => {
  const raw = req.rawBody ?? Buffer.from("");
  const timestamp = String(req.headers["x-slack-request-timestamp"] ?? "");
  const signature = String(req.headers["x-slack-signature"] ?? "");
  let payload: SlackBlockActions;
  try {
    payload = JSON.parse(String((req.body as { payload?: string })?.payload ?? ""));
  } catch {
    throw new HttpError(400, "bad_request", "Missing payload");
  }

  // Find the channel this press came from, and check the signature with *its* secret.
  const channels = await prisma.notificationChannel.findMany({
    where: { type: "slack", enabled: true },
  });
  let match: { workspaceId: string; config: SlackAppConfig } | null = null;
  for (const c of channels) {
    const config = decryptJson<Partial<SlackAppConfig>>(c.configEnc);
    if (!config.botToken || !config.signingSecret) continue;
    if (config.channelId !== payload.channel?.id) continue;
    if (verifySlackSignature(config.signingSecret, timestamp, raw, signature)) {
      match = { workspaceId: c.workspaceId, config: config as SlackAppConfig };
      break;
    }
  }
  if (!match) throw new HttpError(401, "invalid_signature", "Unknown Slack app or bad signature");

  // Slack wants an answer within 3 s; merging can take longer, so reply via response_url.
  res.status(200).end();

  // response_url comes from the signed payload, but only ever points at Slack.
  const responseUrl =
    payload.response_url && isSlackHookUrl(payload.response_url) ? payload.response_url : null;
  const respond = (body: object) =>
    responseUrl
      ? postJson(responseUrl, body, { label: "Slack" }).then(
          () => {},
          (err) => logger.debug("slack response_url failed", { err }),
        )
      : Promise.resolve();

  const action = parseChatAction(payload.actions?.[0]?.value ?? "");
  if (payload.type !== "block_actions" || !action) return;
  const userId = payload.user.id;
  if (!canActInSlack(match.config, userId)) {
    logger.warn("slack action from a user who is not allowed", { userId });
    await respond({
      response_type: "ephemeral",
      replace_original: false,
      text: `You're not allowed to approve fixes here. Ask the owner to add your Slack member ID (${userId}) in Hotfix → Notifications.`,
    });
    return;
  }

  const actor = `@${payload.user.username ?? payload.user.name ?? userId}`;
  let reply: string;
  try {
    reply = await runChatAction(match.workspaceId, action.op, action.id, actor, "slack");
  } catch (err) {
    await respond({
      response_type: "ephemeral",
      replace_original: false,
      text: `⚠️ ${(err as Error).message}`,
    });
    return;
  }
  // Swap the action buttons for who did what; keep the rest of the message.
  const blocks = (payload.message?.blocks ?? []).filter((b) => b.type !== "actions");
  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: `${reply} by <@${userId}>` }],
  });
  await respond({ replace_original: true, blocks });
});
