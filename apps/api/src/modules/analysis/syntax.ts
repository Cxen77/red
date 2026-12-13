import ts from "typescript";

/**
 * Parse-only check of a patched file before Hotfix opens a PR. Nothing is compiled or run:
 * this catches a broken brace or a half-copied line, not type errors (CI does that).
 */

const TS_KINDS: Record<string, ts.ScriptKind> = {
  ts: ts.ScriptKind.TS,
  mts: ts.ScriptKind.TS,
  cts: ts.ScriptKind.TS,
  tsx: ts.ScriptKind.TSX,
  js: ts.ScriptKind.JS,
  mjs: ts.ScriptKind.JS,
  cjs: ts.ScriptKind.JS,
  jsx: ts.ScriptKind.JSX,
};

export function canCheckSyntax(path: string): boolean {
  return (path.split(".").pop()?.toLowerCase() ?? "") in TS_KINDS;
}

/** Parse errors as "path:line: message" (at most 5). Empty when the file parses. */
export function syntaxErrors(path: string, content: string): string[] {
  const kind = TS_KINDS[path.split(".").pop()?.toLowerCase() ?? ""];
  if (kind === undefined) return [];
  const file = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, kind);
  // parseDiagnostics is internal but stable; it holds syntax errors only.
  const diags = (file as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  return diags.slice(0, 5).map((d) => {
    const line = d.start !== undefined ? file.getLineAndCharacterOfPosition(d.start).line + 1 : 0;
    return `${path}:${line}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
  });
}

/**
 * Syntax errors the patch introduced. Files that already failed to parse before the patch
 * (unusual syntax our parser doesn't know) are not held against it.
 */
export function introducedSyntaxErrors(
  files: { path: string; before: string | null; after: string }[],
): { errors: string[]; unchecked: string[] } {
  const errors: string[] = [];
  const unchecked: string[] = [];
  for (const f of files) {
    if (!canCheckSyntax(f.path)) {
      unchecked.push(f.path);
      continue;
    }
    const after = syntaxErrors(f.path, f.after);
    if (after.length === 0) continue;
    if (f.before !== null && syntaxErrors(f.path, f.before).length > 0) {
      unchecked.push(f.path);
      continue;
    }
    errors.push(...after);
  }
  return { errors, unchecked };
}
