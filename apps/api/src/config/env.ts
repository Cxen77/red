import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

/** .env.example ships placeholders; copying them unchanged would give every install the same keys. */
const secret = (name: string) =>
  z
    .string()
    .min(32, `${name} must be at least 32 characters`)
    .refine((v) => !v.toLowerCase().includes("change-me"), {
      message: `${name} is still the example value. Generate one with: openssl rand -hex 32`,
    });

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  /** Falls back to PORT (set by hosts such as Render), then 4000. */
  API_PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.url().default("http://localhost:3000"),
  ENCRYPTION_KEY: secret("ENCRYPTION_KEY"),
  SESSION_SECRET: secret("SESSION_SECRET"),
  /** Let people other than the first user create accounts (each gets their own workspace). */
  ALLOW_SIGNUP: bool.default(false),
  /**
   * A shared instance that strangers sign up to (usehotfix.com). Turns on the checks a
   * public multi-tenant deployment needs: an env-provided GitHub App, the E2B sandbox, HTTPS,
   * public-only outbound URLs and per-workspace limits. Self-hosted instances leave it off.
   */
  HOSTED: bool.default(false),
  RUN_WORKER_IN_PROCESS: bool.default(true),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  /**
   * Express "trust proxy". Off by default: the web app forwards X-Forwarded-For untouched, so
   * trusting it would let clients fake their IP and dodge rate limits. Set to "1" when a reverse
   * proxy that sets X-Forwarded-For (Caddy, Nginx, Cloudflare) sits in front of the web app.
   */
  TRUST_PROXY: z.string().default("false"),
  /**
   * After a fix is merged: errors in the first FIX_GRACE_MINUTES are ignored (the deploy may not
   * be out yet); if none arrive within FIX_VERIFY_MINUTES the fix is marked verified.
   */
  FIX_GRACE_MINUTES: z.coerce.number().int().min(0).max(1440).default(10),
  FIX_VERIFY_MINUTES: z.coerce.number().int().min(5).max(10080).default(60),
  /**
   * Recovery needs this many requests on the incident's route after the release with the fix
   * went live; quiet only counts when the path was used. Until then Hotfix keeps waiting, for at
   * most FIX_VERIFY_MAX_WAIT_HOURS, then leaves the incident for a person to close.
   */
  FIX_VERIFY_MIN_REQUESTS: z.coerce.number().int().min(0).max(1_000_000).default(10),
  FIX_VERIFY_MAX_WAIT_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  /**
   * Sandbox for reproductions and checks. "e2b" uses each workspace's E2B key (Settings).
   * "docker" runs a throwaway local container instead (self-hosting, development); the API or
   * worker needs access to a Docker daemon.
   */
  SANDBOX_RUNNER: z.enum(["e2b", "docker"]).default("e2b"),
  /** Image for the Docker sandbox. It needs sh and tar, plus whatever the project's commands use. */
  SANDBOX_DOCKER_IMAGE: z.string().min(1).default("node:22-bookworm"),
  // Optional: provide the GitHub App via env instead of the one-click setup.
  GITHUB_APP_ID: z.coerce.number().int().positive().optional(),
  GITHUB_APP_SLUG: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  /**
   * Hosted billing with Polar: set all three (and HOSTED=true) to sell subscriptions. The
   * product is the monthly subscription product made in Polar's dashboard. Without them a
   * hosted instance stays locked: people can sign in, but no workspace has access.
   */
  POLAR_ACCESS_TOKEN: z.string().optional(),
  POLAR_WEBHOOK_SECRET: z.string().optional(),
  POLAR_PRODUCT_ID: z.string().optional(),
  /** "sandbox" uses sandbox-api.polar.sh with test cards; "production" takes real payments. */
  POLAR_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
  /** Hosted only: PostHog project key for product analytics. Unset means nothing is sent. */
  POSTHOG_KEY: z.string().optional(),
  POSTHOG_HOST: z.string().url().default("https://eu.i.posthog.com"),
});

const POLAR_VARS = ["POLAR_ACCESS_TOKEN", "POLAR_WEBHOOK_SECRET", "POLAR_PRODUCT_ID"] as const;

export type Env = z.infer<typeof schema>;

function isPublicHost(hostname: string): boolean {
  return !/^(localhost|127\.|0\.0\.0\.0$|\[::1\]$)/.test(hostname);
}

/** TRUST_PROXY as Express takes it: false, true, a hop count, or a list of addresses. */
export function parseTrustProxy(raw: string): boolean | number | string {
  const v = raw.trim().toLowerCase();
  if (v === "" || v === "false") return false;
  if (v === "true") return true;
  if (/^-?\d+$/.test(v)) return Number(v) > 0 ? Number(v) : false;
  return raw.trim();
}

