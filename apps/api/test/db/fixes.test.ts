import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { formatShortId } from "@hotfix/shared";
import { fix, jobs, race, resetDb } from "./harness";

function github() {
  let closed = false;
  const pr = { merged: false, headSha: "A", draft: false };
  return {
    pr,
    getPullRequest: mock(async () => ({ ...pr, state: closed ? "closed" : "open" })),
    mergePullRequest: mock(async () => ({ merged: true })),
    closePullRequest: mock(async () => {
      closed = true;
    }),
    deleteBranch: mock(async () => {}),
    markReadyForReview: mock(async () => {}),
    listChecks: mock(async (): Promise<unknown[]> => []),
    getBranchSha: mock(async () => "base"),
    getFile: mock(async () => "before"),
    commitFiles: mock(async (_opts: unknown) => "B"),
    openPullRequest: mock(async (_opts: unknown) => ({
      number: 1,
      url: "https://example.test/pull/1",
    })),
  };
}

function gate() {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  return {
    entered: entered.promise,
    release: release.resolve,
    async wait() {
      entered.resolve();
      await release.promise;
    },
  };
}

const current = (id: string) => prisma.fix.findUniqueOrThrow({ where: { id } });
const cleared = { actionClaim: null, actionClaimAt: null };
describe.skipIf(!process.env.TEST_DATABASE_URL)("fix transitions", () => {
  let gh: ReturnType<typeof github>;
  let service: typeof import("../../src/modules/fixes/fixes.service");
  let ci: typeof import("../../src/modules/fixes/ci");
  let prSync: typeof import("../../src/modules/fixes/pr-sync");
  beforeAll(async () => {
    const original = { ...(await import("../../src/modules/github/github.app")) };
    mock.module("../../src/modules/github/github.app", () => ({
      ...original,
      githubForProject: async () => gh,
    }));
    service = await import("../../src/modules/fixes/fixes.service");
    ci = await import("../../src/modules/fixes/ci");
    prSync = await import("../../src/modules/fixes/pr-sync");
  });
  beforeEach(async () => {
    gh = github();
    await resetDb();
  });

  async function expectMerged(id: string, incidentId: string) {
    expect(await current(id)).toMatchObject({ status: "merged", ...cleared });
    // A merge isn't recovery: the incident stays open until a release with the fix runs clean.
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).toMatchObject({
      status: "open",
      stage: "merged",
      resolvedAt: null,
    });
    expect(await jobs()).toEqual([
      { type: "notify", payload: { incidentId, kind: "merged", fixId: id } },
    ]);
  }

  test("opening a PR starts CI on the committed SHA and blocks merge", async () => {
    const { id } = await fix({
      status: "ready",
      edits: [{ path: "file.ts", search: "before", replace: "after" }],
    });
    await service.openPullRequest(id);
    expect(await current(id)).toMatchObject({
      status: "pr_open",
      headSha: "B",
      ciStatus: "pending",
      ciSha: null,
    });
    expect(await jobs()).toEqual([{ type: "watch_ci", payload: { fixId: id, headSha: "B" } }]);
    await expect(service.mergeFix(id, "owner")).rejects.toThrow("CI is still running");
    expect(gh.mergePullRequest).not.toHaveBeenCalled();
  });

  test("a regression test whose path was taken ships under another test name", async () => {
    const { id, incidentId } = await fix({
      status: "ready",
      edits: [{ path: "file.ts", search: "before", replace: "after" }],
      testPath: "src/cart.test.ts",
      testContent: "test()",
      reproduction: { status: "reproduced", summary: "Reproduced" },
    });
    const { seq } = await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } });
    gh.getFile.mockImplementation(async (...args: unknown[]) =>
      args[2] === "file.ts" || args[2] === "src/cart.test.ts" ? "before" : (null as never),
    );
    await service.openPullRequest(id);
    const alt = service.alternateTestPath("src/cart.test.ts", formatShortId(seq));
    expect(gh.commitFiles.mock.calls[0]![0]).toMatchObject({
      files: [
        { path: "file.ts", content: "after" },
        { path: alt, content: "test()" },
      ],
    });
    expect(await current(id)).toMatchObject({
      testPath: alt,
      reproduction: { status: "reproduced" },
    });
    expect(gh.openPullRequest.mock.calls[0]![0]).toMatchObject({ labels: ["hotfix"] });
  });

  test("changed PR head requires fresh checks and releases the claim", async () => {
    const { id, incidentId } = await fix();
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    gh.pr.headSha = "B";
    await expect(service.mergeFix(id, "owner")).rejects.toThrow(/^PR #1 changed since CI/);
    expect(await prisma.activity.count({ where: { type: "pr.merge_blocked" } })).toBe(1);
    expect(await current(id)).toMatchObject({
      headSha: "B",
      ciStatus: "pending",
      ciSha: null,
      ...cleared,
    });
    expect(await jobs()).toEqual([{ type: "watch_ci", payload: { fixId: id, headSha: "B" } }]);
    expect(gh.mergePullRequest).not.toHaveBeenCalled();
  });

  test("a closed PR blocks the merge while a GitHub error records a failure", async () => {
    const { id } = await fix();
    gh.getPullRequest.mockResolvedValueOnce({ ...gh.pr, state: "closed" });
    await expect(service.mergeFix(id, "owner")).rejects.toThrow(/^PR #1 was closed on GitHub$/);
    gh.mergePullRequest.mockRejectedValueOnce(
      Object.assign(new Error("Conflict"), { status: 409 }),
    );
    await expect(service.mergeFix(id, "owner")).rejects.toThrow(
      /^Couldn't merge PR #1: GitHub refused/,
    );
    expect(await prisma.activity.count({ where: { type: "pr.merge_blocked" } })).toBe(1);
    expect(await prisma.activity.count({ where: { type: "pr.failed" } })).toBe(1);
  });

  test("syncing an open pull request never merges it when CI has since passed", async () => {
    const { id } = await fix();
    await service.mergeFix(id, "owner", { syncOnly: true });
    expect(gh.mergePullRequest).not.toHaveBeenCalled();
    expect(await current(id)).toMatchObject({ status: "pr_open", ...cleared });
    expect(await jobs()).toEqual([]);
  });

  for (const sha of ["A", null]) {
    test(`merge uses the recorded CI SHA (${sha})`, async () => {
      const { id, incidentId } = await fix({ ciSha: sha, ciStatus: sha ? "passed" : null });
      if (!sha) await prisma.project.updateMany({ data: { requireCi: false } }); // legacy fix, no CI
      await service.mergeFix(id, "owner");
      expect(gh.mergePullRequest).toHaveBeenCalledTimes(1);
      expect(gh.mergePullRequest).toHaveBeenCalledWith(
        "team",
        "app",
        1,
        expect.any(String),
        sha ?? undefined,
      );
      await expectMerged(id, incidentId);
    });
  }

  test("unreadable checks block merge and preserve the permissions hint", async () => {
    const { id, incidentId } = await fix({ ciStatus: "pending", ciSha: null });
    const { workspaceId } = await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const { actionUrl, executeAction } = await import("../../src/modules/actions/actions.service");
    const token = actionUrl("merge", workspaceId, incidentId, id).split("/").pop()!;
    gh.listChecks.mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }));
    await ci.watchCi(id, "A");
    expect(await current(id)).toMatchObject({
      ciStatus: "unknown",
      ciSummary: expect.stringContaining("permissions"),
    });
    gh.pr.headSha = "B";
    await expect(executeAction(token)).rejects.toThrow("Checking CI again");
    expect(await current(id)).toMatchObject({
      ciStatus: "pending",
      ciSha: null,
      headSha: "B",
      ...cleared,
    });
    expect(await jobs()).toContainEqual({ type: "watch_ci", payload: { fixId: id, headSha: "B" } });
    expect(gh.mergePullRequest).not.toHaveBeenCalled();
  });

  race("stale watchers cannot finish CI after a repair", async () => {
    gh = github();
    const { id } = await fix({ ciStatus: "pending", ciSha: null });
    await ci.watchCi(id, "older");
    expect(gh.listChecks).not.toHaveBeenCalled();
    const barrier = gate();
    gh.listChecks.mockImplementationOnce(async () => {
      await barrier.wait();
      throw Object.assign(new Error("Checks unavailable"), { status: 403 });
    });
    const watcher = ci.watchCi(id, "A");
    await barrier.entered;
    const repaired = await prisma.fix.update({ where: { id }, data: { headSha: "B" } });
    barrier.release();
    await watcher;
    expect(await current(id)).toEqual(repaired);
    expect(await jobs()).toEqual([]);
    expect(await prisma.activity.count()).toBe(0);
  });

  race("merge and dismissal exclude each other while GitHub is in flight", async (i) => {
    gh = github();
    const { id } = await fix();
    const merging = i % 2 === 0;
    const barrier = gate();
    gh.getPullRequest.mockImplementationOnce(async () => {
      await barrier.wait();
      return { ...gh.pr, state: "open" };
    });
    const winner = merging ? service.mergeFix : service.dismissFix;
    const loser = merging ? service.dismissFix : service.mergeFix;
    const running = winner(id, "first");
    await barrier.entered;
    try {
      await expect(loser(id, "second")).rejects.toThrow("in progress");
    } finally {
      barrier.release();
      await running;
    }
    expect(await current(id)).toMatchObject({ status: merging ? "merged" : "closed", ...cleared });
    expect(gh.mergePullRequest).toHaveBeenCalledTimes(merging ? 1 : 0);
    expect(gh.closePullRequest).toHaveBeenCalledTimes(merging ? 0 : 1);
  });

  for (const status of ["merged", "closed", "dismissed"] as const) {
    test(`dismiss preserves a ${status} fix and incident`, async () => {
      const row = await fix({ status });
      const where = { id: row.incidentId };
      const before = await prisma.incident.findUniqueOrThrow({ where });
      const action = service.dismissFix(row.id, "owner");
      if (status === "merged") await expect(action).rejects.toThrow("already merged");
      else await action;
      expect(await current(row.id)).toEqual(row);
      expect(await prisma.incident.findUniqueOrThrow({ where })).toEqual(before);
      expect(gh.getPullRequest).not.toHaveBeenCalled();
    });
  }

  for (const ciStatus of ["unknown", "failed", "pending", "passed"]) {
    test(`a remote merge finalizes exactly once with CI ${ciStatus}`, async () => {
      const { id, incidentId } = await fix({ ciStatus });
      gh.pr.merged = true;
      await service.mergeFix(id, "owner");
      await service.mergeFix(id, "owner");
      await expectMerged(id, incidentId);
      expect(gh.mergePullRequest).not.toHaveBeenCalled();
    });
  }

  test("exhausted CI reports unreadable results only for the pending head", async () => {
    const { id, incidentId } = await fix({ ciStatus: "pending", ciSha: null });
    // While CI runs, the incident waits on this PR.
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    await ci.failCiWatch(id, "older", "timeout");
    expect(await jobs()).toEqual([]);
    await ci.failCiWatch(id, "A", "timeout");
    await ci.failCiWatch(id, "A", "later");
    expect(await current(id)).toMatchObject({
      ciStatus: "unknown",
      ciSummary: "Hotfix couldn't read the CI results: timeout",
    });
    expect(await stageOf(incidentId)).toBe("pr_open");
    expect(await jobs()).toEqual([
      { type: "notify", payload: { incidentId, fixId: id, kind: "pr_opened" } },
    ]);
  });

  race("expired merge claim cannot finalize after takeover", async () => {
    gh = github();
    const { id, incidentId } = await fix();
    const barrier = gate();
    gh.pr.merged = true;
    gh.getPullRequest.mockImplementationOnce(async () => {
      await barrier.wait();
      return { ...gh.pr, state: "closed" };
    });
    const first = service.mergeFix(id, "first");
    await barrier.entered;
    await prisma.fix.update({
      where: { id },
      data: { actionClaimAt: new Date(Date.now() - 121000) },
    });
    await service.mergeFix(id, "second");
    const before = await current(id);
    barrier.release();
    await expect(first).rejects.toThrow("in progress");
    expect(await current(id)).toEqual(before);
    await expectMerged(id, incidentId);
    expect(await prisma.activity.count({ where: { type: "pr.merged" } })).toBe(1);
  });
  test("a PR merged on GitHub is recorded without anyone clicking", async () => {
    const { id, incidentId } = await fix();
    gh.pr.merged = true;
    await prSync.syncOpenPullRequests();
    expect(gh.mergePullRequest).not.toHaveBeenCalled();
    await expectMerged(id, incidentId);
    expect((await prisma.activity.findFirstOrThrow({ where: { type: "pr.merged" } })).actor).toBe(
      "GitHub",
    );
  });

  test("a PR closed on GitHub stops offering merge", async () => {
    const { id, incidentId } = await fix();
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    await gh.closePullRequest();
    await prSync.syncOpenPullRequests();
    expect(await current(id)).toMatchObject({ status: "closed" });
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "diagnosed",
    );
    expect(await prisma.activity.count({ where: { type: "pr.closed" } })).toBe(1);
    expect(gh.deleteBranch).not.toHaveBeenCalled();
  });

  test("a PR that keeps failing moves to the back instead of blocking the rest", async () => {
    const broken = await fix();
    const healthy = await fix({ prNumber: 2 });
    await prisma.fix.update({ where: { id: broken.id }, data: { updatedAt: new Date(0) } });
    gh.getPullRequest.mockImplementation(async (...args: unknown[]) => {
      if (args[2] === 1) throw new Error("Not Found");
      return { ...gh.pr, merged: true, state: "closed" };
    });
    const before = Date.now();
    await prSync.syncOpenPullRequests();
    expect((await current(healthy.id)).status).toBe("merged");
    expect((await current(broken.id)).updatedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(await prisma.activity.count({ where: { type: "pr.failed" } })).toBe(0);
  });

  test("an abandoned claim doesn't stop the sync", async () => {
    const { id, incidentId } = await fix({
      actionClaim: "merge",
      actionClaimAt: new Date(Date.now() - 121_000),
    });
    gh.pr.merged = true;
    await prSync.syncOpenPullRequests();
    await expectMerged(id, incidentId);
  });

  test("closing an old PR leaves an incident that moved on alone", async () => {
    const { id, incidentId } = await fix();
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "reproducing" } });
    await gh.closePullRequest();
    await prSync.syncOpenPullRequests();
    expect((await current(id)).status).toBe("closed");
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "reproducing",
    );
  });

  test("closing an old PR keeps the incident on the newer open PR", async () => {
    const old = await fix();
    const incidentId = old.incidentId;
    await fix({ prNumber: 2 }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    gh.getPullRequest.mockImplementation(async (...args: unknown[]) => ({
      ...gh.pr,
      state: args[2] === 1 ? "closed" : "open",
    }));
    await prSync.syncOpenPullRequests();
    expect((await current(old.id)).status).toBe("closed");
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "pr_open",
    );
  });

  test("dismissing an old PR keeps the incident on the newer open PR", async () => {
    const old = await fix();
    const incidentId = old.incidentId;
    await fix({ prNumber: 2 }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    await service.dismissFix(old.id, "me");
    expect((await current(old.id)).status).toBe("closed");
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "pr_open",
    );
  });

  race("closing an incident's last two PRs at once still resets it", async () => {
    gh = github();
    const first = await fix();
    const incidentId = first.incidentId;
    const second = await fix({ prNumber: 2 }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    gh.getPullRequest.mockImplementation(async () => ({ ...gh.pr, state: "closed" }));
    await Promise.all([prSync.syncPullRequest(first.id), prSync.syncPullRequest(second.id)]);
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "diagnosed",
    );
  });

  test("dismissing an old PR doesn't undo a newer merge", async () => {
    const old = await fix();
    const incidentId = old.incidentId;
    await fix({ prNumber: 2, status: "merged" }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "merged" } });
    await service.dismissFix(old.id, "me");
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "merged",
    );
  });

  test("dismissing a new patch puts the incident back on the PR still open", async () => {
    const open = await fix();
    const incidentId = open.incidentId;
    const ready = await fix({ status: "ready", prNumber: null }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "fix_ready" } });
    await service.dismissFix(ready.id, "me");
    expect((await current(ready.id)).status).toBe("dismissed");
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).stage).toBe(
      "pr_open",
    );
  });

  const stageOf = async (id: string) =>
    (await prisma.incident.findUniqueOrThrow({ where: { id } })).stage;

  test("dismissing an old PR keeps the incident on a newer PR whose CI failed", async () => {
    const old = await fix();
    const incidentId = old.incidentId;
    await fix({ prNumber: 2, ciStatus: "failed" }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "needs_human" } });
    await service.dismissFix(old.id, "me");
    expect(await stageOf(incidentId)).toBe("needs_human");
  });

  test("dismissing the PR whose CI failed puts the incident on the healthy one", async () => {
    const failed = await fix({ ciStatus: "failed" });
    const incidentId = failed.incidentId;
    await fix({ prNumber: 2 }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "needs_human" } });
    await service.dismissFix(failed.id, "me");
    expect(await stageOf(incidentId)).toBe("pr_open");
  });

  test("a PR whose CI failed, closed on GitHub, puts the incident back to diagnosed", async () => {
    const { id, incidentId } = await fix({ ciStatus: "failed" });
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "needs_human" } });
    await gh.closePullRequest();
    await prSync.syncOpenPullRequests();
    expect((await current(id)).status).toBe("closed");
    expect(await stageOf(incidentId)).toBe("diagnosed");
  });

  test("an older PR whose CI failed doesn't outrank the newest open PR", async () => {
    const failedOld = await fix({ ciStatus: "failed", createdAt: new Date(1000) });
    const incidentId = failedOld.incidentId;
    await fix({ prNumber: 2, createdAt: new Date(2000) }, incidentId);
    const third = await fix(
      { status: "ready", prNumber: null, createdAt: new Date(3000) },
      incidentId,
    );
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "fix_ready" } });
    await service.dismissFix(third.id, "me");
    expect(await stageOf(incidentId)).toBe("pr_open");
  });

  test("two PRs created in the same millisecond settle the same way every time", async () => {
    const at = new Date(1000);
    for (let i = 0; i < 5; i++) {
      await resetDb();
      const a = await fix({ id: "fix_a", ciStatus: "failed", createdAt: at });
      await fix({ id: "fix_b", prNumber: 2, createdAt: at }, a.incidentId);
      const ready = await fix({ status: "ready", prNumber: null }, a.incidentId);
      await prisma.incident.update({ where: { id: a.incidentId }, data: { stage: "fix_ready" } });
      await service.dismissFix(ready.id, "me");
      // "fix_b" sorts after "fix_a", so it counts as the newer one: CI didn't fail there.
      expect(await stageOf(a.incidentId)).toBe("pr_open");
    }
  });

  test("CI failing on an older PR doesn't mark the incident while a newer PR is fine", async () => {
    const old = await fix({
      ciStatus: "pending",
      ciSha: null,
      ciStartedAt: new Date(0),
      createdAt: new Date(1000),
    });
    const incidentId = old.incidentId;
    await fix({ prNumber: 2, createdAt: new Date(2000) }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    const running = {
      id: 1,
      name: "ci",
      status: "in_progress",
      conclusion: null,
      url: null,
      summary: null,
    };
    gh.listChecks.mockImplementation(async () => [running]);
    await ci.watchCi(old.id, "A");
    expect((await current(old.id)).ciStatus).toBe("failed");
    expect(await stageOf(incidentId)).toBe("pr_open");
    // Recorded, but nobody is paged about a PR the incident no longer waits on.
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
    expect(
      (await prisma.activity.findFirstOrThrow({ where: { type: "ci.failed" } })).message,
    ).toContain("No one was notified");
  });

  for (const status of ["resolved", "ignored"] as const)
    test(`CI finishing on an incident ${status} by hand doesn't page anyone again`, async () => {
      const { id, incidentId } = await fix({
        ciStatus: "pending",
        ciSha: null,
        ciStartedAt: new Date(0),
      });
      await prisma.incident.update({
        where: { id: incidentId },
        data: { stage: "pr_open", status },
      });
      const running = {
        id: 1,
        name: "ci",
        status: "in_progress",
        conclusion: null,
        url: null,
        summary: null,
      };
      gh.listChecks.mockImplementation(async () => [running]);
      await ci.watchCi(id, "A");
      expect((await current(id)).ciStatus).toBe("failed");
      expect(await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).toMatchObject({
        status,
        stage: "pr_open",
      });
      expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
    });

  const passed = {
    id: 1,
    name: "ci",
    status: "completed",
    conclusion: "success",
    url: null,
    summary: null,
  };

  test("Merge restarting CI after a re-analysis brings the merge prompt back", async () => {
    // A re-analysis found no new patch; then someone clicks Merge on the PR still open.
    const { id, incidentId } = await fix({ ciStatus: "unknown", ciSha: null });
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "diagnosed" } });
    await expect(service.mergeFix(id, "me")).rejects.toThrow("Checking CI again");
    expect(await stageOf(incidentId)).toBe("pr_open");
    gh.listChecks.mockImplementation(async () => [passed]);
    await ci.watchCi(id, "A");
    expect(await jobs()).toContainEqual({
      type: "notify",
      payload: { incidentId, fixId: id, kind: "pr_opened" },
    });
  });

  test("Merge on an older PR doesn't push aside a newer patch", async () => {
    const old = await fix({ ciStatus: "unknown", ciSha: null });
    const incidentId = old.incidentId;
    await fix({ status: "ready", prNumber: null }, incidentId);
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "fix_ready" } });
    await expect(service.mergeFix(old.id, "me")).rejects.toThrow("on newer work now");
    expect(await stageOf(incidentId)).toBe("fix_ready");
    gh.listChecks.mockImplementation(async () => [passed]);
    await ci.watchCi(old.id, "A");
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
  });

  test("reopening an incident catches its stage up with its PRs", async () => {
    const { id, incidentId } = await fix({ status: "closed", ciStatus: "failed" });
    const row = await prisma.incident.update({
      where: { id: incidentId },
      data: { stage: "needs_human", status: "resolved" },
    });
    const { setIncidentStatus } = await import("../../src/modules/incidents/incidents.service");
    await setIncidentStatus(row.workspaceId, incidentId, "open", "me");
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } })).toMatchObject({
      status: "open",
      stage: "diagnosed",
    });
    expect((await current(id)).status).toBe("closed");
  });

  test("CI finishing while a new analysis runs sends nothing", async () => {
    const { id, incidentId } = await fix({ ciStatus: "pending", ciSha: null });
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "analyzing" } });
    const done = {
      id: 1,
      name: "ci",
      status: "completed",
      conclusion: "success",
      url: null,
      summary: null,
    };
    gh.listChecks.mockImplementation(async () => [done]);
    await ci.watchCi(id, "A");
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
  });

  test("CI finishing after the incident merged another PR sends nothing", async () => {
    const old = await fix({ ciStatus: "pending", ciSha: null, ciStartedAt: new Date(0) });
    await prisma.incident.update({ where: { id: old.incidentId }, data: { stage: "merged" } });
    const running = {
      id: 1,
      name: "ci",
      status: "in_progress",
      conclusion: null,
      url: null,
      summary: null,
    };
    gh.listChecks.mockImplementation(async () => [running]);
    await ci.watchCi(old.id, "A");
    expect(await stageOf(old.incidentId)).toBe("merged");
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
  });

  test("CI passing on an older PR doesn't announce it as ready", async () => {
    const old = await fix({ ciStatus: "pending", ciSha: null, createdAt: new Date(1000) });
    await fix({ prNumber: 2, createdAt: new Date(2000) }, old.incidentId);
    await prisma.incident.update({ where: { id: old.incidentId }, data: { stage: "pr_open" } });
    const done = {
      id: 1,
      name: "ci",
      status: "completed",
      conclusion: "success",
      url: null,
      summary: null,
    };
    gh.listChecks.mockImplementation(async () => [done]);
    await ci.watchCi(old.id, "A");
    expect((await current(old.id)).ciStatus).toBe("passed");
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
  });

  test("CI failing on the only open PR hands the incident to a person", async () => {
    const { id, incidentId } = await fix({
      ciStatus: "pending",
      ciSha: null,
      ciStartedAt: new Date(0),
    });
    await prisma.incident.update({ where: { id: incidentId }, data: { stage: "pr_open" } });
    const running = {
      id: 1,
      name: "ci",
      status: "in_progress",
      conclusion: null,
      url: null,
      summary: null,
    };
    gh.listChecks.mockImplementation(async () => [running]);
    await ci.watchCi(id, "A");
    expect((await current(id)).ciStatus).toBe("failed");
    expect(await stageOf(incidentId)).toBe("needs_human");
    expect(await jobs()).toContainEqual({
      type: "notify",
      payload: { incidentId, fixId: id, kind: "handoff", reason: "ci_failed" },
    });
  });

  test("dismissing the patch being reproduced moves the incident on", async () => {
    const f = await fix({ status: "ready", prNumber: null });
    await prisma.incident.update({ where: { id: f.incidentId }, data: { stage: "reproducing" } });
    await service.dismissFix(f.id, "me");
    expect(await stageOf(f.incidentId)).toBe("diagnosed");
  });

  test("asking twice for the same PR queues it once", async () => {
    const f = await fix({ status: "ready", prNumber: null });
    const row = await prisma.incident.update({
      where: { id: f.incidentId },
      data: { stage: "fix_ready" },
    });
    const results = await Promise.allSettled([
      service.requestOpenPullRequest(row.workspaceId, row.id, "me"),
      service.requestOpenPullRequest(row.workspaceId, row.id, "me"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await jobs()).filter((j) => j.type === "open_pull_request")).toHaveLength(1);
  });

  test("an open PR is left alone", async () => {
    const { id } = await fix();
    await prSync.syncOpenPullRequests();
    expect(await current(id)).toMatchObject({ status: "pr_open", ...cleared });
    expect(await jobs()).toEqual([]);
  });
});
