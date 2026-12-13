import { afterEach, describe, expect, test } from "bun:test";
import { canWrite, listUserInstallations } from "../src/modules/github/github.app";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function repo(name: string, permissions?: Record<string, boolean>) {
  return { name, owner: { login: "acme" }, default_branch: "main", private: true, permissions };
}

function mockGithub(byInstallation: Record<number, ReturnType<typeof repo>[]>) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("/user/installations?"))
      return Response.json({
        installations: Object.keys(byInstallation).map((id) => ({
          id: Number(id),
          account: { login: `org${id}`, type: "Organization" },
        })),
      });
    const id = Number(url.match(/installations\/(\d+)\/repositories/)?.[1]);
    return Response.json({ repositories: byInstallation[id] ?? [] });
  }) as typeof fetch;
}

describe("repo write access", () => {
  test("push, maintain or admin counts as write; pull, triage or nothing does not", () => {
    expect(canWrite(repo("a", { push: true }))).toBe(true);
    expect(canWrite(repo("a", { maintain: true }))).toBe(true);
    expect(canWrite(repo("a", { admin: true }))).toBe(true);
    expect(canWrite(repo("a", { pull: true, triage: true }))).toBe(false);
    expect(canWrite(repo("a"))).toBe(false);
  });

  test("lists only writable repos and drops installations left empty", async () => {
    mockGithub({
      1: [repo("app", { push: true, pull: true }), repo("docs", { pull: true })],
      2: [repo("readonly", { pull: true })],
    });
    const installs = await listUserInstallations("token");
    expect(installs.map((i) => i.id)).toEqual([1]);
    expect(installs[0]!.repos.map((r) => r.name)).toEqual(["app"]);
  });
});
