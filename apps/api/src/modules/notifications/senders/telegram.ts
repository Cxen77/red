import { isPublicAppUrl } from "../../../config/env";
import { OUTBOUND_TIMEOUT_MS } from "../../../lib/outbound";
import type { NotificationMessage } from "../message";

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  allowedUserIds?: string[];
}

/**
 * Who may press action buttons. Private chat: only the person the bot talks to.
 * Group chat: only listed user IDs, so being in the group is not enough to merge to production.
 */
export function canActInTelegram(config: TelegramConfig, chatId: string, userId: string): boolean {
  if (!chatId.startsWith("-")) return chatId === userId;
  return (config.allowedUserIds ?? []).includes(userId);
}

export class TelegramError extends Error {}

export async function telegramApi<T = unknown>(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  // getUpdates long-polls for up to 25 s, so the poller passes its own signal; give that call
  // room past the poll, and everything else the usual limit.
  const timeout = AbortSignal.timeout(signal ? 40_000 : OUTBOUND_TIMEOUT_MS);
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: T;
    description?: string;
  };
  if (!json.ok)
    throw new TelegramError(json.description ?? `Telegram ${method} failed (${res.status})`);
  return json.result as T;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Light markdown → Telegram HTML: `code`, **bold**. Code spans come first and keep their
 * content as is, so `fn(**kwargs)` stays code. Bold markers outside code pair up in order on
 * each line, and a marker that can't pair with the next one (a code span or a space in between,
 * or nothing) stays as plain `**`. Tags never cross (Telegram rejects `<code><b></code></b>`),
 * and a stray `**` can't turn the rest of the line bold. A doubled backtick isn't a code span.
 */
function md(s: string): string {
  return esc(s).split("\n").map(mdLine).join("\n");
}

