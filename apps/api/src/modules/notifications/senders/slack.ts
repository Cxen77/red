import { createHmac } from "node:crypto";
import { isSlackHookUrl } from "@hotfix/shared";
import { safeEqual } from "../../../lib/crypto";
import { permanent } from "../../../lib/errors";
import { OUTBOUND_TIMEOUT_MS, OutboundError, postJson } from "../../../lib/outbound";
import type { NotificationMessage } from "../message";

/** Slack app (bot token): real buttons that call back into Hotfix. */
export interface SlackAppConfig {
  botToken: string;
  signingSecret: string;
  channelId: string;
  /** Slack user IDs allowed to press Merge / Dismiss / Open PR / Resolve. */
  allowedUserIds?: string[];
}

/** Slack incoming webhook with Block Kit. Buttons are links (signed action URLs). */
export function renderSlack(msg: NotificationMessage, interactive = false) {
  const blocks: unknown[] = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${msg.emoji} *${msg.heading}*\n*<${msg.incidentUrl}|${msg.title}>*`,
      },
    },
    { type: "context", elements: [{ type: "mrkdwn", text: msg.subtitle }] },
  ];
  for (const s of msg.sections) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `*${s.label}*\n${s.text.slice(0, 2900)}` },
    });
  }
  if (msg.diff)
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Change*\n\`\`\`${msg.diff.replace(/```/g, "ʼʼʼ").slice(0, 2800)}\`\`\``,
      },
    });
  if (msg.footer)
    blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: `\`${msg.footer}\`` }] });
  // Slack app: action buttons call back into Hotfix. Incoming webhook: everything is a link.
  const buttons = msg.buttons
    .filter((b) => (interactive ? b.callback || b.url : b.url))
    .slice(0, 5)
    .map((b) => ({
      type: "button",
      text: { type: "plain_text", text: b.label, emoji: true },
      ...(interactive && b.callback
        ? { action_id: `hotfix_${b.callback.split(":")[0]}`, value: b.callback }
        : { url: b.url }),
      ...(b.style ? { style: b.style } : {}),
    }));
  if (buttons.length) blocks.push({ type: "actions", elements: buttons });
  return { text: `${msg.emoji} ${msg.heading}: ${msg.title}`, blocks };
}

export async function sendSlack(webhookUrl: string, msg: NotificationMessage): Promise<void> {
  // Channels saved before URLs were checked may point elsewhere.
  if (!isSlackHookUrl(webhookUrl))
    throw permanent(
      new OutboundError("Slack webhook URLs must start with https://hooks.slack.com/"),
    );
  await postJson(webhookUrl, renderSlack(msg), { label: "Slack" });
}

export async function slackApi<T = Record<string, unknown>>(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=utf-8",
      authorization: `Bearer ${botToken}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!json.ok) throw new Error(`Slack ${method} failed: ${json.error ?? res.status}`);
  return json;
}

/** Post with real buttons. Returns "channel:ts" so the message can be updated later. */
export async function sendSlackApp(config: SlackAppConfig, msg: NotificationMessage) {
  const r = await slackApi<{ channel: string; ts: string }>(config.botToken, "chat.postMessage", {
    channel: config.channelId,
    unfurl_links: false,
    ...renderSlack(msg, true),
  });
  return `${r.channel}:${r.ts}`;
}

export async function updateSlackApp(
  config: SlackAppConfig,
  externalId: string,
  msg: NotificationMessage,
) {
  const [channel, ts] = externalId.split(":");
  await slackApi(config.botToken, "chat.update", { channel, ts, ...renderSlack(msg, true) });
}

/** Slack request signing: v0=HMAC_SHA256(secret, "v0:{timestamp}:{raw body}"), max 5 min old. */
export function verifySlackSignature(
  signingSecret: string,
  timestamp: string,
  rawBody: Buffer | string,
  signature: string,
  now = Date.now(),
): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false;
  const expected = `v0=${createHmac("sha256", signingSecret).update(`v0:${timestamp}:${rawBody.toString()}`).digest("hex")}`;
  return safeEqual(expected, signature);
}

export function canActInSlack(config: SlackAppConfig, userId: string): boolean {
  return (config.allowedUserIds ?? []).includes(userId);
}

/** Older deliveries have no saved blocks. Read the exact message before editing it. */
export async function slackLinksOnly(token: string, channel: string, ts: string) {
  const query = new URLSearchParams({
    channel,
    oldest: ts,
    latest: ts,
    inclusive: "true",
    limit: "1",
  });
  const response = await fetch(`https://slack.com/api/conversations.history?${query}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  type Block = { type: string; elements?: { url?: string }[] };
  const result = (await response.json()) as {
    ok: boolean;
    messages?: { ts: string; blocks?: Block[]; text: string }[];
  };
  const message = result.messages?.find((m) => m.ts === ts);
  if (!result.ok || !message?.blocks) throw new Error("Could not read original Slack message");
  return {
    text: message.text,
    blocks: message.blocks.flatMap((block) => {
      if (block.type !== "actions") return [block];
      const elements = block.elements?.filter((button) => button.url);
      return elements?.length ? [{ ...block, elements }] : [];
    }),
  };
}
