import { expect, test } from "bun:test";
import type { IncidentDetailDTO } from "@hotfix/shared";
import { outcomeOf } from "../src/modules/incidents/components/outcome-card";

const merged = (status: string) =>
  ({
    status,
    stage: "merged",
    fix: {
      status: "merged",
      prNumber: 3,
      outcome: null,
      deployedRelease: null,
      reproduction: null,
    },
  }) as unknown as IncidentDetailDTO;

test("a merged fix closed by hand reads as closed, not as still waiting", () => {
  expect(outcomeOf(merged("resolved")).title).toBe("Closed");
  expect(outcomeOf(merged("open")).title).toBe("Fix merged, recovery unconfirmed");
});
