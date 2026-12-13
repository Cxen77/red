import { expect, mock, test } from "bun:test";
import type { IncidentDetailDTO } from "@hotfix/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { PipelineSteps } from "../src/modules/incidents/components/pipeline-steps";

const data = {
  action: "merge",
  available: true,
  unavailableReason: null as string | null,
  incident: {
    shortId: "HF-1",
    id: "i",
    status: "open",
    severity: "high",
    title: "Missing name",
    occurrences: 1,
  },
  fix: { prNumber: 7, prUrl: "https://example.test/pr/7" },
};
let loading = false;
let invalid = false;
let success = false;
let failed = false;
mock.module("next/navigation", () => ({ useParams: () => ({ token: "signed" }) }));
mock.module("../src/modules/actions/hooks/use-action", () => ({
  useActionLink: () => ({
    data: invalid ? null : data,
    isLoading: loading,
    isError: invalid,
    error: new Error("Link expired"),
  }),
  useExecuteAction: () => ({
    isSuccess: success,
    isError: failed,
    error: new Error("Merge failed"),
  }),
}));
const { ActionConfirm } = await import("../src/modules/actions/components/action-confirm");

test("confirmation reflects link and execution state", () => {
  const html = () => renderToStaticMarkup(<ActionConfirm />);
  loading = true;
  expect(html()).toContain("Loading action");
  loading = false;
  invalid = true;
  expect(html()).toContain("Link expired");
  invalid = false;
  expect(html()).toContain("Merge PR #7?");
  expect(html()).toContain("1 event<");
  data.incident.occurrences++;
  expect(html()).toContain("2 events<");
  failed = true;
  expect(html()).toContain('role="alert"');
  failed = false;
  data.available = false;
  data.unavailableReason = "This patch was already merged.";
  expect(html()).toContain(data.unavailableReason);
  expect(html()).not.toContain("<button");
  expect(html()).toContain("Open in dashboard");
  success = true;
  expect(html()).toContain("Pull request merged.");
});

test("manual diagnosis marks subsequent steps inapplicable, including with a previous fix", () => {
  const render = (fix: { analysisId: string; status: string } | null) => {
    const incident = {
      stage: "diagnosed",
      analysis: { id: "latest", status: "completed" },
      fix,
    } as IncidentDetailDTO;
    return renderToStaticMarkup(<PipelineSteps incident={incident} />);
  };
  for (const fix of [null, { analysisId: "previous", status: "closed" }]) {
    expect(render(fix)).toContain("No code fix");
    expect(render(fix)).not.toContain("truncate");
    expect(render(fix)).toContain("flex-wrap");
    expect(render(fix)).toContain("Reproduced: not applicable");
    expect(render(fix)).toContain("Merged: not applicable");
  }
  expect(render({ analysisId: "latest", status: "ready" })).toContain("Reproduced: pending");
});

test("event copy controls announce which content they copy", async () => {
  const { CodeBlock } = await import("../src/components/common/code-block");
  const { TooltipProvider } = await import("../src/components/ui/tooltip");
  for (const title of ["stack", "metadata"]) {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <CodeBlock code="sample" title={title} />
      </TooltipProvider>,
    );
    expect(html).toContain(`aria-label="Copy ${title}"`);
  }
});
