import { prisma } from "@hotfix/db";
import { sha256 } from "../../lib/crypto";

export interface TelegramChatInfo {
  chat: { id: number; type: string; title?: string; first_name?: string; username?: string };
  from?: { id: number; first_name?: string; username?: string; is_bot?: boolean };
}

export interface DetectedTelegramChat {
  id: string;
  type: "private" | "group";
  name: string;
  /** People seen in this chat, offered as the approvers for a group. */
  members: { id: string; name: string }[];
}

export const botHash = (botToken: string) => sha256(`telegram:${botToken}`).slice(0, 32);

function chatName(c: TelegramChatInfo["chat"]) {
  return c.title ?? [c.first_name, c.username ? `@${c.username}` : null].filter(Boolean).join(" ");
}

/** Remember a chat that messaged the bot (and who spoke), for "Find my chat". */
export async function rememberTelegramChat(botToken: string, m: TelegramChatInfo) {
  const hash = botHash(botToken);
  const chatId = String(m.chat.id);
  const id = `${hash}:${chatId}`;
  const existing = await prisma.telegramChat.findUnique({ where: { id } });
  const members = (existing?.members as DetectedTelegramChat["members"] | undefined) ?? [];
  if (m.from && !m.from.is_bot && !members.some((x) => x.id === String(m.from!.id))) {
    members.push({
      id: String(m.from.id),
      name: m.from.username ? `@${m.from.username}` : (m.from.first_name ?? String(m.from.id)),
    });
  }
  const data = {
    botHash: hash,
    chatId,
    type: m.chat.type === "private" ? "private" : "group",
    name: chatName(m.chat),
    members: members.slice(-50),
  };
  await prisma.telegramChat.upsert({ where: { id }, create: { id, ...data }, update: data });
}

export async function knownTelegramChats(botToken: string): Promise<DetectedTelegramChat[]> {
  const rows = await prisma.telegramChat.findMany({
    where: { botHash: botHash(botToken) },
    orderBy: { updatedAt: "desc" },
    take: 20,
  });
  return rows.map((r) => ({
    id: r.chatId,
    type: r.type as DetectedTelegramChat["type"],
    name: r.name,
    members: r.members as DetectedTelegramChat["members"],
  }));
}
