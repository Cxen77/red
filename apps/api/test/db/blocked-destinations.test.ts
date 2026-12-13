import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { env } from "../../src/config/env";
import { encryptJson } from "../../src/lib/crypto";
import { isPermanent } from "../../src/lib/errors";
import { notifyIncident } from "../../src/modules/notifications/notifications.service";
import { incident, jobs, project, resetDb } from "./harness";

describe.skipIf(!process.env.TEST_DATABASE_URL)("destinations that can never work", () => {
  beforeEach(resetDb);
  afterEach(() => {
    env.HOSTED = false;
  });

  async function setup(type: "webhook" | "discord", config: object) {
    const p = await project();
    const row = await incident(p);
    const channel = await prisma.notificationChannel.create({
      data: {
        workspaceId: p.workspaceId,
        type,
        name: "blocked",
        configEnc: encryptJson(config),
        callbackSecret: crypto.randomUUID(),
      },
    });
    return { row, channel };
  }

  test("a hosted webhook to a private address fails without a retry job", async () => {
    env.HOSTED = true;
    const { row, channel } = await setup("webhook", { url: "https://127.0.0.1/hook" });
    await notifyIncident(row.id, "handoff", undefined, { reason: "not_code" });
    expect(await jobs()).toEqual([]);
    const saved = await prisma.notificationChannel.findUniqueOrThrow({ where: { id: channel.id } });
    expect(saved.lastError).toContain("public address");

    // The retry job of an older delivery fails for good too.
    const err = await notifyIncident(row.id, "handoff", undefined, {
      reason: "not_code",
      only: channel.id,
    }).catch((e) => e);
    expect(isPermanent(err)).toBe(true);
  });

  test("a Discord channel saved with another host isn't retried", async () => {
    const { row } = await setup("discord", { webhookUrl: "http://10.0.0.5/hook" });
    await notifyIncident(row.id, "handoff", undefined, { reason: "not_code" });
    expect(await jobs()).toEqual([]);
  });
});
