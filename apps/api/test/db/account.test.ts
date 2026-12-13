import { beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { encryptJson } from "../../src/lib/crypto";
import { deleteAccount } from "../../src/modules/auth/auth.service";
import { botHash } from "../../src/modules/notifications/telegram-chats";
import { incident, project, resetDb } from "./harness";

const user = (name: string) => prisma.user.create({ data: { name, email: `${name}@example.com` } });

async function telegramChannel(workspaceId: string, botToken: string) {
  await prisma.notificationChannel.create({
    data: {
      workspaceId,
      type: "telegram",
      name: "tg",
      configEnc: encryptJson({ botToken, chatId: "1" }),
      callbackSecret: crypto.randomUUID(),
    },
  });
  await prisma.telegramChat.create({
    data: {
      id: `${botHash(botToken)}:1`,
      botHash: botHash(botToken),
      chatId: "1",
      type: "private",
      name: "me",
    },
  });
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("deleteAccount", () => {
  beforeEach(resetDb);

  test("a workspace only the user belongs to goes with everything in it", async () => {
    const p = await project();
    const u = await user("solo");
    await prisma.membership.create({
      data: { userId: u.id, workspaceId: p.workspaceId, role: "owner" },
    });
    const i = await incident(p);
    await telegramChannel(p.workspaceId, "1:solo");
    await prisma.job.createMany({
      data: [
        { type: "analyze_incident", payload: { incidentId: i.id } },
        { type: "resolve_release", payload: { projectId: p.id, release: "r" } },
        { type: "analyze_incident", payload: { incidentId: "someone-else" } },
      ],
    });

    await deleteAccount(u.id);

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.workspace.count()).toBe(0);
    expect(await prisma.incident.count()).toBe(0);
    expect(await prisma.notificationChannel.count()).toBe(0);
    expect(await prisma.telegramChat.count()).toBe(0);
    const left = await prisma.job.findMany();
    expect(left.map((j) => j.payload)).toEqual([{ incidentId: "someone-else" }]);
  });

  test("a shared workspace stays, and the oldest other member becomes owner", async () => {
    const p = await project();
    const owner = await user("owner");
    const other = await user("other");
    await prisma.membership.create({
      data: { userId: owner.id, workspaceId: p.workspaceId, role: "owner" },
    });
    await prisma.membership.create({
      data: { userId: other.id, workspaceId: p.workspaceId, role: "member" },
    });
    await telegramChannel(p.workspaceId, "1:shared");

    await deleteAccount(owner.id);

    expect(await prisma.workspace.count()).toBe(1);
    expect(await prisma.project.count()).toBe(1);
    expect(await prisma.telegramChat.count()).toBe(1);
    const m = await prisma.membership.findFirstOrThrow({ where: { userId: other.id } });
    expect(m.role).toBe("owner");
  });

  test("chats for a bot another workspace still uses are kept", async () => {
    const a = await project();
    const b = await project();
    const u = await user("a");
    await prisma.membership.create({
      data: { userId: u.id, workspaceId: a.workspaceId, role: "owner" },
    });
    await telegramChannel(a.workspaceId, "1:same");
    await prisma.notificationChannel.create({
      data: {
        workspaceId: b.workspaceId,
        type: "telegram",
        name: "tg",
        configEnc: encryptJson({ botToken: "1:same", chatId: "2" }),
        callbackSecret: crypto.randomUUID(),
      },
    });

    await deleteAccount(u.id);

    expect(await prisma.workspace.count()).toBe(1);
    expect(await prisma.telegramChat.count()).toBe(1);
  });
});
