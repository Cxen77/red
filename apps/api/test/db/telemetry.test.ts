import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { env } from "../../src/config/env";
import { logger } from "../../src/lib/logger";
import { heartbeatProps, telemetryHeartbeat, telemetryMode } from "../../src/lib/telemetry";
import { fix, incident, project, resetDb } from "./harness";

const saved = { NODE_ENV: env.NODE_ENV, HOSTED: env.HOSTED };
const FLAGS = ["HOTFIX_TELEMETRY_DISABLED", "DO_NOT_TRACK", "HOTFIX_TELEMETRY_DEBUG"];

let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

describe.skipIf(!process.env.TEST_DATABASE_URL)("self-hosted telemetry", () => {
  beforeEach(async () => {
    await resetDb();
    env.NODE_ENV = "production";
    env.HOSTED = false;
    for (const f of FLAGS) delete process.env[f];
    process.env.HOTFIX_TELEMETRY_DEBUG = "1";
    fetchSpy = spyOn(globalThis, "fetch");
  });
  afterEach(() => {
    mock.restore();
    Object.assign(env, saved);
    for (const f of FLAGS) delete process.env[f];
  });

  test("is off on the hosted instance, outside production, and when turned off", () => {
    expect(telemetryMode()).toBe("debug");
    env.HOSTED = true;
    expect(telemetryMode()).toBe("off");
    env.HOSTED = false;
    env.NODE_ENV = "development";
    expect(telemetryMode()).toBe("off");
    env.NODE_ENV = "production";
    process.env.DO_NOT_TRACK = "1";
    expect(telemetryMode()).toBe("off");
    delete process.env.DO_NOT_TRACK;
    process.env.HOTFIX_TELEMETRY_DISABLED = "true";
    expect(telemetryMode()).toBe("off");
    process.env.HOTFIX_TELEMETRY_DISABLED = "0";
    delete process.env.HOTFIX_TELEMETRY_DEBUG;
    expect(telemetryMode()).toBe("on");
  });

  test("a fresh database with several workers starting gets one install id and one heartbeat", async () => {
    const logged = spyOn(logger, "info");
    const day = new Date("2026-12-10T12:00:00Z");
    await Promise.all(Array.from({ length: 6 }, () => telemetryHeartbeat(day)));
    expect(await prisma.instance.count()).toBe(1);
    const sent = logged.mock.calls.filter(([msg]) => msg === "telemetry (debug, not sent)");
    expect(sent).toHaveLength(1);
    expect(
      (await prisma.instance.findUniqueOrThrow({ where: { id: "default" } })).lastHeartbeatAt,
    ).toEqual(day);
  });

  test("sends again only after a day, under the same id, and debug mode never calls out", async () => {
    const day = new Date("2026-12-10T12:00:00Z");
    await telemetryHeartbeat(day);
    const first = await prisma.instance.findUniqueOrThrow({ where: { id: "default" } });
    await telemetryHeartbeat(new Date(day.getTime() + 23 * 3600_000));
    expect(
      (await prisma.instance.findUniqueOrThrow({ where: { id: "default" } })).lastHeartbeatAt,
    ).toEqual(day);
    const next = new Date(day.getTime() + 25 * 3600_000);
    await telemetryHeartbeat(next);
    const after = await prisma.instance.findUniqueOrThrow({ where: { id: "default" } });
    expect(after.lastHeartbeatAt).toEqual(next);
    expect(after.telemetryId).toBe(first.telemetryId);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("counts only real incidents and fixes from the last week", async () => {
    const p = await project();
    const old = new Date(Date.now() - 8 * 24 * 3600_000);
    const real = await incident(p);
    const sample = await incident(p, { fingerprint: "sample:test", seq: 2 });
    await incident(p, { fingerprint: "old", seq: 3, createdAt: old });
    await fix({ prNumber: 1, status: "merged", mergedAt: new Date() }, real.id);
    await fix(
      {
        prNumber: 3,
        status: "merged",
        mergedAt: new Date(),
        outcome: "verified",
        outcomeAt: new Date(),
      },
      real.id,
    );
    await fix({ prNumber: 4, status: "merged", mergedAt: old, createdAt: old }, real.id);
    await fix({ prNumber: 2, status: "merged", mergedAt: new Date() }, sample.id);
    const props = await heartbeatProps();
    expect(props).toMatchObject({
      projects: 1,
      incidents_7d: 1,
      fixes_opened_7d: 2,
      fixes_merged_7d: 2,
      fixes_verified_7d: 1,
    });
    // Nothing that names anyone or anything.
    expect(Object.values(props).every((v) => typeof v === "number")).toBe(true);
  });
});
