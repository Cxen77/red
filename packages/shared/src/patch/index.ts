import { createTwoFilesPatch } from "diff";
import type { FileEdit } from "../schemas";

export * from "./policy";

export class PatchError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
    this.name = "PatchError";
  }
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count++;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

/** Trailing-whitespace-insensitive fallback: models often drop trailing spaces. */
function looseReplace(content: string, search: string, replace: string): string | null {
  const strip = (s: string) =>
    s
      .split("\n")
      .map((l) => l.replace(/\s+$/, ""))
      .join("\n");
  const contentLines = content.split("\n");
  const searchLines = strip(search).split("\n");
  const stripped = contentLines.map((l) => l.replace(/\s+$/, ""));
  const matches: number[] = [];
  for (let i = 0; i + searchLines.length <= stripped.length; i++) {
    let ok = true;
    for (let j = 0; j < searchLines.length; j++) {
      if (stripped[i + j] !== searchLines[j]) {
        ok = false;
        break;
      }
    }
    if (ok) matches.push(i);
  }
  if (matches.length !== 1) return null;
  const start = matches[0]!;
  return [
    ...contentLines.slice(0, start),
    replace,
    ...contentLines.slice(start + searchLines.length),
  ].join("\n");
}

/** Apply a single search/replace edit. `original === null` means the file does not exist yet. */
export function applyEdit(original: string | null, edit: FileEdit): string {
  if (original === null) {
    if (edit.search.trim() !== "") {
      throw new PatchError(
        `File ${edit.path} does not exist but the edit expects existing content`,
        edit.path,
      );
    }
    return edit.replace;
  }
  if (edit.search === "") {
    throw new PatchError(
      `Edit for ${edit.path} has an empty search block for an existing file`,
      edit.path,
    );
  }
  const occurrences = countOccurrences(original, edit.search);
  if (occurrences === 1) return original.replace(edit.search, () => edit.replace);
  if (occurrences > 1) {
    throw new PatchError(
      `Search block matches ${occurrences} places in ${edit.path}; it must be unique`,
      edit.path,
    );
  }
  const loose = looseReplace(original, edit.search, edit.replace);
  if (loose !== null) return loose;
  throw new PatchError(`Search block not found in ${edit.path}`, edit.path);
}

export interface PatchedFile {
  path: string;
  before: string | null;
  after: string;
}

/**
 * Apply edits to a set of files. `files` maps path → current content (null if missing).
 * Multiple edits to the same file are applied in order.
 */
export function applyEdits(files: Record<string, string | null>, edits: FileEdit[]): PatchedFile[] {
  const working = new Map<string, { before: string | null; after: string | null }>();
  for (const edit of edits) {
    const path = edit.path.replace(/^\/+/, "");
    if (path.includes(".."))
      throw new PatchError(`Refusing to edit path outside the repo: ${path}`, path);
    const entry = working.get(path) ?? { before: files[path] ?? null, after: files[path] ?? null };
    entry.after = applyEdit(entry.after, { ...edit, path });
    working.set(path, entry);
  }
  return [...working.entries()]
    .filter(([, v]) => v.after !== v.before)
    .map(([path, v]) => ({ path, before: v.before, after: v.after ?? "" }));
}

/** Unified diff (git-style headers) for a set of patched files. */
export function toUnifiedDiff(files: PatchedFile[]): string {
  return files
    .map((f) =>
      createTwoFilesPatch(
        f.before === null ? "/dev/null" : `a/${f.path}`,
        `b/${f.path}`,
        f.before ?? "",
        f.after,
        undefined,
        undefined,
        { context: 3 },
      ).replace(/^=+\n/m, ""),
    )
    .join("\n");
}

export interface DiffStats {
  additions: number;
  deletions: number;
  files: number;
}

export function diffStats(diff: string): DiffStats {
  let additions = 0;
  let deletions = 0;
  let files = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++")) files++;
    else if (line.startsWith("+")) additions++;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
  }
  return { additions, deletions, files };
}
