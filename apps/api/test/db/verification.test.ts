import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { prisma } from "@hotfix/db";
import type { NormalizedEvent } from "@hotfix/shared/logs";
import { fingerprint } from "@hotfix/shared/logs";
import { encryptJson } from "../../src/lib/crypto";
import { fix, incident, jobs, project, resetDb } from "./harness";

const PROD_ERROR = "Cannot read properties of null (reading 'line1')";

function github() {
  return {
    containsCommit: mock(async (_o: string, _r: string, _commit: string, ref: string) =>
      ref.startsWith("bbb"),
    ),
    getPullRequest: mock(async () => ({
      state: "open",
      merged: false,
      draft: false,
      headSha: "A",
      mergeCommitSha: null as string | null,
      mergedAt: null as Date | null,
    })),
    mergePullRequest: mock(async () => ({ merged: true, sha: "merge111" })),
    deleteBranch: mock(async () => {}),
    commitForVercelDeployment: mock(async (): Promise<string | null> => "bbb3333"),
    getBranchSha: mock(async () => "head000"),
    getFile: mock(async () => "const x = a.line1;"),
    downloadTarball: mock(async () => new ArrayBuffer(8)),
  };
}

function event(release: string | null, occurredAt = new Date()): NormalizedEvent {
  return {
    source: "http",
    level: "error",
    errorType: "TypeError",
    message: PROD_ERROR,
    stack: null,
    frames: [],
    environment: "production",
    release,
    service: null,
    url: null,
    occurredAt,
    metadata: {},
  };
}

const MIN = 60_000;

