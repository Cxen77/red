import { beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { releaseStuckStages, STALE_STAGE_MS } from "../../src/modules/incidents/stage-sweep";
import "../../src/modules/analysis/analysis.jobs";
import "../../src/modules/fixes/fixes.jobs";
import { getJobHandler } from "../../src/modules/jobs/registry";
import { fix, incident, jobs, project, resetDb } from "./harness";

const later = () => new Date(Date.now() + STALE_STAGE_MS + 60_000);
const stageOf = async (id: string) =>
  (await prisma.incident.findUniqueOrThrow({ where: { id } })).stage;

describe.skipIf(!process.env.TEST_DATABASE_URL)("busy stages with nothing running", () => {
  beforeEach(resetDb);

  test("an analysis that never finished is released as failed", async () => {
    const row = await incident(await project(), { stage: "analyzing" });
    expect(await releaseStuckStages(later())).toBe(1);
    expect(await stageOf(row.id)).toBe("failed");
  });

  test("a patch left at reproducing goes back to ready", async () => {
    const row = await incident(await project(), { stage: "reproducing" });
    await fix({ status: "ready", prNumber: null }, row.id);
    await releaseStuckStages(later());
    expect(await stageOf(row.id)).toBe("fix_ready");
  });

  test("an incident with a job still behind it is left alone", async () => {
    const row = await incident(await project(), { stage: "reproducing" });
    const f = await fix({ status: "ready", prNumber: null }, row.id);
    await prisma.job.create({ data: { type: "reproduce_fix", payload: { fixId: f.id } } });
    expect(await releaseStuckStages(later())).toBe(0);
    expect(await stageOf(row.id)).toBe("reproducing");
  });

  test("a recent busy stage is given time", async () => {
    const row = await incident(await project(), { stage: "analyzing" });
    expect(await releaseStuckStages(new Date())).toBe(0);
    expect(await stageOf(row.id)).toBe("analyzing");
  });

  test("an analysis that gives up on a resolved incident tells no one", async () => {
    const row = await incident(await project(), { stage: "analyzing", status: "resolved" });
    await getJobHandler("analyze_incident")!.onFinalFailure!({ incidentId: row.id }, "timeout");
    expect(await stageOf(row.id)).toBe("failed");
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
  });
});
