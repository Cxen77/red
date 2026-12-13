import { beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { fingerprint, type NormalizedEvent } from "@hotfix/shared/logs";
import { env } from "../../src/config/env";
import "../../src/modules/fixes/verify";
import { ingestEvents } from "../../src/modules/ingest/ingest.service";
import { getJobHandler } from "../../src/modules/jobs/registry";
import { fix, incident, jobs, project, race, resetDb } from "./harness";

function errorEvent(): NormalizedEvent {
  return {
    source: "http",
    level: "error",
    errorType: null,
    message: "lost connection",
    stack: null,
    frames: [],
    environment: null,
    release: null,
    service: null,
    url: null,
    occurredAt: new Date(),
    metadata: {},
  };
}

async function resolved(autoAnalyze = false) {
  const p = await project(autoAnalyze);
  const event = errorEvent();
  const row = await incident(p, {
    fingerprint: fingerprint(event),
    status: "resolved",
    resolvedAt: new Date(),
  });
  return { p, event, row };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("recurring incidents", () => {
  beforeEach(resetDb);
  test("a Connect sample stays separate from a matching real error", async () => {
    const p = await project();
    const event = errorEvent();
    const tagged = { ...event, metadata: { sample: true, hotfixSample: true } };
    const real = await ingestEvents(p, [event, tagged]);
    expect(real.incidents).toHaveLength(1);
    expect(
      (await prisma.incident.findUniqueOrThrow({ where: { id: real.incidents[0]!.id } }))
        .fingerprint,
    ).toBe(fingerprint(event));
    const result = await ingestEvents(p, [event, event], { sample: true });
    expect(result.incidents).toHaveLength(1);
    const incidentId = result.incidents[0]!.id;
    expect(
      (await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).fingerprint,
    ).toBe(`sample:${fingerprint(event)}`);
    expect(await prisma.event.count({ where: { incidentId } })).toBe(2);
    expect(
      await prisma.activity.count({
        where: { incidentId, message: { startsWith: "Sample error sent from Connect" } },
      }),
    ).toBe(1);
  });

  test("a rejected analysis job rolls back the incident and event", async () => {
    const p = await project(true);
    await prisma.$executeRaw`ALTER TABLE "Job" ADD CONSTRAINT reject_analysis CHECK (type <> 'analyze_incident')`;
    try {
      await expect(ingestEvents(p, [errorEvent()])).rejects.toThrow();
      expect(await prisma.incident.count()).toBe(0);
      expect(await prisma.event.count()).toBe(0);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "Job" DROP CONSTRAINT reject_analysis`;
    }
  });

  for (const autoAnalyze of [true, false]) {
    race(`concurrent regression creates one job with autoAnalyze=${autoAnalyze}`, async () => {
      const { p, event, row } = await resolved(autoAnalyze);
      await Promise.all([ingestEvents(p, [{ ...event }]), ingestEvents(p, [{ ...event }])]);
      const incidentId = row.id;
      expect(await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).toMatchObject({
        status: "open",
        occurrences: row.occurrences + 2,
        resolvedAt: null,
      });
      expect(await prisma.event.count({ where: { incidentId } })).toBe(2);
      expect(
        await prisma.activity.count({ where: { incidentId, type: "incident.regressed" } }),
      ).toBe(1);
      expect(await jobs()).toEqual([
        autoAnalyze
          ? { type: "analyze_incident", payload: { incidentId } }
          : { type: "notify", payload: { incidentId, kind: "regressed" } },
      ]);
    });
  }

  race("verification and recurrence publish a single outcome", async (i) => {
    const { p, event, row } = await resolved();
    const mergedAt = new Date(event.occurredAt.getTime() - (env.FIX_GRACE_MINUTES + 1) * 60000);
    const merged = await fix({ status: "merged", mergedAt }, row.id);
    const verify = () => getJobHandler("verify_fix")!.run({ fixId: merged.id });
    const ingest = () => ingestEvents(p, [event]);
    await Promise.all(i % 2 ? [verify(), ingest()] : [ingest(), verify()]);
    const { outcome, outcomeAt } = await prisma.fix.findUniqueOrThrow({ where: { id: merged.id } });
    expect(outcome).toMatch(/^(verified|recurred)$/);
    expect(outcomeAt).toBeInstanceOf(Date);
    const incidentId = row.id;
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).toMatchObject({
      status: "open",
      occurrences: 2,
    });
    expect(await prisma.activity.count({ where: { incidentId, type: "incident.regressed" } })).toBe(
      outcome === "verified" ? 1 : 0,
    );
    const queued = await jobs();
    const expected = [{ type: "notify", payload: { incidentId, kind: outcome } }];
    if (outcome === "verified")
      expected.push({ type: "notify", payload: { incidentId, kind: "regressed" } });
    expect(queued).toHaveLength(expected.length);
    expect(queued).toEqual(expect.arrayContaining(expected));
  });

  test("a grace period event is recorded without reopening the incident", async () => {
    const { p, event, row } = await resolved();
    const merged = await fix({ status: "merged", mergedAt: event.occurredAt }, row.id);
    await ingestEvents(p, [event]);
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: "resolved",
      occurrences: 2,
    });
    expect(await prisma.event.count({ where: { incidentId: row.id } })).toBe(1);
    expect(await prisma.fix.findUniqueOrThrow({ where: { id: merged.id } })).toMatchObject({
      outcome: null,
    });
    expect(await jobs()).toEqual([]);
  });
});
