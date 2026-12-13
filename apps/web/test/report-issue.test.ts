import { expect, test } from "bun:test";
import { digestOf, reportIssueUrl, safeRoute } from "../src/lib/report-issue";

test("safeRoute keeps route words and hides ids and tokens", () => {
  expect(safeRoute("/incidents/cmx7e51l10000o2nqn1s37toj")).toBe("/incidents/[id]");
  expect(safeRoute("/projects/abc123/settings")).toBe("/projects/[id]/settings");
  expect(safeRoute("/a/eyJhbGciOi.payload.sig")).toBe("/a/[id]");
  expect(safeRoute("/settings")).toBe("/settings");
  expect(safeRoute("/")).toBe("/");
  expect(safeRoute("/Acme-Corp")).toBe("/[id]");
});

test("reportIssueUrl prefills the bug template with safe context only", () => {
  const url = new URL(reportIssueUrl(["API error: 500 internal"]));
  expect(url.origin + url.pathname).toBe("https://github.com/Cxen77/red/issues/new");
  expect(url.searchParams.get("template")).toBe("bug_report.yml");
  expect(url.searchParams.get("deployment")).toBe("Self-hosted");
  expect(url.searchParams.get("context")).toBe("API error: 500 internal");
});

test("digestOf takes only a well-formed digest", () => {
  expect(digestOf({ digest: "1234567890" })).toEqual(["Error digest: 1234567890"]);
  expect(digestOf({ digest: "has spaces and secrets" })).toEqual([]);
  expect(digestOf("thrown string")).toEqual([]);
  expect(digestOf(null)).toEqual([]);
});
