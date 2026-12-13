import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { env } from "../../src/config/env";
import { fix, incident, jobs, project, resetDb } from "./harness";

const MIN = 60_000;

describe.skipIf(!process.env.TEST_DATABASE_URL)("recovery needs traffic on the fixed path", () => {
  let registry: typeof import("../../src/modules/jobs/registry");
  beforeAll(async () => {
    registry = await import("../../src/modules/jobs/registry");
    await import("../../src/modules/fixes/verify");
  });
  beforeEach(resetDb);

  async function deployedFix(minutesAgo: number, route: string | null = "/checkout") {
    const p = await project();
    const row = await incident(p, { route, stage: "merged" });
    const f = await fix(
      {
        status: "merged",
        mergedAt: new Date(Date.now() - (minutesAgo + 5) * MIN),
        mergeSha: "m1",
        deployedRelease: "bbb2222",
        deployedAt: new Date(Date.now() - minutesAgo * MIN),
      },
      row.id,
    );
    return { p, f, incidentId: row.id };
  }
  const verify = (fixId: string) => registry.getJobHandler("verify_fix")!.run({ fixId } as never);
  const requests = (projectId: string, route: string, n: number, minutesAgo = 1) =>
    prisma.routeMetric.create({
      data: {
        projectId,
        route,
        requests: n,
        minute: new Date(Math.floor((Date.now() - minutesAgo * MIN) / MIN) * MIN),
      },
    });

  test("a quiet route isn't a recovered one: wait, then confirm once requests come in", async () => {
    const { p, f, incidentId } = await deployedFix(env.FIX_VERIFY_MINUTES + 1);
    await requests(p.id, "/orders", 500); // other routes don't count
    await requests(p.id, "/checkout", 3);
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBeNull();
    expect(await jobs()).toEqual([{ type: "verify_fix", payload: { fixId: f.id } }]);
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "fix.awaiting_traffic" } })).message,
    ).toContain("only 3 request(s) to /checkout");

    await requests(p.id, "/checkout", env.FIX_VERIFY_MIN_REQUESTS, 0);
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBe("verified");
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).toMatchObject({
      stage: "recovered",
      status: "resolved",
    });
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "fix.verified" } })).message,
    ).toContain(`across ${3 + env.FIX_VERIFY_MIN_REQUESTS} request(s) to /checkout`);
  });

  test("after the longest wait it stays unconfirmed for a person to close", async () => {
    const { p, f } = await deployedFix(env.FIX_VERIFY_MAX_WAIT_HOURS * 60 + 1);
    // The project sends request data, but none for the fixed route.
    await requests(p.id, "/orders", 500, 60 * 24 * 7);
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBeNull();
    expect(await jobs()).toEqual([]);
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "fix.awaiting_traffic" } })).message,
    ).toContain("stays unconfirmed until someone closes");
  });

  test("an error with a route from a project that sends no request data is judged on time", async () => {
    // Sentry and CLI errors carry a route even when nobody counts that route's requests.
    const { f } = await deployedFix(env.FIX_VERIFY_MINUTES + 1, "/checkout");
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBe("verified");
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "fix.verified" } })).message,
    ).toContain("judged on time only");
  });

  test("a client that reports only server errors isn't counting requests", async () => {
    // Error events sent with status 500 write request counters, but only for failures.
    const { p, f } = await deployedFix(env.FIX_VERIFY_MINUTES + 1, "/checkout");
    await prisma.routeMetric.create({
      data: {
        projectId: p.id,
        route: "/checkout",
        requests: 4,
        errors5xx: 4,
        minute: new Date(Math.floor((Date.now() - 600 * MIN) / MIN) * MIN),
      },
    });
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBe("verified");
  });

  test("errors on the fixed route after the release aren't counted as traffic", async () => {
    const { p, f } = await deployedFix(env.FIX_VERIFY_MINUTES + 1, "/checkout");
    await prisma.routeMetric.create({
      data: {
        projectId: p.id,
        route: "/checkout",
        requests: 3,
        errors5xx: 3,
        minute: new Date(Math.floor((Date.now() - MIN) / MIN) * MIN),
      },
    });
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBe("verified");
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "fix.verified" } })).message,
    ).toContain("judged on time only");
  });

  test("projects that never send request data are judged on time, and say so", async () => {
    const { f } = await deployedFix(env.FIX_VERIFY_MINUTES + 1, null);
    await verify(f.id);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id: f.id } })).outcome).toBe("verified");
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "fix.verified" } })).message,
    ).toContain("judged on time only");
  });
});
