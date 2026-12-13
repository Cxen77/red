import type { Project } from "@hotfix/db";
import type { StackFrame, TraceStep } from "@hotfix/shared";
import { filesForRoute, resolveRepoPath } from "@hotfix/shared/logs";
import { protectedPathReason } from "@hotfix/shared/patch";
import { logger } from "../../lib/logger";
import type { CommitSummary, GithubClient } from "../github/github.client";
import {
  calleesBefore,
  dataBefore,
  findRouteLine,
  handlerModules,
  routeCandidates,
} from "./route-files";

export interface ContextFile {
  path: string;
  /** Full file contents (used to validate and apply edits). */
  content: string;
  /** What the model sees: the whole file, or a window around the failing line. */
  shown: string;
  startLine: number;
  partial: boolean;
  frameLines: number[];
}

export interface RepoContext {
  mappedStack: boolean;
  baseSha: string;
  files: ContextFile[];
  allPaths: string[];
  recentCommits: CommitSummary[];
  suspectDiffs: {
    sha: string;
    message: string;
    author: string | null;
    date: string | null;
    path: string;
    patch: string;
  }[];
  manifest: { path: string; content: string } | null;
  /** An existing test near the failing code, so the regression test follows the project's style. */
  exampleTest: { path: string; content: string } | null;
  /** The data model (Prisma schema, ORM models), read-only: column names and constraints. */
  schema: { path: string; content: string }[];
  /** Test helpers the example test imports (fixtures, fakes), so the model knows what they do. */
  testHelpers: { path: string; content: string }[];
  /** Up to 30 existing test paths (naming conventions for the new test). */
  testPaths: string[];
  /** The deploy that went out shortly before the problem started, with its commits. */
  deploy: {
    label: string;
    release: string;
    at: string;
    commits: CommitSummary[];
    changedFiles: string[];
  } | null;
  notes: string[];
  /** What was fetched, for "What Hotfix checked". */
  trace: TraceStep[];
}

const MAX_FILES = 5;
const MAX_FULL_LINES = 700;
const WINDOW = 160;
const MAX_FILE_BYTES = 400_000;
const RECENT_COMMIT_WINDOW_DAYS = 21;
const EXAMPLE_TEST_CHARS = 6000;
const SCHEMA_CHARS = 10_000;

/** Files that describe the data model, Prisma first. */
export function schemaFiles(paths: string[]): string[] {
  const prisma = paths.filter((p) => p.endsWith(".prisma") && !p.includes("node_modules/"));
  if (prisma.length) return prisma.slice(0, 3);
  return paths
    .filter((p) =>
      /(?:^|\/)(?:db|database|drizzle)\/schema\.[cm]?[jt]s$|(?:^|\/)models\.py$|(?:^|\/)db\/schema\.rb$/.test(
        p,
      ),
    )
    .slice(0, 1);
}

/** Test files by common conventions (JS/TS, Python, Go, Ruby). */
export const TEST_FILE =
  /(^|\/)(__tests__|tests?|spec)\/[^/]+\.[a-z]+$|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$|_spec\.rb$/;

/** Repo paths of the relative imports in a source file (`./helpers` → `test/helpers.ts`). */
export function relativeImports(path: string, content: string, allPaths: string[]): string[] {
  const dir = path.split("/").slice(0, -1);
  const found: string[] = [];
  for (const m of content.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g)) {
    const parts = [...dir];
    for (const seg of m[1]!.split("/")) {
      if (seg === "..") parts.pop();
      else if (seg !== ".") parts.push(seg);
    }
    const base = parts.join("/").replace(/\.[cm]?[jt]sx?$/, "");
    const hit = ["ts", "tsx", "js", "mjs", "cjs", "jsx"]
      .flatMap((ext) => [`${base}.${ext}`, `${base}/index.${ext}`])
      .find((p) => allPaths.includes(p));
    if (hit && !found.includes(hit)) found.push(hit);
  }
  return found;
}