/** Settings a hosted instance can't run without. Returns one message per problem. */
function hostedProblems(e: Env): string[] {
  const problems: string[] = [];
  if (e.NODE_ENV !== "production")
    problems.push("NODE_ENV: must be production (session cookies are only Secure there)");
  if (e.SANDBOX_RUNNER !== "e2b")
    problems.push("SANDBOX_RUNNER: must be e2b (a Docker sandbox isn't safe on a shared instance)");
  if (
    !e.GITHUB_APP_ID ||
    !e.GITHUB_APP_SLUG ||
    !e.GITHUB_CLIENT_ID ||
    !e.GITHUB_CLIENT_SECRET ||
    !e.GITHUB_APP_PRIVATE_KEY
  )
    problems.push(
      "GITHUB_APP_*: set GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and GITHUB_APP_PRIVATE_KEY",
    );
  const app = new URL(e.APP_URL);
  if (app.protocol !== "https:" || !isPublicHost(app.hostname))
    problems.push("APP_URL: must be a public https address");
  // A hop count only: "true" would trust whatever X-Forwarded-For a client sends.
  const proxy = parseTrustProxy(e.TRUST_PROXY);
  if (typeof proxy !== "number")
    problems.push("TRUST_PROXY: set it to the number of proxies in front of the API, such as 1");
  if (!e.ALLOW_SIGNUP) problems.push("ALLOW_SIGNUP: must be true");
  return problems;
}

export type ParsedEnv = { ok: true; env: Env } | { ok: false; issues: string[] };

/** Validates raw variables. Pure, so tests can feed it any combination. */
export function parseEnv(raw: Record<string, string | undefined>): ParsedEnv {
  // docker compose passes unset variables as empty strings; treat those (and blanks) as unset.
  const vars = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v != null && v.trim() !== ""),
  );
  const parsed = schema.safeParse({
    ...vars,
    API_PORT: vars.API_PORT ?? vars.PORT,
    // Treat unset booleans as their defaults rather than "false".
    ALLOW_SIGNUP: vars.ALLOW_SIGNUP ?? "false",
    RUN_WORKER_IN_PROCESS: vars.RUN_WORKER_IN_PROCESS ?? "true",
    HOSTED: vars.HOSTED ?? "false",
  });
  if (!parsed.success)
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  const polarSet = POLAR_VARS.filter((k) => parsed.data[k]);
  if (polarSet.length > 0 && polarSet.length < POLAR_VARS.length)
    return {
      ok: false,
      issues: [`POLAR_*: set all of ${POLAR_VARS.join(", ")}, or none`],
    };
  if (polarSet.length > 0 && !parsed.data.HOSTED)
    return { ok: false, issues: ["POLAR_*: billing only runs with HOSTED=true"] };
  // Product analytics belongs to the hosted instance only. Self-hosted installs send just the
  // anonymous usage stats in lib/telemetry.ts.
  if (parsed.data.POSTHOG_KEY && !parsed.data.HOSTED)
    return { ok: false, issues: ["POSTHOG_KEY: analytics only runs with HOSTED=true"] };
  if (parsed.data.HOSTED) {
    const problems = hostedProblems(parsed.data);
    if (problems.length) return { ok: false, issues: problems.map((p) => `HOSTED=true, ${p}`) };
  }
  return { ok: true, env: parsed.data };
}

function load(): Env {
  const result = parseEnv(process.env);
  if (!result.ok) {
    const issues = result.issues.map((i) => `  • ${i}`).join("\n");
    console.error(`\n✖ Invalid environment configuration:\n${issues}\n\nSee .env.example\n`);
    process.exit(1);
  }
  return result.env;
}

export const env = load();

export const isProd = env.NODE_ENV === "production";
/** Running as the shared hosted instance (see HOSTED). A function so tests can flip env.HOSTED. */
export const isHosted = (): boolean => env.HOSTED;
/** Subscriptions can be bought (hosted, with the POLAR_* variables set). */
export const billingEnabled = (): boolean => env.HOSTED && !!env.POLAR_ACCESS_TOKEN;

/** TRUST_PROXY parsed for Express: false / true / hop count / list of addresses. */
export const trustProxy = parseTrustProxy(env.TRUST_PROXY);
export const appUrl = env.APP_URL.replace(/\/+$/, "");
/** True when APP_URL is reachable from the internet (affects Telegram URL buttons etc). */
export const isPublicAppUrl = isPublicHost(new URL(appUrl).hostname);
