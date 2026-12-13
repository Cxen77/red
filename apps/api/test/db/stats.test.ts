import { expect, test } from "bun:test";
import { getOverview } from "../../src/modules/stats/stats.service";
import { incident, project, resetDb } from "./harness";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "overview counts all active incidents and previews the four most recent",
  async () => {
    await resetDb();
    const p = await project();
    const stages = [
      "queued",
      "analyzing",
      "fixing",
      "pr_open",
      "queued",
      "diagnosed",
      "fix_ready",
    ] as const;
    for (const [seq, stage] of stages.entries()) {
      await incident(p, { seq, stage, fingerprint: String(seq), lastSeenAt: new Date(seq * 1000) });
    }
    await incident(p, { seq: 7, fingerprint: "7", stage: "queued", status: "resolved" });

    const stats = await getOverview(p.workspaceId);
    expect(stats.inFlight.map((i) => i.stage)).toEqual([
      "queued",
      "pr_open",
      "fixing",
      "analyzing",
    ]);
    expect(stats.workingCount).toBe(5);
    expect(stats.openIncidents).toBe(7);
  },
);
