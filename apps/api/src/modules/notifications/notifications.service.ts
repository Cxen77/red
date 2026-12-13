import { type Incident, type NotificationChannel, type Prisma, prisma } from "@hotfix/db";
import {
  type ChannelDTO,
  type CreateChannelInput,
  formatShortId,
  maskSecret,
  type UpdateChannelInput,
} from "@hotfix/shared";
import { appUrl, isHosted } from "../../config/env";
import { captureForWorkspace } from "../../lib/analytics";
import { decryptJson, encryptJson, randomToken } from "../../lib/crypto";
import { badRequest, isPermanent, notFound, permanent } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { checkPublicUrl } from "../../lib/public-url";
import { logActivity } from "../activity/activity.service";
import { enqueue, type HandoffReason, type NotifyKind } from "../jobs/queue";
import { assertCanAddChannel } from "../quotas/quotas";
import { buildMessage, type NotificationMessage, notificationLinks } from "./message";
import { sendDiscord } from "./senders/discord";
import {
  type PagerDutyConfig,
  pagerDutyAction,
  renderPagerDuty,
  sendPagerDuty,
} from "./senders/pagerduty";
import {
  renderSlack,
  type SlackAppConfig,
  sendSlack,
  sendSlackApp,
  slackApi,
  slackLinksOnly,
  updateSlackApp,
} from "./senders/slack";
import {
  editTelegram,
  sendTelegram,
  type TelegramConfig,
  telegramApi,
  telegramKeyboard,
} from "./senders/telegram";
import { sendWebhook } from "./senders/webhook";
import { knownTelegramChats, rememberTelegramChat, type TelegramChatInfo } from "./telegram-chats";

type AnyConfig = Record<string, string | undefined> & { allowedUserIds?: string[] };

const SECRET_KEYS = new Set([
  "botToken",
  "webhookUrl",
  "secret",
  "url",
  "signingSecret",
  "routingKey",
]);

export function toChannelDTO(c: NotificationChannel): ChannelDTO {
  const config = decryptJson<AnyConfig>(c.configEnc);
  const masked: Record<string, string> = {};
  for (const [k, v] of Object.entries(config)) {
    if (!v) continue;
    if (Array.isArray(v)) {
      // An empty list is left out, not shown as a blank "allowedUserIds: ".
      if (v.length) masked[k] = v.join(", ");
      continue;
    }
    masked[k] = SECRET_KEYS.has(k)
      ? k === "url" || k === "webhookUrl"
        ? maskUrl(v)
        : (maskSecret(v) ?? "")
      : v;
  }
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    enabled: c.enabled,
    config: masked,
    lastDeliveredAt: c.lastDeliveredAt?.toISOString() ?? null,
    lastError: c.lastError,
    createdAt: c.createdAt.toISOString(),
  };
}