/** The existing test that shares the longest directory prefix with `near` (ties: shortest path). */
export function closestTest(near: string, tests: string[]): string | null {
  const dirs = near.split("/").slice(0, -1);
  const base =
    near
      .split("/")
      .pop()
      ?.replace(/\.[^.]+$/, "") ?? "";
  let best: string | null = null;
  let bestScore = -1;
  for (const t of tests) {
    const parts = t.split("/");
    let shared = 0;
    while (shared < dirs.length && parts[shared] === dirs[shared]) shared++;
    const score = shared * 10 + (base && t.includes(base) ? 5 : 0);
    if (score > bestScore || (score === bestScore && best && t.length < best.length)) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

function windowAround(content: string, lines: number[]) {
  const all = content.split("\n");
  if (all.length <= MAX_FULL_LINES || lines.length === 0) {
    return { shown: content, startLine: 1, partial: all.length > MAX_FULL_LINES };
  }
  const min = Math.max(1, Math.min(...lines) - WINDOW);
  const max = Math.min(all.length, Math.max(...lines) + WINDOW);
  return { shown: all.slice(min - 1, max).join("\n"), startLine: min, partial: true };
}

/**
 * Files that declare `route` (searched by content, for frameworks whose file layout doesn't
 * name routes) plus the modules their handlers call into.
 */
async function routeHandlerFiles(
  read: (path: string) => Promise<string | null>,
  route: string,
  paths: string[],
  skip: Set<string>,
): Promise<Map<string, number[]>> {
  const found = new Map<string, number[]>();
  let best: { path: string; line: number; content: string } | null = null;
  for (const path of routeCandidates(paths.filter((p) => !skip.has(p)))) {
    const content = await read(path);
    const hit = content && findRouteLine(route, content);
    if (!hit || !content) continue;
    if (!best || hit.exact) best = { path, line: hit.line, content };
    if (hit.exact) break;
  }
  if (!best) return found;
  found.set(best.path, [best.line]);
  for (const module of handlerModules(best.path, best.content, best.line, paths).slice(0, 2))
    if (!skip.has(module)) found.set(module, []);
  return found;
}

export async function buildRepoContext(
  gh: GithubClient,
  project: Pick<Project, "repoOwner" | "repoName" | "defaultBranch" | "pathPrefix">,
  frames: StackFrame[],
  /** For errors without a stack trace: the endpoint, to find the files that handle it. */
  route?: string | null,
  /** A deploy shortly before the incident started; its commits become the main suspects. */
  deploy?: {
    label: string;
    release: string;
    at: Date;
    sha: string | null;
    previousSha: string | null;
  } | null,
): Promise<RepoContext> {
  const { repoOwner: owner, repoName: repo } = project;
  const notes: string[] = [];
  const trace: TraceStep[] = [];
  let t = Date.now();
  const lap = () => {
    const ms = Date.now() - t;
    t = Date.now();
    return ms;
  };
  const baseSha = await gh.getBranchSha(owner, repo, project.defaultBranch);
  const readCache = new Map<string, Promise<string | null>>();
  const readFile = (path: string) => {
    let hit = readCache.get(path);
    if (!hit) {
      hit = gh.getFile(owner, repo, path, baseSha, MAX_FILE_BYTES).catch(() => null);
      readCache.set(path, hit);
    }
    return hit;
  };
  const allPaths = await gh.listFiles(owner, repo, baseSha);
  trace.push({
    kind: "check",
    label: `Listed ${allPaths.length} files on ${project.defaultBranch}`,
    detail: baseSha.slice(0, 7),
    ms: lap(),
  });

  // Map frames → repo files, in-app frames first, keeping the order of the stack.
  const ordered = [...frames.filter((f) => f.inApp), ...frames.filter((f) => !f.inApp)];
  const byPath = new Map<string, number[]>();
  for (const frame of ordered) {
    const path = resolveRepoPath(frame.file, allPaths, project.pathPrefix);
    if (!path) continue;
    const lines = byPath.get(path) ?? [];
    if (frame.line) lines.push(frame.line);
    byPath.set(path, lines);
    if (byPath.size >= MAX_FILES) break;
  }
  const mappedStack = byPath.size > 0;
  const fromStack = new Set(byPath.keys());
  if (!mappedStack && route) {
    const scoped = project.pathPrefix
      ? allPaths.filter((p) => p.startsWith(`${project.pathPrefix}/`))
      : allPaths;
    for (const path of filesForRoute(route, scoped.length ? scoped : allPaths))
      byPath.set(path, []);
    if (byPath.size === 0) {
      const handlers = await routeHandlerFiles(
        readFile,
        route,
        scoped.length ? scoped : allPaths,
        new Set(),
      );
      for (const [path, lines] of handlers) byPath.set(path, lines);
      if (handlers.size)
        trace.push({
          kind: "check",
          label: `Found the handler for ${route} by searching the code`,
          detail: [...handlers.keys()].join(", "),
          ms: lap(),
        });
    }
    notes.push(
      byPath.size
        ? `No stack frame points into the repository. These files were picked because they handle the route ${route}; the failing line is unknown, so only propose edits you can tie to the error message.`
        : `No stack frame points into the repository, and no file in the repository could be matched to the route ${route}. Diagnose from the error messages; set fix to null unless the cause is certain.`,
    );
  }
  const recentFallback = frames.length > 0 && byPath.size === 0;
  const recentChanges = new Map<string, RepoContext["suspectDiffs"][number]>();
  let recentCommits: CommitSummary[] = [];
  try {
    recentCommits = await gh.listCommits(owner, repo, { sha: baseSha, perPage: 10 });
    if (recentFallback) {
      const paths = new Set(allPaths);
      for (const commit of recentCommits.slice(0, 3)) {
        const detail = await gh.getCommit(owner, repo, commit.sha);
        for (const { filename, status, patch } of detail.files) {
          if (
            !patch ||
            status === "removed" ||
            byPath.has(filename) ||
            !paths.has(filename) ||
            (project.pathPrefix && !filename.startsWith(`${project.pathPrefix}/`)) ||
            protectedPathReason(filename) ||
            !/\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|cs|cpp|cc|c|h|php|swift|vue|svelte)$/i.test(
              filename,
            )
          )
            continue;
          byPath.set(filename, []);
          recentChanges.set(filename, { ...commit, path: filename, patch: patch.slice(0, 8000) });
          if (recentChanges.size >= MAX_FILES) break;
        }
        if (recentChanges.size >= MAX_FILES) break;
      }
    }
  } catch (err) {
    logger.warn("could not load recent changes", { err });
  }
  if (recentFallback) {
    notes.push(
      "No stack frame points into the repository. Files selected from recent changes are candidates only. Propose edits only when the error message and diff support them.",
    );
    trace.push({
      kind: "check",
      label: "Checked recent changes for unmapped stack frames",
      ms: lap(),
    });
  }
  if (frames.length === 0 && !route) notes.push("The event has no stack trace.");

  const files: ContextFile[] = [];
  await Promise.all(
    [...byPath.entries()].map(async ([path, lines]) => {
      const content = await readFile(path);
      if (content === null || Buffer.byteLength(content) > MAX_FILE_BYTES) return;
      files.push({ path, content, frameLines: lines, ...windowAround(content, lines) });
    }),
  );
  files.sort((a, b) => [...byPath.keys()].indexOf(a.path) - [...byPath.keys()].indexOf(b.path));
  // The stack can stop in middleware (body parsers, auth) before the route's own code runs.
  // Then the files shown don't declare the route: add its handler.
  if (route && mappedStack && !files.some((f) => findRouteLine(route, f.content))) {
    const scoped = project.pathPrefix
      ? allPaths.filter((p) => p.startsWith(`${project.pathPrefix}/`))
      : allPaths;
    const handlers = await routeHandlerFiles(
      readFile,
      route,
      scoped,
      new Set(files.map((f) => f.path)),
    );
    for (const [path, lines] of handlers) {
      if (files.length >= MAX_FILES + 2) break;
      const content = await readFile(path);
      if (content === null || Buffer.byteLength(content) > MAX_FILE_BYTES) continue;
      files.push({ path, content, frameLines: lines, ...windowAround(content, lines) });
      byPath.set(path, lines);
    }
    if (handlers.size)
      notes.push(
        `The stack trace stops before the handler for ${route}. ${[...handlers.keys()].join(" and ")} were added because they declare and implement that route.`,
      );
  }
  // Helpers the failing code called just before it failed (a discount, a date, a parsed body)
  // are often no longer on the stack. Show them too, so they can be read and fixed.
  for (const f of files.filter((f) => fromStack.has(f.path) && f.frameLines.length).slice(0, 2)) {
    for (const path of calleesBefore(f.path, f.content, Math.min(...f.frameLines), allPaths)) {
      if (files.length >= MAX_FILES + 2 || files.some((x) => x.path === path)) continue;
      if (protectedPathReason(path)) continue;
      const content = await readFile(path);
      if (content === null || Buffer.byteLength(content) > MAX_FILE_BYTES) continue;
      files.push({ path, content, frameLines: [], ...windowAround(content, []) });
      trace.push({ kind: "file", label: `Read ${path}`, detail: `called from ${f.path}` });
    }
  }
  // Lookup tables and constants the failing code read (a catalog, a list of warehouses, a limit):
  // the failure can depend on their values, and the regression test should use real ones.
  for (const f of files.filter((f) => fromStack.has(f.path) && f.frameLines.length).slice(0, 2)) {
    for (const path of dataBefore(f.path, f.content, Math.min(...f.frameLines), allPaths)) {
      if (files.length >= MAX_FILES + 2 || files.some((x) => x.path === path)) continue;
      if (protectedPathReason(path)) continue;
      const content = await readFile(path);
      if (content === null || Buffer.byteLength(content) > MAX_FILE_BYTES) continue;
      files.push({ path, content, frameLines: [], ...windowAround(content, []) });
      trace.push({ kind: "file", label: `Read ${path}`, detail: `data read in ${f.path}` });
    }
  }
  const schema: RepoContext["schema"] = [];
  let schemaBudget = SCHEMA_CHARS;
  for (const path of schemaFiles(allPaths)) {
    const content = await readFile(path);
    if (!content || schemaBudget <= 0) continue;
    schema.push({ path, content: content.slice(0, schemaBudget) });
    schemaBudget -= content.length;
  }
  const suspectDiffs = files.flatMap((file) => recentChanges.get(file.path) ?? []);
  const fileMs = lap();
  for (const f of files) {
    const end = f.startLine + f.shown.split("\n").length - 1;
    trace.push({
      kind: "file",
      label: `Read ${f.path}`,
      detail: `lines ${f.startLine}-${end}${f.frameLines.length ? `, failing line ${f.frameLines.join(", ")}` : ""}`,
      ms: Math.round(fileMs / files.length),
    });
  }

  // package.json / pyproject / go.mod tells the model which framework versions it's dealing with.
  let manifest: RepoContext["manifest"] = null;
  const prefix = project.pathPrefix ? `${project.pathPrefix}/` : "";
  for (const name of [
    `${prefix}package.json`,
    "package.json",
    `${prefix}pyproject.toml`,
    `${prefix}go.mod`,
  ]) {
    if (!allPaths.includes(name)) continue;
    const content = await gh.getFile(owner, repo, name, baseSha);
    if (content) {
      manifest = { path: name, content: content.slice(0, 4000) };
      break;
    }
  }

  const prefixed = project.pathPrefix
    ? allPaths.filter((p) => p.startsWith(`${project.pathPrefix}/`))
    : allPaths;
  const testPaths = prefixed.filter((p) => TEST_FILE.test(p) && !p.includes("node_modules/"));
  let exampleTest: RepoContext["exampleTest"] = null;
  const examplePath = files[0] ? closestTest(files[0].path, testPaths) : (testPaths[0] ?? null);
  if (examplePath) {
    const content = await gh.getFile(owner, repo, examplePath, baseSha).catch(() => null);
    if (content) exampleTest = { path: examplePath, content: content.slice(0, EXAMPLE_TEST_CHARS) };
  }
  const testHelpers: RepoContext["testHelpers"] = [];
  if (exampleTest) {
    // Only helpers that live with the tests; source files come from the stack trace.
    for (const helper of relativeImports(exampleTest.path, exampleTest.content, allPaths)
      .filter((p) => TEST_FILE.test(p) || /(^|\/)(tests?|__tests__|spec)\//.test(p))
      .slice(0, 2)) {
      const content = await gh.getFile(owner, repo, helper, baseSha).catch(() => null);
      if (content)
        testHelpers.push({ path: helper, content: content.slice(0, EXAMPLE_TEST_CHARS) });
    }
  }

  try {
    // The most recent change to the failing file is the #1 regression suspect.
    const cutoff = Date.now() - RECENT_COMMIT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    for (const file of recentFallback ? [] : files.slice(0, 2)) {
      const [latest] = await gh.listCommits(owner, repo, {
        sha: baseSha,
        path: file.path,
        perPage: 1,
      });
      if (!latest || (latest.date && new Date(latest.date).getTime() < cutoff)) continue;
      const detail = await gh.getCommit(owner, repo, latest.sha);
      const patch = detail.files.find((f) => f.filename === file.path)?.patch;
      if (patch) {
        suspectDiffs.push({
          sha: latest.sha,
          message: latest.message,
          author: latest.author,
          date: latest.date,
          path: file.path,
          patch: patch.slice(0, 8000),
        });
      }
    }
  } catch (err) {
    logger.warn("could not load commit history", { err });
  }
  // The deploy's range: what changed between the previous release and this one.
  let deployCtx: RepoContext["deploy"] = null;
  if (deploy) {
    deployCtx = {
      label: deploy.label,
      release: deploy.release,
      at: deploy.at.toISOString(),
      commits: [],
      changedFiles: [],
    };
    if (deploy.sha && deploy.previousSha) {
      try {
        const range = await gh.compareCommits(owner, repo, deploy.previousSha, deploy.sha);
        deployCtx.commits = range.commits.slice(-20);
        deployCtx.changedFiles = range.files.map((f) => f.filename).slice(0, 50);
        // Diffs of deployed changes to the files we're looking at (or the first few changed).
        const shown = new Set(files.map((f) => f.path));
        const relevant = range.files.filter((f) => f.patch && shown.has(f.filename));
        for (const f of (relevant.length || recentFallback
          ? relevant
          : range.files.filter((x) => x.patch)
        ).slice(0, 3)) {
          if (suspectDiffs.some((d) => d.path === f.filename)) continue;
          suspectDiffs.push({
            sha: deploy.sha,
            message: `Deploy ${deploy.label} (${range.commits.length} commit${range.commits.length === 1 ? "" : "s"})`,
            author: null,
            date: deploy.at.toISOString(),
            path: f.filename,
            patch: (f.patch ?? "").slice(0, 8000),
          });
        }
        trace.push({
          kind: "commit",
          label: `Read deploy ${deploy.label}: ${range.commits.length} commit(s), ${range.files.length} file(s) changed`,
          detail: `${deploy.previousSha.slice(0, 7)}..${deploy.sha.slice(0, 7)}`,
          ms: lap(),
        });
      } catch (err) {
        logger.warn("could not compare deploy range", { err });
      }
    } else {
      trace.push({
        kind: "commit",
        label: `Started after deploy ${deploy.label}`,
        detail: "release isn't a git SHA, so its commits aren't known",
      });
    }
  }

  if (recentCommits.length)
    trace.push({
      kind: "commit",
      label: `Checked the last ${recentCommits.length} commits`,
      detail: `${recentCommits.at(-1)?.sha.slice(0, 7)}..${recentCommits[0]?.sha.slice(0, 7)}`,
      ms: lap(),
    });
  for (const d of suspectDiffs)
    trace.push({
      kind: "commit",
      label: `Read the latest change to ${d.path}`,
      detail: `${d.sha.slice(0, 7)} ${d.message.split("\n")[0]?.slice(0, 80) ?? ""}`,
    });

  return {
    baseSha,
    mappedStack,
    files,
    allPaths,
    recentCommits,
    suspectDiffs,
    manifest,
    exampleTest,
    testHelpers,
    schema,
    testPaths: testPaths.slice(0, 30),
    deploy: deployCtx,
    notes,
    trace,
  };
}
