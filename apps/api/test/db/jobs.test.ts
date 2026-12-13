import { beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import {
  claimNextJob,
  completeJob,
  failJob,
  recoverStaleJobs,
  releaseJobs,
  renewJobLease,
} from "../../src/modules/jobs/queue";
import "../../src/modules/analysis/analysis.jobs";
import "../../src/modules/fixes/fixes.jobs";
import { badRequest, permanent } from "../../src/lib/errors";
import { getJobHandler } from "../../src/modules/jobs/registry";
import { fix, job, jobs, resetDb } from "./harness";

describe.skipIf(!process.env.TEST_DATABASE_URL)("job lease recovery", () => {
  beforeEach(resetDb);
  test("a stopping worker hands back only its own running jobs, without using an attempt", async () => {
    const mine = await job();
    const other = await job();
    await claimNextJob("w1#0");
    await claimNextJob("w2#0");
    const first = await prisma.job.findUniqueOrThrow({ where: { id: mine.id } });
    const [ownId, otherId] = first.lockedBy === "w1#0" ? [mine.id, other.id] : [other.id, mine.id];
    expect(await releaseJobs("w1")).toBe(1);
    expect(await prisma.job.findUniqueOrThrow({ where: { id: ownId } })).toMatchObject({
      status: "queued",
      lockedBy: null,
      attempts: 0,
    });
    expect((await prisma.job.findUniqueOrThrow({ where: { id: otherId } })).status).toBe("running");
  });

  test("only requeues stale jobs with attempts remaining", async () => {
    const running = {
      status: "running" as const,
      lockedAt: new Date(0),
      lockedBy: "gone",
      maxAttempts: 2,
    };
    const exhausted = await job();
    const retry = await job();
    await prisma.job.update({ where: { id: exhausted.id }, data: { ...running, attempts: 2 } });
    await prisma.job.update({ where: { id: retry.id }, data: { ...running, attempts: 1 } });
    expect(await recoverStaleJobs()).toBe(2);
    expect(await prisma.job.findUniqueOrThrow({ where: { id: exhausted.id } })).toMatchObject({
      status: "failed",
      lockedAt: null,
      lockedBy: null,
      lastError: "worker stopped during the job",
    });
    expect(await prisma.job.findUniqueOrThrow({ where: { id: retry.id } })).toMatchObject({
      status: "queued",
      lockedAt: null,
      lockedBy: null,
    });
  });

  test("an error retrying can't fix fails the job at once", async () => {
    await job();
    await job();
    const first = (await claimNextJob("w"))!;
    expect(await failJob(first, permanent(badRequest("not connected")))).toBe(true);
    const second = (await claimNextJob("w"))!;
    expect(await failJob(second, new Error("GitHub timed out"))).toBe(true);
    expect(await prisma.job.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({
      status: "failed",
      attempts: 1,
    });
    expect((await prisma.job.findUniqueOrThrow({ where: { id: second.id } })).status).toBe(
      "queued",
    );
  });

  test("final failure only reports unfinished analysis and PR work", async () => {
    const { id, incidentId } = await fix();
    const where = { id: incidentId };
    await prisma.incident.update({ where, data: { stage: "pr_open" } });
    const failAnalysis = () =>
      getJobHandler("analyze_incident")!.onFinalFailure!({ incidentId }, "timeout");
    const failPr = () =>
      getJobHandler("open_pull_request")!.onFinalFailure!({ fixId: id }, "timeout");
    await failAnalysis();
    await failPr();
    expect(await jobs()).toEqual([]);
    expect(await prisma.activity.count()).toBe(0);
    expect((await prisma.fix.findUniqueOrThrow({ where: { id } })).status).toBe("pr_open");
    expect((await prisma.incident.findUniqueOrThrow({ where })).stage).toBe("pr_open");
    await prisma.incident.update({ where, data: { stage: "analyzing" } });
    await failAnalysis();
    expect((await prisma.incident.findUniqueOrThrow({ where })).stage).toBe("failed");
    await prisma.incident.update({ where, data: { stage: "fixing" } });
    await prisma.fix.update({ where: { id }, data: { status: "ready" } });
    await failPr();
    expect((await prisma.fix.findUniqueOrThrow({ where: { id } })).status).toBe("failed");
    expect((await prisma.incident.findUniqueOrThrow({ where })).stage).toBe("fix_ready");
    expect(await prisma.activity.count()).toBe(2);
    expect(await jobs()).toHaveLength(2);
  });

  for (const result of ["done", "failed"] as const) {
    test(`only the current worker may renew and finish a recovered job (${result})`, async () => {
      const { id } = await job();
      await prisma.job.update({ where: { id }, data: { maxAttempts: 2 } });
      const first = (await claimNextJob("worker-a"))!;
      expect(first.id).toBe(id);
      await prisma.job.update({ where: { id }, data: { lockedAt: new Date(0) } });
      expect(await recoverStaleJobs()).toBe(1);
      const second = (await claimNextJob("worker-b"))!;
      expect(second).toMatchObject({ id, lockedBy: "worker-b", attempts: 2 });
      const read = () => prisma.job.findUniqueOrThrow({ where: { id } });
      const before = await read();
      expect(await completeJob(first)).toBe(false);
      expect(await failJob(first, "stale")).toBe(false);
      expect(await renewJobLease(first)).toBe(false);
      expect(await read()).toEqual(before);
      expect(await renewJobLease(second)).toBe(true);
      expect(result === "done" ? await completeJob(second) : await failJob(second, "current")).toBe(
        true,
      );
      expect(await read()).toMatchObject({
        status: result,
        lockedBy: null,
        lockedAt: null,
        lastError: result === "done" ? null : "current",
      });
    });
  }
});
