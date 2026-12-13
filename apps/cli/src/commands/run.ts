import { spawn } from "node:child_process";
import type { DetectedError } from "@hotfix/shared/logs";
import { agentInstalled, buildFixPrompt, isAgentName, runAgentFix } from "../agents";
import { type ParsedArgs, str } from "../args";
import { HotfixClient } from "../client";
import { resolveConfig, urlProblem } from "../config";
import { c, fail, say, warn } from "../ui";
import { LogWatcher, lineSplitter } from "../watcher";

/**
 * `hotfix run [--fix-with claude|codex] [--no-report] -- <command>`
 * Runs the command with output passed straight through, and reacts to crashes.
 */
export async function run(args: ParsedArgs) {
  if (args.rest.length === 0) fail("Usage: hotfix run [--fix-with claude|codex] -- <command>");
  const command = args.rest.join(" ");
  const cfg = resolveConfig({
    url: str(args.flags, "url"),
    key: str(args.flags, "key"),
    env: str(args.flags, "env"),
    release: str(args.flags, "release"),
  });
  const badUrl = args.flags.report !== false && cfg.url ? urlProblem(cfg.url) : null;
  if (badUrl) fail(badUrl);
  const report = args.flags.report !== false && !!cfg.url && !!cfg.key;
  const fixWith = str(args.flags, "fix-with");

  if (fixWith && !isAgentName(fixWith)) fail(`--fix-with must be "claude" or "codex"`);
  if (fixWith && !agentInstalled(fixWith as "claude" | "codex")) {
    fail(`${fixWith} isn't installed or not on PATH. Install it or drop --fix-with.`);
  }
  if (!report && args.flags.report !== false) {
    warn(
      `not reporting to Hotfix (run ${c.cyan("npx hotfix-cli init")} or pass --url/--key). Crashes are still detected locally.`,
    );
  }

  const client = report ? new HotfixClient(cfg.url, cfg.key) : null;
  const fixing = new Set<string>();
  let fixQueue = Promise.resolve();

  async function handle(err: DetectedError, fp: string) {
    say(
      `caught ${c.red(err.errorType ?? "error")}${c.dim(":")} ${err.message.split("\n")[0]!.slice(0, 120)}`,
    );
    let incidentUrl: string | undefined;
    if (client) {
      try {
        const res = await client.report(err, {
          environment: cfg.environment,
          command,
          release: cfg.release,
        });
        const inc = res.incidents[0];
        if (inc) {
          incidentUrl = inc.url;
          say(
            `reported → ${c.bold(inc.shortId)}${inc.isNew ? c.mint(" (new)") : ""} ${c.dim(inc.url)}`,
          );
        } else if (res.ignored) {
          say(c.dim("ignored by the project's filters"));
        }
      } catch (e) {
        warn(`couldn't report: ${(e as Error).message}`);
      }
    }
    if (fixWith && !fixing.has(fp)) {
      fixing.add(fp);
      // Run fixes one at a time so agents don't edit the same files concurrently.
      fixQueue = fixQueue.then(async () => {
        await runAgentFix(fixWith as "claude" | "codex", buildFixPrompt(err, command, incidentUrl));
        setTimeout(() => fixing.delete(fp), 30_000);
      });
    }
  }

  // Reports still being sent, so a crash right before exit isn't lost.
  const pending = new Set<Promise<void>>();
  const watcher = new LogWatcher((err, fp) => {
    const p = handle(err, fp).finally(() => pending.delete(p));
    pending.add(p);
  });
  const options = {
    stdio: ["inherit", "pipe", "pipe"] as ["inherit", "pipe", "pipe"],
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? "1" },
  };
  // `run -- node -e "throw new Error('x')"` arrives as separate arguments with the quotes already
  // removed by your shell; joining them for another shell would break them. So separate
  // arguments run as given. A single argument (`run -- "npm run dev && open ..."`) is a command
  // line and goes through the shell. Windows needs the shell to find .cmd scripts like npm.
  const direct = args.rest.length > 1 && process.platform !== "win32";
  const child = direct
    ? spawn(args.rest[0]!, args.rest.slice(1), options)
    : spawn(command, { ...options, shell: true });
  const out = lineSplitter((text) => watcher.feed(text));
  const errOut = lineSplitter((text) => watcher.feed(text));
  child.stdout.on("data", (chunk: Buffer) => {
    process.stdout.write(chunk);
    out.push(chunk);
  });
  child.stderr.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
    errOut.push(chunk);
  });

  const forward = (signal: NodeJS.Signals) => () => child.kill(signal);
  process.on("SIGINT", forward("SIGINT"));
  process.on("SIGTERM", forward("SIGTERM"));

  const code: number = await new Promise((resolve) => {
    child.on("close", (c) => resolve(c ?? 0));
    // A command that can't start (a typo, not installed) exits like a shell would: 127.
    child.on("error", (err) => {
      warn(`couldn't start ${args.rest[0]}: ${err.message}`);
      resolve(127);
    });
  });
  out.end();
  errOut.end();
  watcher.flush();
  // Each report times out after 15 seconds, so this can't hang.
  await Promise.all(pending);
  await fixQueue;
  process.exit(code);
}
