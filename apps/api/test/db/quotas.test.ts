import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import type { NormalizedEvent } from "@hotfix/shared/logs";
import { env } from "../../src/config/env";
import { encryptJson } from "../../src/lib/crypto";
import { recordReleases } from "../../src/modules/deploys/deploys.service";
import { ingestEvents } from "../../src/modules/ingest/ingest.service";
import { createChannel } from "../../src/modules/notifications/notifications.service";
import { createProject } from "../../src/modules/projects/projects.service";
import { HOSTED_LIMITS } from "../../src/modules/quotas/quotas";
import { project, resetDb } from "./harness";

const event = (message: string): NormalizedEvent => ({
  source: "http",
  level: "error",
  errorType: "Error",
  message,
  stack: null,
  frames: [],
  environment: null,
  release: null,
  service: null,
  url: null,
  occurredAt: new Date(),
  metadata: {},
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("hosted limits", () => {
  beforeEach(async () => {
    await resetDb();
    env.HOSTED = true;
  });
  afterEach(() => {
    env.HOSTED = false;
  });

  const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const used = (workspaceId: string, kind: string, count: number, day = today()) =>
    prisma.usageCounter.create({ data: { workspaceId, kind, day, count } });

  test("new incidents stop at the daily limit; repeats of known ones still count", async () => {
    const p = await project();
    await used(p.workspaceId, "incidents", HOSTED_LIMITS.incidentsPerDay - 1);
    const first = await ingestEvents(p, [event("new one")]);
    expect(first.accepted).toBe(1);
    const over = await ingestEvents(p, [event("one too many")]);
    expect(over).toMatchObject({ accepted: 0, ignored: 1 });
    const repeat = await ingestEvents(p, [event("new one")]);
    expect(repeat.accepted).toBe(1);
  });

  test("deleting incidents doesn't give the day's slots back", async () => {
    const p = await project();
    await used(p.workspaceId, "incidents", HOSTED_LIMITS.incidentsPerDay - 1);
    expect((await ingestEvents(p, [event("last one")])).accepted).toBe(1);
    await prisma.incident.deleteMany({ where: { projectId: p.id } });
    expect((await ingestEvents(p, [event("after delete")])).accepted).toBe(0);
  });

  test("yesterday's count doesn't limit today", async () => {
    const p = await project();
    const yesterday = new Date(today().getTime() - 24 * 60 * 60_000);
    await used(p.workspaceId, "incidents", HOSTED_LIMITS.incidentsPerDay, yesterday);
    expect((await ingestEvents(p, [event("new day")])).accepted).toBe(1);
  });

  test("a burst of the same new error uses one slot", async () => {
    const p = await project();
    await Promise.all(Array.from({ length: 10 }, () => ingestEvents(p, [event("burst")])));
    expect(await prisma.incident.count({ where: { projectId: p.id } })).toBe(1);
    const counter = await prisma.usageCounter.findFirstOrThrow({ where: { kind: "incidents" } });
    expect(counter.count).toBe(1);
  });

  test("a duplicate racing for the last slot is counted, not dropped", async () => {
    const p = await project();
    await used(p.workspaceId, "incidents", HOSTED_LIMITS.incidentsPerDay - 1);
    const results = await Promise.all([
      ingestEvents(p, [event("last")]),
      ingestEvents(p, [event("last")]),
    ]);
    expect(results.map((r) => r.accepted)).toEqual([1, 1]);
    expect(await prisma.incident.count({ where: { projectId: p.id } })).toBe(1);
  });

  test("the same new release recorded at once uses one slot", async () => {
    const p = await project();
    await Promise.all(
      Array.from({ length: 10 }, () =>
        recordReleases(p.id, [{ release: "abc1234", at: new Date() }]),
      ),
    );
    expect(await prisma.deploy.count({ where: { projectId: p.id } })).toBe(1);
    const counter = await prisma.usageCounter.findFirstOrThrow({ where: { kind: "releases" } });
    expect(counter.count).toBe(1);
  });

  test("no limits when self-hosted", async () => {
    env.HOSTED = false;
    const p = await project();
    await used(p.workspaceId, "incidents", HOSTED_LIMITS.incidentsPerDay);
    expect((await ingestEvents(p, [event("fine")])).accepted).toBe(1);
  });

  test("new releases stop at the daily limit, however old their timestamps", async () => {
    const p = await project();
    const longAgo = new Date("2020-01-01");
    await recordReleases(
      p.id,
      Array.from({ length: HOSTED_LIMITS.releasesPerDay + 5 }, (_, i) => ({
        release: `r${i}`,
        at: longAgo,
      })),
    );
    expect(await prisma.deploy.count({ where: { projectId: p.id } })).toBe(
      HOSTED_LIMITS.releasesPerDay,
    );
  });

  test("projects and channels are refused before any outside call", async () => {
    const p = await project();
    await prisma.project.createMany({
      data: Array.from({ length: HOSTED_LIMITS.projects - 1 }, (_, i) => ({
        workspaceId: p.workspaceId,
        name: `P${i}`,
        slug: `p${i}`,
        repoOwner: "team",
        repoName: `r${i}`,
        ingestKey: crypto.randomUUID(),
      })),
    });
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(null, { status: 500 });
    }) as unknown as typeof fetch;
    try {
      const err = await createProject(p.workspaceId, "user", {
        name: "One more",
        repoOwner: "team",
        repoName: "more",
      }).catch((e) => e);
      expect(err.code).toBe("limit_reached");

      await prisma.notificationChannel.createMany({
        data: Array.from({ length: HOSTED_LIMITS.telegramChannels }, (_, i) => ({
          workspaceId: p.workspaceId,
          type: "telegram" as const,
          name: `T${i}`,
          configEnc: encryptJson({ botToken: "1:x", chatId: String(i) }),
          callbackSecret: `s${i}`,
        })),
      });
      const tg = await createChannel(p.workspaceId, {
        type: "telegram",
        name: "Third",
        config: { botToken: "1:x", chatId: "9" },
      }).catch((e) => e);
      expect(tg.code).toBe("limit_reached");
      expect(calls).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
