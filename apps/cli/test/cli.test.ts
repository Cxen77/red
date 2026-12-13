import { describe, expect, test } from "bun:test";
import { buildFixPrompt } from "../src/agents";
import { parseArgs } from "../src/args";
import { LogWatcher, lineSplitter } from "../src/watcher";

describe("parseArgs", () => {
  test("splits command, flags and passthrough", () => {
    const a = parseArgs([
      "run",
      "--fix-with",
      "claude",
      "--no-report",
      "--env=staging",
      "--",
      "npm",
      "run",
      "dev",
    ]);
    expect(a.command).toBe("run");
    expect(a.flags).toEqual({ "fix-with": "claude", report: false, env: "staging" });
    expect(a.rest).toEqual(["npm", "run", "dev"]);
  });

  test("boolean flags don't swallow the next positional", () => {
    const a = parseArgs(["pipe", "--quiet", "extra"], ["quiet"]);
    expect(a.flags.quiet).toBe(true);
    expect(a.positionals).toEqual(["extra"]);
  });
});

describe("LogWatcher", () => {
  test("detects errors across chunks and de-duplicates repeats", () => {
    const seen: string[] = [];
    const w = new LogWatcher((err) => seen.push(err.message), { idleMs: 5 });
    const lines = lineSplitter((t) => w.feed(t));
    lines.push("server up\nTypeError: boom\n    at f (/app/src/a.ts:1:1)\n");
    lines.push("ok\nTypeError: boom\n    at f (/app/src/a.ts:1:1)\nok\n");
    lines.end();
    w.flush();
    expect(seen).toEqual(["boom"]);
  });
});

describe("buildFixPrompt", () => {
  test("includes the error, the stack and the guardrails", () => {
    const p = buildFixPrompt(
      {
        errorType: "TypeError",
        message: "boom",
        stack: "TypeError: boom\n    at f (src/a.ts:1:1)",
        frames: [],
        level: "error",
      },
      "npm run dev",
      "http://localhost:3000/incidents/1",
    );
    expect(p).toContain("TypeError: boom");
    expect(p).toContain("npm run dev");
    expect(p).toContain("smallest correct fix");
    expect(p).toContain("http://localhost:3000/incidents/1");
  });
});

test("writeRc confirms whether git ignores the key", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { writeRc } = await import("../src/config");
  const dir = mkdtempSync(join(tmpdir(), "hotfix-init-"));
  const config = { url: "http://localhost", key: "test" };
  try {
    expect(writeRc(dir, config).ignored).toBe(false);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir });
    git("init", "-q");
    expect(writeRc(dir, config).ignored).toBe(true);
    expect(writeRc(dir, config).ignored).toBe(true);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe(".hotfixrc\n");
    git("add", "-f", ".hotfixrc");
    expect(writeRc(dir, config).ignored).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("release", () => {
  const { resolveRelease } = require("../src/config") as typeof import("../src/config");
  const { mkdtempSync, writeFileSync } = require("node:fs") as typeof import("node:fs");
  const { tmpdir } = require("node:os") as typeof import("node:os");
  const { join } = require("node:path") as typeof import("node:path");
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");

  function repo() {
    const dir = mkdtempSync(join(tmpdir(), "hotfix-cli-release-"));
    const git = (...a: string[]) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    writeFileSync(join(dir, "a.txt"), "a");
    git("add", "a.txt");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "a");
    return { dir, head: git("rev-parse", "HEAD").stdout.trim() };
  }

  test("--release wins, then the platform's commit variable", () => {
    expect(resolveRelease("abc1234", { VERCEL_GIT_COMMIT_SHA: "def" }, "/")).toBe("abc1234");
    expect(resolveRelease(undefined, { RENDER_GIT_COMMIT: "fed987" }, "/")).toBe("fed987");
    expect(resolveRelease(undefined, { HOTFIX_RELEASE: "x1", GITHUB_SHA: "y2" }, "/")).toBe("x1");
  });

  test("a clean checkout's HEAD, never a dirty one", () => {
    const { dir, head } = repo();
    expect(resolveRelease(undefined, {}, dir)).toBe(head);
    writeFileSync(join(dir, "a.txt"), "changed");
    expect(resolveRelease(undefined, {}, dir)).toBeNull();
    expect(resolveRelease(undefined, {}, tmpdir())).toBeNull();
  });

  test("piped logs never take this shell's checkout or platform variables", () => {
    const { dir } = repo();
    const pipe = { local: false };
    expect(resolveRelease(undefined, { GITHUB_SHA: "y2" }, dir, pipe)).toBeNull();
    expect(resolveRelease(undefined, { HOTFIX_RELEASE: "x1" }, dir, pipe)).toBe("x1");
    expect(resolveRelease("abc1234", {}, dir, pipe)).toBe("abc1234");
  });
});

describe("HotfixClient errors", () => {
  const { HotfixClient } = require("../src/client") as typeof import("../src/client");
  const serve = (status: number) =>
    Bun.serve({ port: 0, fetch: () => new Response("x", { status }) });

  test("a 5xx points at the issue tracker", async () => {
    const server = serve(500);
    const client = new HotfixClient(`http://localhost:${server.port}`, "k");
    await expect(client.verify()).rejects.toThrow(/responded 500\. Looks like a Hotfix bug\?/);
    server.stop();
  });

  test("a 402 points at Billing", async () => {
    const server = serve(402);
    const client = new HotfixClient(`http://localhost:${server.port}/`, "k");
    await expect(client.verify()).rejects.toThrow(
      `no active subscription. Subscribe under Billing: http://localhost:${server.port}/billing`,
    );
    server.stop();
  });

  test("a URL without a scheme is refused before any request, without the key", () => {
    expect(() => new HotfixClient("usehotfix.com", "hf_secret")).toThrow(/Include the scheme/);
    try {
      new HotfixClient("usehotfix.com", "hf_secret");
    } catch (e) {
      expect((e as Error).message).not.toContain("hf_secret");
    }
  });

  test("a 4xx doesn't", async () => {
    const server = serve(403);
    const client = new HotfixClient(`http://localhost:${server.port}`, "k");
    const err = await client.verify().catch((e: Error) => e);
    expect((err as Error).message).toBe("Hotfix responded 403");
    server.stop();
  });
});