function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/••••${u.pathname.slice(-4)}`;
  } catch {
    return maskSecret(url) ?? "";
  }
}

export async function listChannels(workspaceId: string): Promise<ChannelDTO[]> {
  const channels = await prisma.notificationChannel.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "asc" },
  });
  return channels.map(toChannelDTO);
}

async function getChannel(workspaceId: string, id: string) {
  const channel = await prisma.notificationChannel.findFirst({ where: { id, workspaceId } });
  if (!channel) throw notFound("Channel");
  return channel;
}

export async function createChannel(
  workspaceId: string,
  input: CreateChannelInput,
): Promise<ChannelDTO> {
  await assertCanAddChannel(workspaceId, input.type);
  if (input.type === "telegram") {
    // Validate the bot token + chat before saving so users get immediate feedback.
    try {
      await telegramApi(input.config.botToken, "getChat", { chat_id: input.config.chatId });
    } catch (err) {
      throw badRequest(
        `Telegram check failed: ${(err as Error).message}. Make sure you sent /start to your bot (or added it to the group) and the chat ID is right.`,
      );
    }
  }
  if (input.type === "webhook" && isHosted()) await checkPublicUrl(input.config.url);
  if (input.type === "slack" && "botToken" in input.config) {
    try {
      await slackApi(input.config.botToken, "conversations.info", {
        channel: input.config.channelId,
      });
    } catch (err) {
      throw badRequest(
        `Slack check failed: ${(err as Error).message}. Invite the app to the channel (/invite @Hotfix) and check the channel ID.`,
      );
    }
  }
  const channel = await prisma.notificationChannel.create({
    data: {
      workspaceId,
      type: input.type,
      name: input.name,
      configEnc: encryptJson(input.config),
      callbackSecret: randomToken(18),
    },
  });
  captureForWorkspace(workspaceId, "channel_created", { channel_type: input.type });
  return toChannelDTO(channel);
}

export async function updateChannel(
  workspaceId: string,
  id: string,
  input: UpdateChannelInput,
): Promise<ChannelDTO> {
  await getChannel(workspaceId, id);
  const channel = await prisma.notificationChannel.update({ where: { id }, data: input });
  return toChannelDTO(channel);
}

export async function deleteChannel(workspaceId: string, id: string) {
  await getChannel(workspaceId, id);
  await prisma.notificationChannel.delete({ where: { id } });
}

/** Deliver one message to one channel. Returns an external message id when the channel supports edits. */
async function deliver(
  channel: NotificationChannel,
  msg: NotificationMessage,
  extra: Record<string, unknown>,
  incident: Incident | null = null,
) {
  const config = decryptJson<AnyConfig>(channel.configEnc);
  switch (channel.type) {
    case "telegram":
      return sendTelegram(config as unknown as TelegramConfig, msg);
    case "slack":
      if (config.botToken) return sendSlackApp(config as unknown as SlackAppConfig, msg);
      await sendSlack(config.webhookUrl!, msg);
      return null;
    case "pagerduty": {
      const body = renderPagerDuty(config as unknown as PagerDutyConfig, msg.kind, msg, incident);
      if (body) await sendPagerDuty(body);
      if (msg.kind === "test" && body)
        // Don't leave a test page open.
        await sendPagerDuty({
          ...body,
          event_action: "resolve",
          payload: undefined,
          links: undefined,
        });
      return null;
    }
    case "discord":
      await sendDiscord(config.webhookUrl!, msg);
      return null;
    case "webhook":
      await sendWebhook({ url: config.url!, secret: config.secret }, msg, extra);
      return null;
  }
}

export async function testChannel(workspaceId: string, id: string) {
  const channel = await getChannel(workspaceId, id);
  const msg = buildMessage({
    kind: "test",
    incident: null as never,
    project: null as never,
    analysis: null,
    fix: null,
  });
  try {
    await deliver(channel, msg, { test: true });
    await prisma.notificationChannel.update({
      where: { id },
      data: { lastDeliveredAt: new Date(), lastError: null },
    });
    return { ok: true };
  } catch (err) {
    const message = (err as Error).message;
    await prisma.notificationChannel.update({ where: { id }, data: { lastError: message } });
    throw badRequest(`Delivery failed: ${message}`);
  }
}

export async function removeFixActions(incidentId: string, fixIds: string[], messageId?: string) {
  if (!fixIds.length) return;
  try {
    const messages = await prisma.notification.findMany({
      where: { id: messageId, incidentId, fixId: { in: fixIds }, externalId: { not: null } },
      include: { channel: true },
    });
    for (const message of messages) {
      const [channel, id] = message.externalId!.split(":");
      if (!channel || !id) continue;
      try {
        const saved = message.inactiveMarkup as Record<string, unknown> | null;
        if (message.channel.type === "telegram") {
          const config = decryptJson<TelegramConfig>(message.channel.configEnc);
          let markup = saved;
          if (!markup) {
            const fix = await prisma.fix.findUnique({ where: { id: message.fixId! } });
            const links = notificationLinks(`${appUrl}/incidents/${incidentId}`, fix);
            markup = telegramKeyboard(links) ?? { inline_keyboard: [] };
          }
          await telegramApi(config.botToken, "editMessageReplyMarkup", {
            chat_id: channel,
            message_id: Number(id),
            reply_markup: markup,
          });
        } else if (message.channel.type === "slack") {
          const { botToken } = decryptJson<SlackAppConfig>(message.channel.configEnc);
          if (botToken)
            await slackApi(botToken, "chat.update", {
              ...(saved ?? (await slackLinksOnly(botToken, channel, id))),
              channel,
              ts: id,
            });
        }
      } catch (err) {
        logger.warn("could not remove notification actions", { notificationId: message.id, err });
      }
    }
  } catch (err) {
    logger.warn("could not load fix messages", { incidentId, err });
  }
}

/**
 * A failed destination is retried on its own: first after 30s, then with the job queue's
 * exponential backoff (20s, 40s, 80s, 160s), five attempts in all.
 */
export const NOTIFY_RETRY_DELAY_MS = 30_000;
export const NOTIFY_MAX_ATTEMPTS = 5;

export class DeliveryError extends Error {}

/**
 * Fan a pipeline event out to every enabled channel in the workspace. A destination that fails
 * is retried on its own (notify_channel job, with backoff); the others aren't sent it again.
 * With `only`, deliver to that one channel and throw when it fails (the retry job).
 */
export async function notifyIncident(
  incidentId: string,
  kind: NotifyKind,
  fixId?: string,
  opts: { reason?: HandoffReason; only?: string } = {},
): Promise<void> {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    include: {
      project: true,
      analyses: { orderBy: { createdAt: "desc" }, take: 1 },
      fixes: {
        where: fixId ? { id: fixId } : kind === "merged" ? { status: "merged" } : {},
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  // A sample still sends its first message (new, or diagnosed when analysis runs right away) so
  // people can see their channel works; later pipeline messages are skipped.
  if (
    !incident ||
    (incident.fingerprint.startsWith("sample:") && kind !== "new" && kind !== "diagnosed")
  )
    return;
  const channels = await prisma.notificationChannel.findMany({
    where: { workspaceId: incident.workspaceId, enabled: true, id: opts.only },
  });
  if (kind === "merged" && incident.fixes[0] && !opts.only) {
    const siblings = await prisma.fix.findMany({
      where: {
        incidentId,
        id: { not: incident.fixes[0].id },
        createdAt: { lte: incident.fixes[0].mergedAt ?? undefined },
      },
      select: { id: true },
    });
    await removeFixActions(
      incidentId,
      siblings.map((fix) => fix.id),
    );
  }
  if (channels.length === 0) return;

  const msg = buildMessage({
    kind,
    incident,
    project: incident.project,
    analysis: incident.analyses[0] ?? null,
    fix: incident.fixes[0] ?? null,
    reason: opts.reason,
  });
  const extra = {
    incident: {
      id: incident.id,
      shortId: formatShortId(incident.seq),
      status: incident.status,
      stage: incident.stage,
      severity: incident.severity,
      occurrences: incident.occurrences,
      project: incident.project.name,
    },
  };

  // After a merge, strip the buttons from earlier chat messages so nobody double-taps.
  if (kind === "merged" && incident.fixes[0] && !opts.only) {
    const notifications = await prisma.notification.findMany({
      where: { incidentId, fixId: incident.fixes[0].id, externalId: { not: null } },
      include: { channel: true },
    });
    const stripped = { ...msg, buttons: msg.buttons.filter((b) => !b.callback) };
    for (const n of notifications) {
      if (!n.externalId) continue;
      if (n.channel.type === "telegram") {
        const config = decryptJson<TelegramConfig>(n.channel.configEnc);
        await editTelegram(config, n.externalId, stripped).catch((err) =>
          logger.debug("telegram edit failed", { err }),
        );
      } else if (n.channel.type === "slack") {
        const config = decryptJson<SlackAppConfig>(n.channel.configEnc);
        if (config.botToken) {
          try {
            await updateSlackApp(config, n.externalId, stripped);
            await prisma.notification.update({
              where: { id: n.id },
              data: { inactiveMarkup: renderSlack(stripped, true) as Prisma.InputJsonObject },
            });
          } catch (err) {
            logger.debug("slack update failed", { err });
          }
        }
      }
    }
  }

  let delivered = 0;
  for (const channel of channels) {
    // "resolved" exists to close PagerDuty incidents; chat apps already know from "merged".
    if (kind === "resolved" && channel.type !== "pagerduty") continue;
    if (channel.type === "pagerduty" && !pagerDutyAction(kind)) continue;
    try {
      const externalId = await deliver(channel, msg, extra, incident);
      delivered++;
      const stripped = { ...msg, buttons: msg.buttons.filter((b) => !b.callback) };
      const inactiveMarkup =
        externalId && channel.type === "telegram"
          ? (telegramKeyboard(stripped.buttons) ?? { inline_keyboard: [] })
          : externalId && channel.type === "slack"
            ? renderSlack(stripped, true)
            : undefined;
      const notification = await prisma.notification.create({
        data: {
          channelId: channel.id,
          incidentId,
          kind,
          externalId,
          fixId: incident.fixes[0]?.id,
          inactiveMarkup: inactiveMarkup as Prisma.InputJsonObject | undefined,
        },
      });
      // A fix can become inactive while the chat provider is accepting the message.
      const fix = incident.fixes[0];
      if (
        externalId &&
        fix &&
        msg.buttons.some((button) => button.callback && !button.callback.startsWith("r:"))
      ) {
        const inactive = await prisma.fix.findFirst({
          where: {
            incidentId,
            OR: [
              { id: fix.id, status: { in: ["merged", "closed", "dismissed"] } },
              { mergedAt: { gte: fix.createdAt }, status: "merged" },
            ],
          },
          select: { id: true },
        });
        if (inactive) await removeFixActions(incidentId, [fix.id], notification.id);
      }
      await prisma.notificationChannel.update({
        where: { id: channel.id },
        data: { lastDeliveredAt: new Date(), lastError: null },
      });
    } catch (err) {
      const message = (err as Error).message;
      logger.warn("notification failed", { channel: channel.name, kind, err });
      await prisma.notification.create({
        data: { channelId: channel.id, incidentId, kind, error: message },
      });
      await prisma.notificationChannel.update({
        where: { id: channel.id },
        data: { lastError: message },
      });
      // A destination that can never work (a blocked URL, a webhook on the wrong host) isn't retried.
      const final = isPermanent(err);
      if (opts.only) {
        const delivery = new DeliveryError(`${channel.name}: ${message}`);
        throw final ? permanent(delivery) : delivery;
      }
      if (final) {
        await logActivity(incidentId, "notification.failed", `${channel.name}: ${message}.`);
        continue;
      }
      await logActivity(
        incidentId,
        "notification.failed",
        `${channel.name}: ${message}. Retrying this destination with backoff.`,
      );
      await enqueue(
        "notify_channel",
        { incidentId, kind, fixId, reason: opts.reason, channelId: channel.id },
        { delayMs: NOTIFY_RETRY_DELAY_MS, maxAttempts: NOTIFY_MAX_ATTEMPTS },
      );
    }
  }
  if (delivered > 0) {
    await logActivity(
      incidentId,
      "notification.sent",
      `Notified ${delivered} channel${delivered === 1 ? "" : "s"} (${kind.replace("_", " ")})`,
    );
  }
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramChatInfo;
  my_chat_member?: TelegramChatInfo;
}

/**
 * Find chats that messaged the bot, so nobody has to look up chat IDs by hand.
 * Reads Telegram directly for a new bot; for a bot Hotfix already polls, the poller has
 * recorded the chats (Telegram allows only one reader of a bot's updates).
 */
export async function detectTelegramChats(botToken: string) {
  let bot: { username?: string };
  try {
    bot = await telegramApi<{ username?: string }>(botToken, "getMe", {});
  } catch (err) {
    throw badRequest(`Telegram rejected the bot token: ${(err as Error).message}`);
  }
  try {
    const updates = await telegramApi<TelegramUpdate[]>(botToken, "getUpdates", {
      allowed_updates: ["message", "my_chat_member"],
      timeout: 0,
    });
    for (const u of updates) {
      const m = u.message ?? u.my_chat_member;
      if (m) await rememberTelegramChat(botToken, m);
    }
  } catch (err) {
    if (!/conflict/i.test((err as Error).message)) throw badRequest((err as Error).message);
  }
  return { botUsername: bot.username ?? null, chats: await knownTelegramChats(botToken) };
}
