/**
 * Sandbox runs, in a throwaway container or micro-VM. Hotfix itself never runs project code.
 *
 * The commands are always the project's own (typed in by the user in project settings), never
 * commands from the AI. What runs inside them can include code the AI wrote: the patch, and the
 * regression test it writes from the incident. That code only runs inside the user's own test
 * command, in an isolated sandbox with network access cut after install, and the sandbox gets
 * no Hotfix secrets, tokens or env vars.
 *
 * Two uses:
 *  - reproduction: the regression test against the revision production ran (it must fail with
 *    the production error), then with the patch applied (it must pass);
 *  - checks for repos without CI: install, build and test against the PR's code.
 */

import { isHosted } from "../../config/env";

export interface SandboxCommands {
  /** Runs with network access (package installs). */
  install: string | null;
  /** Typecheck / build. Network is off from here on. */
  build: string | null;
  /** Tests. `{files}` is replaced with the changed files, shell-quoted. */
  test: string | null;
}

/** A file written over the extracted repo before any command runs. */
export interface OverlayFile {
  path: string;
  content: string;
}

export interface SandboxStep {
  name: "install" | "build" | "test";
  command: string;
  exitCode: number | null;
  /** Last lines of stdout + stderr. */
  output: string;
  ms: number;
}

export interface SandboxResult {
  status: "passed" | "failed" | "error";
  steps: SandboxStep[];
  /** Why the run itself broke (status "error"). */
  error?: string;
  durationMs: number;
}

export interface SandboxRunInput {
  /** gzip tarball of the repo at the PR's head commit (GitHub's archive format). */
  tarball: ArrayBuffer;
  commands: SandboxCommands;
  changedFiles: string[];
  /** Written over the repo before install: patched files, the regression test. */
  overlay?: OverlayFile[];
  /**
   * How many times to run the test command. A reproduction has to fail every time and a fix
   * has to pass every time, so one lucky run never counts. Default 1.
   */
  testRuns?: number;
}

/** What a runner provides; the step logic is shared (runSteps). */
export interface SandboxSession {
  /** Write a file relative to the repo root. */
  writeFile(path: string, content: string): Promise<void>;
  exec(command: string, timeoutMs: number): Promise<{ exitCode: number | null; output: string }>;
  /** Cut all outbound network access for the rest of the run. */
  disableNetwork(): Promise<void>;
}

export interface SandboxRunner {
  readonly name: string;
  run(input: SandboxRunInput): Promise<SandboxResult>;
}

/** Hard limit for a whole run. */
export const SANDBOX_TIMEOUT_MS = 5 * 60_000;
/** Largest repo archive Hotfix uploads. */
export const MAX_TARBALL_BYTES = 150 * 1024 * 1024;
/** The hosted instance runs on small machines with several workspaces, so it takes less. */
export const HOSTED_MAX_TARBALL_BYTES = 30 * 1024 * 1024;
export const maxTarballBytes = () => (isHosted() ? HOSTED_MAX_TARBALL_BYTES : MAX_TARBALL_BYTES);

const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Expand `{files}` with the changed files (safe paths only, shell-quoted). */
export function expandCommand(command: string, changedFiles: string[]): string {
  if (!command.includes("{files}")) return command;
  const safe = changedFiles.filter((f) => !f.includes("..") && !f.startsWith("/"));
  return command.replaceAll("{files}", safe.map(shellQuote).join(" "));
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape codes
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

/** Last lines of output, without terminal colors (test runners color their output). */
export function tail(text: string, lines = 80, chars = 6000): string {
  return text.replace(ANSI, "").split("\n").slice(-lines).join("\n").slice(-chars);
}

/** Paths the sandbox may write: inside the repo, no traversal. */
export function safeRepoPath(path: string): boolean {
  return (
    path.length > 0 &&
    !path.startsWith("/") &&
    !path.includes("\0") &&
    !path.split("/").some((part) => part === ".." || part === "")
  );
}

/**
 * install (network on) → network off → build → test (testRuns times). Stops at the first failing
 * install or build; repeated test runs all run, so flaky results show up as such.
 */
export async function runSteps(
  session: SandboxSession,
  input: SandboxRunInput,
  deadline: number,
): Promise<{ status: "passed" | "failed"; steps: SandboxStep[] }> {
  const steps: SandboxStep[] = [];
  for (const file of input.overlay ?? []) {
    if (!safeRepoPath(file.path)) throw new Error(`refusing to write ${file.path}`);
    await session.writeFile(file.path, file.content);
  }
  const runs = Math.max(1, Math.min(input.testRuns ?? 1, 5));
  const plan: [SandboxStep["name"], string | null][] = [
    ["install", input.commands.install],
    ["build", input.commands.build],
    ...Array.from({ length: runs }, () => ["test", input.commands.test] as ["test", string | null]),
  ];
  let offline = false;
  let failed = false;
  for (const [name, raw] of plan) {
    if (!raw) continue;
    // Everything after install runs without network access.
    if (name !== "install" && !offline) {
      await session.disableNetwork();
      offline = true;
    }
    const command = expandCommand(raw, input.changedFiles);
    const t = Date.now();
    const r = await session.exec(command, Math.max(5_000, deadline - Date.now()));
    steps.push({ name, command, exitCode: r.exitCode, output: tail(r.output), ms: Date.now() - t });
    if (r.exitCode !== 0) {
      failed = true;
      if (name !== "test") break;
    }
  }
  return { status: failed ? "failed" : "passed", steps };
}

/** One line for the fix card / chat, plus the failing step's output for the repair prompt. */
export function describeSandboxResult(r: SandboxResult): {
  summary: string;
  failure: string | null;
} {
  if (r.status === "passed")
    return {
      summary: `Sandbox checks passed (${r.steps.map((s) => s.name).join(", ")})`,
      failure: null,
    };
  if (r.status === "error")
    return {
      summary: `The sandbox run didn't finish: ${r.error ?? "unknown error"}`,
      failure: null,
    };
  const failed = r.steps.find((s) => s.exitCode !== 0);
  return {
    summary: `Sandbox ${failed?.name ?? "check"} failed (\`${failed?.command ?? ""}\` exited ${failed?.exitCode ?? "?"})`,
    failure: failed ? `## ${failed.name}: ${failed.command}\n${failed.output}` : null,
  };
}
