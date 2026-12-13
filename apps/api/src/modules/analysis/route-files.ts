/**
 * Find the code that handles a route when the file layout doesn't say (Express, Fastify, Hono,
 * Flask, Gin...): look for the route's path as a string in likely server files, then follow
 * the handler into the module it's imported from.
 */

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rb)$/;
const SERVER_NAME =
  /(?:^|\/)(?:app|server|index|main|api|routes?|router|controllers?|handlers?|endpoints?|views)(?:[./]|$)/i;
const TEST_OR_VENDOR =
  /(?:^|\/)(?:node_modules|dist|build|\.next|vendor|__tests__|tests?|spec|fixtures)\/|\.(?:test|spec)\./;

/** Files worth searching for a route, likely server files first. */
export function routeCandidates(paths: string[], max = 25): string[] {
  const code = paths.filter((p) => CODE.test(p) && !TEST_OR_VENDOR.test(p));
  const score = (p: string) => (SERVER_NAME.test(p) ? 0 : 1) + p.split("/").length / 100;
  return [...code].sort((a, b) => score(a) - score(b)).slice(0, max);
}

const ROUTE_DECL =
  /\.(?:get|post|put|patch|delete|all|use|route)\s*\(|^\s*@\w+\.(?:route|get|post|put|patch|delete)\b/;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PARAM = "(?::[\\w$]+|\\{[\\w$]+\\}|<(?:\\w+:)?\\w+>|\\$\\{[^}]+\\})";

/**
 * A route path as it would appear in source: ":id" matches ":param", "{param}", "<param>".
 * `loose` also lets a concrete segment ("p_olive") match a declared parameter, the way the
 * router does, for raw paths reported before the router ran (body parser errors).
 */
function routePattern(segs: string[], loose: boolean): RegExp {
  const body = segs
    .map((s) => (s.startsWith(":") ? PARAM : loose ? `(?:${esc(s)}|${PARAM})` : esc(s)))
    .join("/");
  return new RegExp(`["'\`]/${body}/?["'\`]`);
}

/** At least one fixed segment matched literally, so "/:a/:b" doesn't match every path. */
function hasLiteral(match: string, segs: string[]): boolean {
  return segs.some((s) => !s.startsWith(":") && new RegExp(`/${esc(s)}(?=[/"'\`])`).test(match));
}

/**
 * The 1-based line where `content` declares `route`, or null. Tries the full path first, then
 * shorter tails (for routers mounted under a prefix), never just a lone parameter. Literal
 * matches win over matching concrete segments against parameters.
 */
export function findRouteLine(
  route: string,
  content: string,
): { line: number; exact: boolean } | null {
  const segs = route.split("/").filter(Boolean);
  const lines = content.split("\n");
  for (const loose of [false, true]) {
    for (let start = 0; start < segs.length; start++) {
      const tail = segs.slice(start);
      if (tail.every((s) => s.startsWith(":"))) break;
      const re = routePattern(tail, loose);
      const i = lines.findIndex((l) => {
        const m = re.exec(l);
        return !!m && hasLiteral(m[0], tail);
      });
      if (i !== -1) return { line: i + 1, exact: start === 0 };
    }
  }
  return null;
}

/**
 * Relative modules whose imported names `snippet` uses, resolved against `allPaths`.
 * Type-only imports don't count: the model needs the code that runs.
 */
export function modulesUsedIn(
  path: string,
  content: string,
  snippet: string,
  allPaths: string[],
  opts: { callsOnly?: boolean; dataOnly?: boolean } = {},
): string[] {
  // A call that computes something, not `throw notFound(...)` or `new HttpError(...)`, and not a
  // shared object like `prisma.order` or `config.port`.
  const called = (n: string) =>
    new RegExp(`(?<!\\bthrow\\s+|\\bnew\\s+|\\.)\\b${esc(n)}\\s*(?:<[^>()]*>)?\\(`).test(snippet);
  // Data read, not called: a table looked up by key (`WAREHOUSES[code]`) or a constant
  // (`MAX_PARCEL_GRAMS`). Member access on a shared object (`prisma.order`) still doesn't count.
  const read = (n: string) =>
    new RegExp(`(?<!\\.)\\b${esc(n)}\\s*\\[`).test(snippet) ||
    (/^[A-Z][A-Z0-9_]*$/.test(n) && new RegExp(`(?<!\\.)\\b${esc(n)}\\b(?!\\s*\\()`).test(snippet));
  const used = (n: string) =>
    opts.callsOnly
      ? called(n)
      : opts.dataOnly
        ? read(n)
        : new RegExp(`\\b${esc(n)}\\b`).test(snippet);
  const dir = path.split("/").slice(0, -1);
  const found: string[] = [];
  for (const m of content.matchAll(
    /import\s+(type\s+)?\{([^}]+)\}\s+from\s+["'](\.{1,2}\/[^"']+)["']/g,
  )) {
    if (m[1]) continue;
    const names = m[2]!
      .split(",")
      .filter((n) => !/^\s*type\s/.test(n))
      .map((n) =>
        n
          .trim()
          .split(/\s+as\s+/)
          .pop()!
          .trim(),
      )
      .filter(Boolean);
    if (!names.some(used)) continue;
    const parts = [...dir];
    for (const seg of m[3]!.split("/")) {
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

/**
 * Relative modules the handler calls: the line declaring the route and the next few, up to the
 * next route declaration.
 */
export function handlerModules(
  path: string,
  content: string,
  line: number,
  allPaths: string[],
  window = 8,
): string[] {
  const after = content.split("\n").slice(line - 1, line - 1 + window);
  const next = after.findIndex((l, i) => i > 0 && ROUTE_DECL.test(l));
  return modulesUsedIn(
    path,
    content,
    (next === -1 ? after : after.slice(0, next)).join("\n"),
    allPaths,
  );
}

/**
 * Relative modules called in the lines leading up to a failing line: values computed there
 * (a discount, a parsed date) often come from a helper that isn't on the stack anymore.
 */
export function calleesBefore(
  path: string,
  content: string,
  failingLine: number,
  allPaths: string[],
  above = 15,
): string[] {
  return modulesUsedIn(path, content, leadingUp(content, failingLine, above), allPaths, {
    callsOnly: true,
  });
}

/**
 * Relative modules whose data the lines leading up to a failing line read: a lookup table or a
 * constant (`WAREHOUSES[code]`, `CATALOG[sku]`, `MAX_PARCEL_GRAMS`). Whether the code fails often
 * depends on what's in them, and a regression test needs their real values, not invented ones.
 */
export function dataBefore(
  path: string,
  content: string,
  failingLine: number,
  allPaths: string[],
  above = 15,
): string[] {
  return modulesUsedIn(path, content, leadingUp(content, failingLine, above), allPaths, {
    dataOnly: true,
  });
}

/** The failing line, the `above` lines before it and the next one, without import lines. */
function leadingUp(content: string, failingLine: number, above: number) {
  return content
    .split("\n")
    .slice(Math.max(0, failingLine - 1 - above), failingLine + 2)
    .filter((l) => !/^\s*(?:import|export\s+\{[^}]*\}\s+from)\b/.test(l))
    .join("\n");
}
