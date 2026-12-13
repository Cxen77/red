import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export interface HotfixConfig {
  url: string;
  key: string;
  environment?: string;
}

export const RC_FILE = ".hotfixrc";

function findRc(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, RC_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const home = join(homedir(), RC_FILE);
  return existsSync(home) ? home : null;
}

function readRc(path: string | null): Partial<HotfixConfig> {
  if (!path) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Partial<HotfixConfig>;
  } catch {
    return {};
  }
}

/** Commit SHA variables that hosting and CI platforms set for the running build. */
export const RELEASE_ENV_VARS = [
  "HOTFIX_RELEASE",
  "VERCEL_GIT_COMMIT_SHA",
  "RENDER_GIT_COMMIT",
  "RAILWAY_GIT_COMMIT_SHA",
  "CF_PAGES_COMMIT_SHA",
  "HEROKU_SLUG_COMMIT",
  "SOURCE_VERSION",
  "GITHUB_SHA",
  "CI_COMMIT_SHA",
  "COMMIT_SHA",
  "GIT_COMMIT",
] as const;

/**
 * The release the command runs: `--release`, a platform's commit variable, or the git HEAD of a
 * clean checkout. Null when unknown (a dirty checkout isn't any commit), so Hotfix reproduces on
 * the default branch and says so.
 *
 * `local: false` is for logs from another process (`pipe`): only `--release` or HOTFIX_RELEASE
 * count, because this shell's checkout and platform variables describe the machine collecting
 * the logs, not the app that wrote them.
 */
export function resolveRelease(
  flag: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
  { local = true }: { local?: boolean } = {},
): string | null {
  if (flag) return flag;
  if (!local) return env.HOTFIX_RELEASE?.trim() || null;
  for (const name of RELEASE_ENV_VARS) if (env[name]) return env[name]!.trim();
  const git = (...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });
  const head = git("rev-parse", "HEAD");
  if (head.status !== 0) return null;
  const dirty = git("status", "--porcelain", "--untracked-files=no");
  if (dirty.status !== 0 || dirty.stdout.trim()) return null;
  return head.stdout.trim() || null;
}

/**
 * Why a Hotfix URL can't be used, or null when it can. Checked before any request, so a typo like
 * "usehotfix.com" gets a clear message instead of a parse error that would print the ingest key.
 */
export function urlProblem(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return `"${url}" isn't a URL. Include the scheme, e.g. https://usehotfix.com`;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
    return `"${url}" must start with https:// (or http:// for a local server)`;
  return null;
}

/** flags > env vars > nearest .hotfixrc > ~/.hotfixrc */
export function resolveConfig(
  flags: { url?: string; key?: string; env?: string; release?: string },
  cwd = process.cwd(),
  opts: { localRelease?: boolean } = {},
) {
  const rcPath = findRc(cwd);
  const rc = readRc(rcPath);
  const url = (flags.url ?? process.env.HOTFIX_URL ?? rc.url ?? "").replace(/\/+$/, "");
  const key = flags.key ?? process.env.HOTFIX_KEY ?? rc.key ?? "";
  // Set by the user (flag, HOTFIX_ENV or .hotfixrc), as opposed to the "development" default.
  const chosenEnvironment = flags.env ?? process.env.HOTFIX_ENV ?? rc.environment;
  const environment = chosenEnvironment ?? "development";
  const release = resolveRelease(flags.release, process.env, cwd, {
    local: opts.localRelease ?? true,
  });
  return { url, key, environment, chosenEnvironment, release, rcPath };
}

export function writeRc(dir: string, config: HotfixConfig) {
  const path = join(dir, RC_FILE);
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  const inWorkTree = git("rev-parse", "--is-inside-work-tree").stdout?.trim() === "true";
  const gitignore = join(dir, ".gitignore");
  const exists = existsSync(gitignore);
  const isIgnored = () => inWorkTree && git("check-ignore", "-q", "--", RC_FILE).status === 0;
  if (inWorkTree && !exists) {
    appendFileSync(gitignore, `${RC_FILE}\n`);
  } else if (exists && !isIgnored()) {
    const content = readFileSync(gitignore, "utf8");
    if (content.trimEnd().split("\n").at(-1)?.trim() !== RC_FILE) {
      const separator = content && !content.endsWith("\n") ? "\n" : "";
      appendFileSync(gitignore, `${separator}${RC_FILE}\n`);
    }
  }
  return { path, ignored: isIgnored() };
}
