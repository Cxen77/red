import { prisma } from "@hotfix/db";
import { isHosted } from "../../config/env";
import { decryptJson } from "../../lib/crypto";
import { logger } from "../../lib/logger";
import { workspaceHasAccess } from "../billing/billing.service";
import { HOSTED_LIMITS } from "../quotas/quotas";
import { parseChatAction, runChatAction } from "./chat-actions";
import { canActInTelegram, type TelegramConfig, telegramApi } from "./senders/telegram";
import { rememberTelegramChat, type TelegramChatInfo } from "./telegram-chats";

interface CallbackQuery {
  id: string;
  data?: string;
  from: { id: number; first_name?: string; username?: string };
  message?: { message_id: number; chat: { id: number }; text?: string };
}
interface Update {
  update_id: number;
  callback_query?: CallbackQuery;
  message?: TelegramChatInfo & { text?: string };
  my_chat_member?: TelegramChatInfo;
}

/**
 * Long-polls Telegram for button presses (Merge / Dismiss / Open PR / Resolve).
 * Polling instead of webhooks means it works on localhost and behind NAT, with no tunnel needed.
 */
export function startTelegramPoller(): () => void {
  const pollers = new Map<string, AbortController>(); // botToken → controller
  let stopped = false;
  let overLimitWarned = 0;

  async function handle(botToken: string, query: CallbackQuery) {
    const [op, id] = (query.data ?? "").split(":");
    const chatId = String(query.message?.chat.id ?? "");
    const actor = query.from.username
      ? `@${query.from.username}`
      : (query.from.first_name ?? "Telegram");

    // Only accept presses from chats that are configured as channels for this bot.
    const channels = await prisma.notificationChannel.findMany({
      where: { type: "telegram", enabled: true },
    });
    let config: TelegramConfig | null = null;
    let channel: (typeof channels)[number] | null = null;
    for (const c of channels) {
      const cfg = decryptJson<TelegramConfig>(c.configEnc);
      if (cfg.botToken === botToken && String(cfg.chatId) === chatId) {
        config = cfg;
        channel = c;
        break;
      }
    }
    if (!channel || !config || !id) {
      await telegramApi(botToken, "answerCallbackQuery", {
        callback_query_id: query.id,
        text: "Not allowed",
      });
      return;
    }
    const userId = String(query.from.id);
    if (!canActInTelegram(config, chatId, userId)) {
      logger.warn("telegram action from a user who is not allowed", { chatId, userId });
      await telegramApi(botToken, "answerCallbackQuery", {
        callback_query_id: query.id,
        text: `You're not allowed to approve fixes here. Ask the owner to add your Telegram ID (${userId}) in Hotfix → Notifications.`,
        show_alert: true,
      });
      return;
    }

    let reply = "Done";
    try {
      const action = parseChatAction(query.data ?? "");
      if (!action) throw new Error("Unknown action");
      reply = await runChatAction(channel.workspaceId, action.op, action.id, actor, "telegram");
      if (query.message && op !== "p") {
        // Remove the action buttons from the tapped message; keep link buttons.
        await telegramApi(botToken, "editMessageReplyMarkup", {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id,
          reply_markup: {
            inline_keyboard: [[{ text: `${reply} by ${actor}`, callback_data: "noop" }]],
          },
        }).catch(() => {});
      }
    } catch (err) {
      reply = `⚠️ ${(err as Error).message}`.slice(0, 190);
    }
    await telegramApi(botToken, "answerCallbackQuery", {
      callback_query_id: query.id,
      text: reply,
      show_alert: reply.startsWith("⚠️"),
    }).catch(() => {});
  }

  async function poll(botToken: string, controller: AbortController) {
    let offset = 0;
    // Make sure no webhook is set, otherwise getUpdates returns 409.
    await telegramApi(botToken, "deleteWebhook", {}).catch(() => {});
    while (!controller.signal.aborted) {
      try {
        const updates = await telegramApi<Update[]>(
          botToken,
          "getUpdates",
          {
            offset,
            timeout: 25,
            allowed_updates: ["callback_query", "message", "my_chat_member"],
          },
          controller.signal,
        );
        for (const u of updates) {
          offset = u.update_id + 1;
          // Remember who talks to the bot, so "Find my chat" works while we poll.
          const chat = u.message ?? u.my_chat_member;
          if (chat) {
            await rememberTelegramChat(botToken, chat).catch((err) =>
              logger.debug("could not record telegram chat", { err }),
            );
            if (u.message?.text?.startsWith("/start"))
              await telegramApi(botToken, "sendMessage", {
                chat_id: u.message.chat.id,
                text: "👋 Hotfix can reach you here. Go back to Hotfix and press “Find my chat”.",
              }).catch(() => {});
            continue;
          }
          if (u.callback_query?.data && u.callback_query.data !== "noop") {
            await handle(botToken, u.callback_query).catch((err) =>
              logger.warn("telegram callback failed", { err }),
            );
          } else if (u.callback_query) {
            await telegramApi(botToken, "answerCallbackQuery", {
              callback_query_id: u.callback_query.id,
            }).catch(() => {});
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        logger.debug("telegram poll error", { err: (err as Error).message });
        await Bun.sleep(5000);
      }
    }
  }

  async function sync() {
    if (stopped) return;
    try {
      const channels = await prisma.notificationChannel.findMany({
        where: { type: "telegram", enabled: true },
        orderBy: { createdAt: "asc" },
      });
      const paid = await Promise.all(channels.map((c) => workspaceHasAccess(c.workspaceId)));
      const tokens = new Set(
        channels
          .filter((_, i) => paid[i])
          .map((c) => decryptJson<TelegramConfig>(c.configEnc).botToken),
      );
      // Each bot holds a long-poll connection; the hosted instance serves the oldest ones first.
      if (isHosted() && tokens.size > HOSTED_LIMITS.telegramPollers) {
        if (tokens.size !== overLimitWarned)
          logger.warn("more telegram bots than pollers; polling the oldest", { bots: tokens.size });
        overLimitWarned = tokens.size;
        for (const t of [...tokens].slice(HOSTED_LIMITS.telegramPollers)) tokens.delete(t);
      }
      for (const token of tokens) {
        if (pollers.has(token)) continue;
        const controller = new AbortController();
        pollers.set(token, controller);
        void poll(token, controller).finally(() => pollers.delete(token));
      }
      for (const [token, controller] of pollers) {
        if (!tokens.has(token)) controller.abort();
      }
    } catch (err) {
      logger.warn("telegram poller sync failed", { err });
    }
  }

  void sync();
  const interval = setInterval(sync, 30_000);
  return () => {
    stopped = true;
    clearInterval(interval);
    for (const controller of pollers.values()) controller.abort();
  };
}
