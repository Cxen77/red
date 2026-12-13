import type { Prisma } from "@hotfix/db";
import { prisma } from "@hotfix/db";
import { logActivity } from "../activity/activity.service";
import { enqueue } from "../jobs/queue";
import { registerJobHandler } from "../jobs/registry";
import { reproduceFix, reproductionSummary } from "../sandbox/reproduce";
import { failCiWatch, watchCi } from "./ci";
import { mergeFix, openPullRequest } from "./fixes.service";

registerJobHandler("open_pull_request", {
  run: ({ fixId }) => openPullRequest(fixId),
  async onFinalFailure({ fixId }, error) {
    const message = (error as Error)?.message ?? String(error);
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.fix.updateMany({
        where: { id: fixId, status: "ready", incident: { stage: "fixing" } },
        data: { status: "failed", error: message },
      });
      if (count !== 1) return;
      const { incidentId } = await tx.fix.findUniqueOrThrow({
        where: { id: fixId },
        select: { incidentId: true },
      });
      const incident = await tx.incident.updateMany({
        where: { id: incidentId, stage: "fixing" },
        data: { stage: "fix_ready" },
      });
      if (incident.count !== 1) return;
      await logActivity(incidentId, "pr.failed", `Could not open a pull request: ${message}`, {
        db: tx,
      });
      if (await tx.incident.count({ where: { id: incidentId, status: "open" } }))
        await enqueue("notify", { incidentId, kind: "diagnosed" }, { db: tx });
    });
  },
});

registerJobHandler("merge_pull_request", {
  run: async ({ fixId, actor }) => {
    await mergeFix(fixId, actor ?? "Hotfix", { via: "hotfix" });
  },
});

registerJobHandler("watch_ci", {
  run: ({ fixId, headSha }) => watchCi(fixId, headSha),
  onFinalFailure: ({ fixId, headSha }, error) => failCiWatch(fixId, headSha, error),
});

registerJobHandler("reproduce_fix", {
  run: ({ fixId }) => reproduceFix(fixId),
  async onFinalFailure({ fixId }, error) {
    const detail = (error as Error)?.message ?? String(error);
    await prisma.$transaction(async (tx) => {
      const fix = await tx.fix.findUnique({ where: { id: fixId } });
      if (fix?.status !== "ready" || fix.reproduction) return;
      const reproduction = {
        status: "error",
        summary: reproductionSummary(
          { status: "error", revision: null, testPath: fix.testPath },
          detail,
        ),
        revision: null,
        revisionSource: null,
        testPath: fix.testPath,
        runner: null,
        before: null,
        after: null,
        at: new Date().toISOString(),
      };
      await tx.fix.update({
        where: { id: fixId },
        data: { reproduction: reproduction as unknown as Prisma.InputJsonValue },
      });
      await tx.incident.updateMany({
        where: { id: fix.incidentId, stage: "reproducing" },
        data: { stage: "fix_ready" },
      });
      await logActivity(fix.incidentId, "fix.not_reproduced", reproduction.summary, { db: tx });
      if (await tx.incident.count({ where: { id: fix.incidentId, status: "open" } }))
        await enqueue(
          "notify",
          { incidentId: fix.incidentId, kind: "handoff", fixId, reason: "not_reproduced" },
          { db: tx },
        );
    });
  },
});
