import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { prisma } from "@hotfix/db";
import type { Diagnosis } from "@hotfix/shared";
import { incident, jobs, project, resetDb } from "./harness";

const diagnosis: Diagnosis = {
  title: "Checkout crashes",
  summary: "Checkout throws for empty carts.",
  rootCause: "The total is read before the cart is loaded.",
  severity: "high",
  confidence: 0.8,
  category: "config",
  suspectCommit: null,
  fix: null,
  regressionTest: null,
  manualSteps: [],
  evidence: [],
};

describe.skipIf(!process.env.TEST_DATABASE_URL)("analysis meets a changed incident", () => {
  let analysis: typeof import("../../src/modules/analysis/analysis.service");
  // Runs while the model "thinks", to change the incident under the analysis.
  let duringModel: () => Promise<unknown> = async () => {};

  beforeAll(async () => {
    const original = { ...(await import("../../src/modules/llm")) };
    mock.module("../../src/modules/llm", () => ({
      ...original,
      createLlmClient: () => ({
        provider: "openai_compatible",
        model: "fake",
        async diagnose() {
          await duringModel();
          return {
            diagnosis,
            rawText: JSON.stringify(diagnosis),
            usage: { inputTokens: 1, outputTokens: 1 },
            model: "fake",
          };
        },
        chat: async () => ({ text: "", usage: { inputTokens: 0, outputTokens: 0 }, model: "fake" }),
        ping: async () => {},
      }),
    }));
    analysis = await import("../../src/modules/analysis/analysis.service");
  });
  beforeEach(resetDb);

  async function queued() {
    const p = await project();
    await prisma.workspaceSettings.create({
      data: { workspaceId: p.workspaceId, llmProvider: "openai_compatible", llmModel: "fake" },
    });
    return incident(p, { stage: "queued" });
  }

  test("a diagnosis for an open incident moves it on and tells someone", async () => {
    const row = await queued();
    duringModel = async () => {};
    await analysis.runAnalysis(row.id);
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: row.id } })).stage).toBe(
      "diagnosed",
    );
    expect((await jobs()).map((j) => j.type)).toContain("notify");
  });

  test("an incident resolved while the model ran rests at diagnosed, and no one is told", async () => {
    const row = await queued();
    duringModel = () =>
      prisma.incident.update({ where: { id: row.id }, data: { status: "resolved" } });
    await analysis.runAnalysis(row.id);
    // Not left at "analyzing": reopening it later shows the diagnosis, not a spinner.
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: "resolved",
      stage: "diagnosed",
    });
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
    expect((await prisma.analysis.findFirstOrThrow({ where: { incidentId: row.id } })).status).toBe(
      "completed",
    );
  });

  test("asking twice for a re-analysis queues one", async () => {
    const row = await queued();
    await prisma.incident.update({ where: { id: row.id }, data: { stage: "diagnosed" } });
    const { requestReanalysis } = await import("../../src/modules/incidents/incidents.service");
    const [a, b] = await Promise.allSettled([
      requestReanalysis(row.workspaceId, row.id, "me"),
      requestReanalysis(row.workspaceId, row.id, "me"),
    ]);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect((await jobs()).filter((j) => j.type === "analyze_incident")).toHaveLength(1);
  });

  test("an incident merged while the model ran keeps its stage", async () => {
    const row = await queued();
    duringModel = () =>
      prisma.incident.update({ where: { id: row.id }, data: { stage: "merged" } });
    await analysis.runAnalysis(row.id);
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: row.id } })).stage).toBe(
      "merged",
    );
    expect((await jobs()).filter((j) => j.type === "notify")).toEqual([]);
  });

  test("re-analyzing a resolved incident reopens it", async () => {
    const row = await queued();
    await prisma.incident.update({
      where: { id: row.id },
      data: { stage: "diagnosed", status: "resolved" },
    });
    const { requestReanalysis } = await import("../../src/modules/incidents/incidents.service");
    await requestReanalysis(row.workspaceId, row.id, "me");
    expect(await prisma.incident.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: "open",
      stage: "queued",
      resolvedAt: null,
    });
  });
});
