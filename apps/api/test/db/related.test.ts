import { beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { borrowedFrames, relatedIncidents } from "../../src/modules/incidents/related";
import { incident, project, resetDb } from "./harness";

const HOUR = 3600_000;

describe.skipIf(!process.env.TEST_DATABASE_URL)("incidents on the same route", () => {
  beforeEach(resetDb);

  test("a spike links to the errors on its route around the same time, and back", async () => {
    const p = await project();
    const now = Date.now();
    const at = (h: number) => new Date(now + h * HOUR);
    const spike = await incident(p, {
      seq: 1,
      fingerprint: "spike:/checkout",
      kind: "spike",
      route: "/checkout",
      firstSeenAt: at(0),
      lastSeenAt: at(0.2),
    });
    const errors = await incident(p, {
      seq: 2,
      fingerprint: "timeout",
      route: "/checkout",
      firstSeenAt: at(-0.1),
      lastSeenAt: at(0.1),
    });
    await prisma.event.create({
      data: {
        incidentId: errors.id,
        projectId: p.id,
        level: "error",
        source: "http",
        message: "Payment provider timed out after 3000ms",
        frames: [{ file: "src/payments/client.ts", line: 48, inApp: true }],
        occurredAt: at(0),
      },
    });
    await incident(p, {
      seq: 3,
      fingerprint: "other",
      route: "/orders",
      firstSeenAt: at(0),
      lastSeenAt: at(0),
    });
    await incident(p, {
      seq: 4,
      fingerprint: "old",
      route: "/checkout",
      firstSeenAt: at(-30),
      lastSeenAt: at(-29),
    });
    await incident(p, {
      seq: 5,
      fingerprint: "muted",
      route: "/checkout",
      status: "ignored",
      firstSeenAt: at(0),
      lastSeenAt: at(0),
    });

    const forSpike = await relatedIncidents(spike);
    expect(forSpike.map((r) => r.id)).toEqual([errors.id]);
    expect(borrowedFrames(forSpike)).toEqual([
      { file: "src/payments/client.ts", line: 48, inApp: true },
    ]);
    expect((await relatedIncidents(errors)).map((r) => r.id)).toEqual([spike.id]);
    expect(await relatedIncidents({ ...spike, route: null })).toEqual([]);
  });
});
