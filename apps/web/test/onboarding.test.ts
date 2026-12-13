import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { api } from "../src/lib/api-client";
import { selectedRepository } from "../src/modules/projects/components/create-project-dialog";
import { sendConnectSample } from "../src/modules/projects/components/ingest-setup";
import { proxy } from "../src/proxy";

test("one repository is automatically selected and several require a valid choice", () => {
  const repo = { owner: "acme", name: "app" };
  const repos = [repo, { ...repo, name: "api" }];
  expect(selectedRepository([repo], "")).toBe(repo);
  expect(selectedRepository(repos, "")).toBeUndefined();
  expect(selectedRepository(repos, "acme/app")).toBe(repo);
});

test("expired login clears session cookies and preserves the return path", () => {
  const req = new NextRequest("https://example.test/login?expired=1&next=/projects", {
    headers: { cookie: "hotfix.session_token=old; __Secure-hotfix.session_token=old; other=keep" },
  });
  const result = proxy(req);
  const location = new URL(result.headers.get("location")!);
  expect(location.pathname).toBe("/login");
  expect(location.searchParams.has("expired")).toBe(false);
  expect(location.searchParams.get("next")).toBe("/projects");
  expect(result.cookies.get("hotfix.session_token")?.expires).toEqual(new Date(0));
  expect(result.cookies.get("__Secure-hotfix.session_token")?.expires).toEqual(new Date(0));
  expect(result.cookies.has("other")).toBe(false);
});

test("Connect sends its sample through the signed-in project route", async () => {
  const post = spyOn(api, "post").mockResolvedValue({ accepted: 1, ignored: 0, incidents: [] });
  try {
    await sendConnectSample("project-id");
    expect(post).toHaveBeenCalledWith("/projects/project-id/sample");
  } finally {
    post.mockRestore();
  }
});