function mdLine(line: string): string {
  const parts = line.split(/((?<!`)`[^`\n]+`(?!`))/);
  // Bold markers in order, as [part, index of the gap after that piece of the part].
  const markers: [number, number][] = [];
  const pieces = parts.map((part, i) => (i % 2 ? [part] : part.split("**")));
  pieces.forEach((p, i) => {
    if (i % 2 === 0) for (let j = 0; j < p.length - 1; j++) markers.push([i, j]);
  });
  const tag = new Map<string, string>();
  // Each marker opens bold with the next one if they make a valid pair, else stays plain.
  for (let m = 0; m + 1 < markers.length; ) {
    const [a, ai] = markers[m]!;
    const [b, bi] = markers[m + 1]!;
    // Like Markdown: bold needs text, with no space just inside the markers.
    const inner = pieces[a]![ai + 1]!;
    if (a !== b || !inner || /^\s|\s$/.test(inner)) {
      m += 1;
      continue;
    }
    tag.set(`${a}:${ai}`, "<b>");
    tag.set(`${b}:${bi}`, "</b>");
    m += 2;
  }
  return pieces
    .map((p, i) => {
      if (i % 2) return `<code>${p[0]!.slice(1, -1)}</code>`;
      return p
        .map((piece, j) => (j < p.length - 1 ? piece + (tag.get(`${i}:${j}`) ?? "**") : piece))
        .join("");
    })
    .join("");
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** Characters as a person sees them, so a cut never splits an emoji, flag or accent. */
const graphemes = (s: string) => Array.from(segmenter.segment(s), (g) => g.segment);

/** The first `n` graphemes, reading no further (a minified diff can be megabytes long). */
function firstGraphemes(s: string, n: number): { text: string; more: boolean } {
  let text = "";
  let count = 0;
  for (const { segment } of segmenter.segment(s)) {
    if (count === n) return { text, more: true };
    text += segment;
    count++;
  }
  return { text, more: false };
}

/** Diff characters shown in a Telegram message; the PR has the rest. */
const DIFF_GRAPHEMES = 1800;

const isTelegramSafeUrl = (url: string) =>
  /^https?:\/\//.test(url) && !/\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(url);

/** Telegram's limit is 4096 characters; stay under it with room for the parser. */
export const TELEGRAM_MAX_CHARS = 4000;

/**
 * Builds the message from whole blocks, so a long message is shortened between blocks (or inside
 * a section's plain text, before it becomes HTML) and never ends inside a tag, which Telegram
 * rejects. The diff goes first when space runs out; the header, footer and link always stay.
 */
export function renderTelegram(msg: NotificationMessage): { text: string; reply_markup?: unknown } {
  const head = [
    `${msg.emoji} <b>${esc(msg.heading)}</b>`,
    `<b>${esc(msg.title)}</b>`,
    `<i>${esc(msg.subtitle)}</i>`,
  ].join("\n");
  const tail: string[] = [];
  if (msg.footer) tail.push(`<code>${esc(msg.footer)}</code>`);
  // Telegram rejects non-public URLs in buttons, so fall back to a text link for localhost.
  if (!isPublicAppUrl) tail.push(esc(msg.incidentUrl));

  const blocks = [head];
  const size = () => [...blocks, ...tail].join("\n\n").length;
  const NOTE = "<i>Shortened. The incident page has the full details.</i>";
  // Always leave space for NOTE, so adding it can't go over the limit.
  const room = () => TELEGRAM_MAX_CHARS - size() - NOTE.length - 4;
  let cut = false;
  for (const s of msg.sections) {
    const label = `<b>${esc(s.label)}</b>\n`;
    const full = label + md(s.text);
    if (full.length <= room()) {
      blocks.push(full);
      continue;
    }
    // The longest start of the plain text whose HTML fits. Escaping can make text longer, so
    // search instead of guessing, and count graphemes so an emoji is never split.
    const chars = graphemes(s.text);
    const shortened = (n: number) => `${label}${md(chars.slice(0, n).join("").trimEnd())}…`;
    let lo = 0;
    let hi = chars.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (shortened(mid).length <= room()) lo = mid;
      else hi = mid - 1;
    }
    // A sliver of a section says nothing; leave it to the note.
    if (chars.slice(0, lo).join("").trim().length >= 80) blocks.push(shortened(lo));
    cut = true;
    break;
  }
  if (msg.diff && !cut) {
    const { text, more } = firstGraphemes(msg.diff, DIFF_GRAPHEMES);
    const shown = more ? `${text.trimEnd()}\n… (shortened, the PR has the full diff)` : text;
    const diff = `<b>Change</b>\n<pre><code class="language-diff">${esc(shown)}</code></pre>`;
    if (diff.length <= room()) blocks.push(diff);
    else cut = true;
  }
  // An oversized header can leave no room even for the note; better no note than too long.
  if (cut && size() + NOTE.length + 2 <= TELEGRAM_MAX_CHARS) blocks.push(NOTE);
  return {
    text: [...blocks, ...tail].join("\n\n"),
    reply_markup: telegramKeyboard(msg.buttons),
  };
}

export function telegramKeyboard(buttons: NotificationMessage["buttons"]) {
  const actionRow = buttons
    .filter((b) => b.callback)
    .map((b) => ({ text: b.label, callback_data: b.callback }));
  const linkRow = buttons
    .filter((b) => !b.callback && b.url && isTelegramSafeUrl(b.url))
    .map((b) => ({ text: b.label, url: b.url }));
  const keyboard = [actionRow, linkRow].filter((r) => r.length > 0);

  return keyboard.length ? { inline_keyboard: keyboard } : undefined;
}

export async function sendTelegram(
  config: TelegramConfig,
  msg: NotificationMessage,
): Promise<string> {
  const rendered = renderTelegram(msg);
  const result = await telegramApi<{ message_id: number; chat: { id: number } }>(
    config.botToken,
    "sendMessage",
    {
      chat_id: config.chatId,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...rendered,
    },
  );
  return `${result.chat.id}:${result.message_id}`;
}

export async function editTelegram(
  config: TelegramConfig,
  externalId: string,
  msg: NotificationMessage,
) {
  const [chatId, messageId] = externalId.split(":");
  const rendered = renderTelegram(msg);
  await telegramApi(config.botToken, "editMessageText", {
    chat_id: chatId,
    message_id: Number(messageId),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    text: rendered.text,
    reply_markup: rendered.reply_markup ?? { inline_keyboard: [] },
  }).catch((err: Error) => {
    if (!/message is not modified/.test(err.message)) throw err;
  });
}