describe.skipIf(!process.env.TEST_DATABASE_URL)("reproduce, recover, hand off", () => {
  let gh: ReturnType<typeof github>;
  let registry: typeof import("../../src/modules/jobs/registry");
  let ingest: typeof import("../../src/modules/ingest/ingest.service");
  let deploys: typeof import("../../src/modules/deploys/deploys.service");
  let fixes: typeof import("../../src/modules/fixes/fixes.service");
  let incidents: typeof import("../../src/modules/incidents/incidents.service");
  let sandbox: typeof import("../../src/modules/sandbox/sandbox.service");
  let notifications: typeof import("../../src/modules/notifications/notifications.service");

  beforeAll(async () => {
    const original = { ...(await import("../../src/modules/github/github.app")) };
    mock.module("../../src/modules/github/github.app", () => ({
      ...original,
      githubForProject: async () => gh,
    }));
    registry = await import("../../src/modules/jobs/registry");
    await import("../../src/modules/fixes/verify");
    await import("../../src/modules/fixes/fixes.jobs");
    await import("../../src/modules/notifications/notifications.jobs");
    ingest = await import("../../src/modules/ingest/ingest.service");
    deploys = await import("../../src/modules/deploys/deploys.service");
    fixes = await import("../../src/modules/fixes/fixes.service");
    incidents = await import("../../src/modules/incidents/incidents.service");
    sandbox = await import("../../src/modules/sandbox/sandbox.service");
    notifications = await import("../../src/modules/notifications/notifications.service");
  });
  beforeEach(async () => {
    gh = github();
    await resetDb();
  });

  const run = (type: string, payload: unknown) =>
    registry.getJobHandler(type)!.run(payload as never);
  const incidentOf = (id: string) => prisma.incident.findUniqueOrThrow({ where: { id } });
  const fixOf = (id: string) => prisma.fix.findUniqueOrThrow({ where: { id } });

  async function mergedFix(autoAnalyze = false) {
    const p = await project(autoAnalyze);
    const row = await incident(p, {
      fingerprint: fingerprint(event(null)),
      errorType: "TypeError",
      message: PROD_ERROR,
    });
    const f = await fix({}, row.id);
    await fixes.mergeFix(f.id, "owner");
    await prisma.job.deleteMany();
    return { p, incidentId: row.id, fixId: f.id };
  }

  test("recovery is confirmed only after a release with the merge commit runs clean", async () => {
    const { p, incidentId, fixId } = await mergedFix();
    expect(await fixOf(fixId)).toMatchObject({ status: "merged", mergeSha: "merge111" });
    expect(await incidentOf(incidentId)).toMatchObject({ status: "open", stage: "merged" });

    // A release from before the merge: no recovery window.
    await deploys.recordReleases(p.id, [{ release: "aaa1111", at: new Date() }]);
    for (const j of await jobs()) await run(j.type, j.payload);
    expect(await fixOf(fixId)).toMatchObject({ deployedAt: null, outcome: null });
    await prisma.job.deleteMany();

    // The release that contains the merge commit starts the window.
    const liveAt = new Date(Date.now() - 61 * MIN);
    await deploys.recordReleases(p.id, [{ release: "bbb2222", at: liveAt }]);
    expect(await jobs()).toEqual([
      { type: "check_fix_deploy", payload: { fixId, release: "bbb2222" } },
    ]);
    await run("check_fix_deploy", { fixId, release: "bbb2222" });
    expect(gh.containsCommit).toHaveBeenLastCalledWith("team", "app", "merge111", "bbb2222");
    expect(await fixOf(fixId)).toMatchObject({ deployedRelease: "bbb2222", deployedAt: liveAt });
    expect((await jobs()).map((j) => j.type)).toContain("verify_fix");

    await run("verify_fix", { fixId });
    expect(await fixOf(fixId)).toMatchObject({ outcome: "verified" });
    expect(await incidentOf(incidentId)).toMatchObject({ status: "resolved", stage: "recovered" });
    expect(await jobs()).toContainEqual({
      type: "notify",
      payload: { incidentId, kind: "verified", fixId },
    });
  });

  test("a PR merged on GitHub before Hotfix synced still meets the release that shipped it", async () => {
    const p = await project();
    const row = await incident(p, { errorType: "TypeError", message: PROD_ERROR });
    const f = await fix({}, row.id);
    const mergedAt = new Date(Date.now() - 30 * MIN);
    const shippedAt = new Date(Date.now() - 20 * MIN);
    await deploys.recordReleases(p.id, [{ release: "bbb2222", at: shippedAt }]);
    await prisma.job.deleteMany();
    gh.getPullRequest.mockImplementation(async () => ({
      state: "closed",
      merged: true,
      draft: false,
      headSha: "A",
      mergeCommitSha: "merge111",
      mergedAt,
    }));
    await fixes.mergeFix(f.id, "owner", { syncOnly: true });
    expect(await fixOf(f.id)).toMatchObject({ status: "merged", mergedAt });
    expect(await jobs()).toContainEqual({
      type: "check_fix_deploy",
      payload: { fixId: f.id, release: "bbb2222" },
    });
  });

  test("a Vercel release is checked once Hotfix finds the commit it was built from", async () => {
    const { p, fixId } = await mergedFix();
    const liveAt = new Date(Date.now() - 61 * MIN);
    await deploys.recordReleases(p.id, [{ release: "dpl_HxWC3Ui", at: liveAt }]);
    expect(await jobs()).toEqual([
      { type: "resolve_release", payload: { projectId: p.id, release: "dpl_HxWC3Ui" } },
    ]);
    await prisma.job.deleteMany();
    await run("resolve_release", { projectId: p.id, release: "dpl_HxWC3Ui" });
    expect(gh.commitForVercelDeployment).toHaveBeenCalledWith("team", "app", "main", "dpl_HxWC3Ui");
    expect(
      await prisma.deploy.findFirst({ where: { projectId: p.id, release: "dpl_HxWC3Ui" } }),
    ).toMatchObject({ sha: "bbb3333" });
    expect(await jobs()).toEqual([
      { type: "check_fix_deploy", payload: { fixId, release: "dpl_HxWC3Ui" } },
    ]);
    await run("check_fix_deploy", { fixId, release: "dpl_HxWC3Ui" });
    expect(await fixOf(fixId)).toMatchObject({
      deployedRelease: "dpl_HxWC3Ui",
      deployedAt: liveAt,
    });
  });

  test("with no newer release the incident stays unconfirmed until a person closes it", async () => {
    const { p, incidentId, fixId } = await mergedFix();
    await run("verify_fix", { fixId });
    // Errors from the old release keep coming in while it's still deployed.
    await ingest.ingestEvents(p, [event("aaa1111")]);
    expect(await fixOf(fixId)).toMatchObject({ outcome: null });
    expect(await incidentOf(incidentId)).toMatchObject({ status: "open", stage: "merged" });
    expect((await jobs()).map((j) => j.type)).not.toContain("analyze_incident");

    await incidents.setIncidentStatus(p.workspaceId, incidentId, "resolved", "owner");
    expect(await incidentOf(incidentId)).toMatchObject({ status: "resolved" });
    // Closes the PagerDuty incident.
    expect(await jobs()).toContainEqual({
      type: "notify",
      payload: { incidentId, kind: "resolved" },
    });
  });

  test("an error from the release with the fix reopens the incident as a recurrence", async () => {
    const { p, incidentId, fixId } = await mergedFix(true);
    const liveAt = new Date(Date.now() - 5 * MIN);
    await deploys.recordReleases(p.id, [
      { release: "aaa1111", at: new Date(Date.now() - 60 * MIN) },
      { release: "bbb2222", at: liveAt },
    ]);
    await run("check_fix_deploy", { fixId, release: "bbb2222" });
    await prisma.job.deleteMany();

    await ingest.ingestEvents(p, [event("aaa1111")]); // old code still rolling out
    expect(await fixOf(fixId)).toMatchObject({ outcome: null });
    await ingest.ingestEvents(p, [event("bbb2222")]);
    expect(await fixOf(fixId)).toMatchObject({ outcome: "recurred" });
    expect(await incidentOf(incidentId)).toMatchObject({ status: "open", stage: "queued" });
    const types = (await jobs()).map(
      (j) => `${j.type}:${(j.payload as { kind?: string }).kind ?? ""}`,
    );
    expect(types).toContain("notify:recurred");
    expect(types).toContain("analyze_incident:");
  });

  test("a recurrence arriving while recovery is confirmed doesn't deadlock", async () => {
    for (let i = 0; i < 20; i++) {
      await resetDb();
      const { p, fixId } = await mergedFix();
      await deploys.recordReleases(p.id, [
        { release: "bbb2222", at: new Date(Date.now() - 61 * MIN) },
      ]);
      await run("check_fix_deploy", { fixId, release: "bbb2222" });
      await prisma.job.deleteMany();
      await Promise.all([run("verify_fix", { fixId }), ingest.ingestEvents(p, [event("bbb2222")])]);
      expect(["verified", "recurred"]).toContain((await fixOf(fixId)).outcome ?? "none");
    }
  }, 60000);

  test("an ignored incident isn't reopened or announced when its error shows up again", async () => {
    const { p, incidentId, fixId } = await mergedFix(true);
    await prisma.incident.update({ where: { id: incidentId }, data: { status: "ignored" } });
    await deploys.recordReleases(p.id, [
      { release: "bbb2222", at: new Date(Date.now() - 30 * MIN) },
    ]);
    await prisma.event.create({
      data: {
        incidentId,
        projectId: p.id,
        source: "http",
        message: PROD_ERROR,
        level: "error",
        release: "bbb2222",
        occurredAt: new Date(),
      },
    });
    await prisma.job.deleteMany();
    await run("check_fix_deploy", { fixId, release: "bbb2222" });
    expect(await fixOf(fixId)).toMatchObject({ outcome: null });
    expect((await incidentOf(incidentId)).status).toBe("ignored");
    const types = (await jobs()).map((j) => j.type);
    expect(types).not.toContain("analyze_incident");
    expect(types).not.toContain("notify");
    // Nor is recovery confirmed later for it.
    expect(types).not.toContain("verify_fix");
    await run("verify_fix", { fixId });
    expect(await fixOf(fixId)).toMatchObject({ outcome: null });
    expect((await jobs()).map((j) => j.type)).not.toContain("notify");
  });

  test("errors that arrived before the deploy check count once the release is confirmed", async () => {
    const { p, fixId } = await mergedFix();
    await deploys.recordReleases(p.id, [
      { release: "bbb2222", at: new Date(Date.now() - 3 * MIN) },
    ]);
    await ingest.ingestEvents(p, [event("bbb2222")]);
    expect(await fixOf(fixId)).toMatchObject({ outcome: null });
    await run("check_fix_deploy", { fixId, release: "bbb2222" });
    expect(await fixOf(fixId)).toMatchObject({ outcome: "recurred" });
    expect((await jobs()).map((j) => j.type)).not.toContain("verify_fix");
  });

  test("merge with CI missing follows the project's policy", async () => {
    const p = await project();
    const row = await incident(p);
    const f = await fix({ ciStatus: "none" }, row.id);
    await expect(fixes.mergeFix(f.id, "owner")).rejects.toThrow("requires passing CI before merge");
    expect(gh.mergePullRequest).not.toHaveBeenCalled();
    await prisma.project.update({ where: { id: p.id }, data: { requireCi: false } });
    await fixes.mergeFix(f.id, "owner");
    expect(gh.mergePullRequest).toHaveBeenCalledTimes(1);
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "pr.merged" } })).message,
    ).toContain("without CI results");
  });

  describe("reproduction before a PR", () => {
    afterAll(() => sandbox.setSandboxRunnerFactory(async () => null));

    async function readyFix(autoOpen: boolean) {
      const p = await prisma.project.update({
        where: { id: (await project()).id },
        data: { checkInstall: "npm ci", checkTest: "vitest run {files}" },
      });
      const row = await incident(p, {
        errorType: "TypeError",
        message: PROD_ERROR,
        stage: "reproducing",
      });
      await prisma.event.create({
        data: {
          incidentId: row.id,
          projectId: p.id,
          level: "error",
          source: "http",
          message: PROD_ERROR,
          errorType: "TypeError",
          release: "abc1234",
          occurredAt: new Date(),
        },
      });
      return fix(
        {
          status: "ready",
          prNumber: null,
          headSha: null,
          ciStatus: null,
          ciSha: null,
          autoOpen,
          testPath: "src/checkout.legacy.test.ts",
          testContent: "test()",
          edits: [{ path: "src/checkout.ts", search: "a.line1", replace: "a?.line1" }],
        },
        row.id,
      );
    }

    const runner = (reproduces: boolean) => async () => ({
      name: "Fake",
      run: async (input: { overlay?: { path: string }[]; testRuns?: number }) => {
        const patched = input.overlay?.some((f) => f.path === "src/checkout.ts");
        const fails = reproduces && !patched;
        return {
          status: fails ? ("failed" as const) : ("passed" as const),
          durationMs: 1,
          steps: Array.from({ length: input.testRuns ?? 1 }, () => ({
            name: "test" as const,
            command: "vitest",
            exitCode: fails ? 1 : 0,
            output: fails ? `TypeError: ${PROD_ERROR}` : "1 passed",
            ms: 1,
          })),
        };
      },
    });

    test("reproduced and fixed: the PR opens", async () => {
      sandbox.setSandboxRunnerFactory(runner(true));
      const f = await readyFix(true);
      await run("reproduce_fix", { fixId: f.id });
      expect((await fixOf(f.id)).reproduction).toMatchObject({
        status: "reproduced",
        revision: "abc1234",
        revisionSource: "release",
      });
      expect(await incidentOf(f.incidentId)).toMatchObject({ stage: "fixing" });
      expect(await jobs()).toEqual([{ type: "open_pull_request", payload: { fixId: f.id } }]);
    });

    test("not reproduced: no PR even with auto-open on, a handoff instead", async () => {
      sandbox.setSandboxRunnerFactory(runner(false));
      const f = await readyFix(true);
      await run("reproduce_fix", { fixId: f.id });
      expect((await fixOf(f.id)).reproduction).toMatchObject({ status: "not_reproduced" });
      expect(await incidentOf(f.incidentId)).toMatchObject({ stage: "fix_ready" });
      expect(await jobs()).toEqual([
        {
          type: "notify",
          payload: {
            incidentId: f.incidentId,
            kind: "handoff",
            fixId: f.id,
            reason: "not_reproduced",
          },
        },
      ]);
    });

    test("resolved while reproducing: the result is kept, no PR, nothing sent", async () => {
      sandbox.setSandboxRunnerFactory(runner(true));
      const f = await readyFix(true);
      await prisma.incident.update({ where: { id: f.incidentId }, data: { status: "resolved" } });
      await run("reproduce_fix", { fixId: f.id });
      expect((await fixOf(f.id)).reproduction).toMatchObject({ status: "reproduced" });
      // Not left at "reproducing": reopening it shows a patch ready to open.
      expect(await incidentOf(f.incidentId)).toMatchObject({
        status: "resolved",
        stage: "fix_ready",
      });
      expect(await jobs()).toEqual([]);
    });

    test("a queued PR isn't opened once the incident is resolved", async () => {
      const f = await readyFix(true);
      await prisma.incident.update({
        where: { id: f.incidentId },
        data: { status: "resolved", stage: "fixing" },
      });
      await fixes.openPullRequest(f.id);
      expect((await fixOf(f.id)).status).toBe("ready");
      expect((await incidentOf(f.incidentId)).stage).toBe("fix_ready");
    });

    test("asking for the PR of a resolved incident reopens it", async () => {
      const f = await readyFix(false);
      const row = await prisma.incident.update({
        where: { id: f.incidentId },
        data: { status: "resolved", stage: "fix_ready" },
      });
      await fixes.requestOpenPullRequest(row.workspaceId, row.id, "me");
      expect(await incidentOf(row.id)).toMatchObject({ status: "open", stage: "fixing" });
      expect(await jobs()).toContainEqual({ type: "open_pull_request", payload: { fixId: f.id } });
    });

    test("no sandbox: skipped, said so, and no auto-open", async () => {
      sandbox.setSandboxRunnerFactory(async () => null);
      const f = await readyFix(true);
      await run("reproduce_fix", { fixId: f.id });
      expect((await fixOf(f.id)).reproduction).toMatchObject({
        status: "no_sandbox",
        summary: "Original failure not reproduced (no sandbox configured)",
      });
      expect((await jobs()).map((j) => j.type)).toEqual(["notify"]);
    });
  });

  test("a failed destination is retried on its own; the others aren't sent it again", async () => {
    let flakyCalls = 0;
    let goodCalls = 0;
    let flakyUp = false;
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        if (new URL(req.url).pathname === "/good") {
          goodCalls++;
          return new Response("ok");
        }
        flakyCalls++;
        return new Response("down", { status: flakyUp ? 200 : 503 });
      },
    });
    try {
      const p = await project();
      const row = await incident(p);
      const channel = (name: string, path: string) =>
        prisma.notificationChannel.create({
          data: {
            workspaceId: p.workspaceId,
            type: "webhook",
            name,
            configEnc: encryptJson({ url: `http://localhost:${server.port}${path}` }),
            callbackSecret: crypto.randomUUID(),
          },
        });
      await channel("good", "/good");
      const flaky = await channel("flaky", "/flaky");

      await notifications.notifyIncident(row.id, "handoff", undefined, { reason: "not_code" });
      expect([goodCalls, flakyCalls]).toEqual([1, 1]);
      const retry = {
        incidentId: row.id,
        kind: "handoff",
        reason: "not_code",
        channelId: flaky.id,
      };
      expect(await jobs()).toEqual([{ type: "notify_channel", payload: retry }]);
      const job = await prisma.job.findFirstOrThrow({ where: { type: "notify_channel" } });
      expect(job.maxAttempts).toBe(5);
      expect(job.runAt.getTime()).toBeGreaterThan(Date.now() + 20_000);

      await expect(run("notify_channel", retry)).rejects.toThrow("flaky");
      flakyUp = true;
      await run("notify_channel", retry);
      expect([goodCalls, flakyCalls]).toEqual([1, 3]);
      expect(await prisma.notification.count({ where: { channelId: flaky.id, error: null } })).toBe(
        1,
      );
    } finally {
      server.stop(true);
    }
  });
});
