/**
 * Routes: "/users/123/orders?page=2" → "/users/:id/orders", so requests and errors for the
 * same endpoint group together.
 */

const METHOD = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/i;

const ID_SEGMENT = [
  /^\d+$/, // 123
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // uuid
  /^[0-9a-f]{16,}$/i, // hex ids, hashes
  /^c[a-z0-9]{20,}$/, // cuid
  /^[0-9A-HJKMNP-TV-Z]{26}$/, // ulid
  /^[A-Za-z0-9_-]{21,}$/, // nanoid-ish / base64 tokens
];

function isIdSegment(seg: string): boolean {
  if (ID_SEGMENT.some((r) => r.test(seg))) return true;
  // Mixed letters and digits like "ord_8f2k1x" or "a1b2c3d4".
  return /\d/.test(seg) && /[a-z]/i.test(seg) && seg.length >= 8 && !/^v\d+$/i.test(seg);
}

/** Path only, ids replaced with ":id", no trailing slash. Returns null for non-paths. */
export function normalizeRoute(input: string | null | undefined): string | null {
  if (!input) return null;
  let path = input.trim().replace(METHOD, "");
  try {
    if (/^https?:\/\//i.test(path)) path = new URL(path).pathname;
  } catch {
    return null;
  }
  path = path.split(/[?#]/)[0] ?? "";
  if (!path.startsWith("/")) return null;
  const segs = path
    .split("/")
    .filter(Boolean)
    .map((s) => {
      let seg = s;
      try {
        seg = decodeURIComponent(s);
      } catch {}
      return isIdSegment(seg) ? ":id" : seg.slice(0, 60);
    });
  return `/${segs.join("/")}`.slice(0, 200);
}

/** "POST /api/checkout" when the method is known, else the route alone. */
export function routeLabel(route: string, method?: string | null): string {
  return method ? `${method.toUpperCase()} ${route}` : route;
}

/** The HTTP method at the start of a "POST /path" style string, if any. */
export function methodOf(input: string | null | undefined): string | null {
  const m = input ? METHOD.exec(input.trim()) : null;
  return m?.[1]?.toUpperCase() ?? null;
}

/**
 * Source files that likely handle a route in common frameworks (Next.js app and pages router,
 * SvelteKit, Remix-style flat routes). Dynamic segments ("[id]", "$id", "[...slug]") match ":id".
 */
export function filesForRoute(route: string, allPaths: string[], max = 3): string[] {
  const segs = route.split("/").filter(Boolean);
  if (segs.length === 0) return [];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const seg = (s: string) =>
    s === ":id" ? "(?:\\[[^/]+\\]|\\$[^/]+|\\([^/]+\\))" : `(?:${esc(s)}|\\[[^/]+\\]|\\$[^/]+)`;
  const body = segs.map(seg).join("/");
  const patterns = [
    new RegExp(`(?:^|/)app/(?:\\([^/]+\\)/)*${body}/(?:route|page)\\.[jt]sx?$`),
    new RegExp(`(?:^|/)pages/${body}(?:/index)?\\.[jt]sx?$`),
    new RegExp(`(?:^|/)routes/${body}/\\+(?:server|page\\.server)\\.[jt]s$`),
    new RegExp(`(?:^|/)routes/${segs.map(seg).join("\\.")}\\.[jt]sx?$`),
  ];
  const hits = allPaths.filter(
    (p) => patterns.some((r) => r.test(p)) && !p.includes("node_modules"),
  );
  return hits.slice(0, max);
}
