/**
 * Demo data: `bun run db:seed` (from the repo root).
 * Creates a demo user (SEED_EMAIL, default demo@hotfix.dev) with a project full of incidents in
 * every pipeline stage. Sign in with the GitHub account that has that email to see it.
 * Re-running replaces the demo workspace; other accounts are untouched.
 */
import { type FileEdit, formatShortId, type Severity, shortSlug } from "@hotfix/shared";
import { extractErrors, fingerprint, formatCulprit, topFrame } from "@hotfix/shared/logs";
import { applyEdits, toUnifiedDiff } from "@hotfix/shared/patch";
import { createPrismaClient, type IncidentStage, type Prisma } from "../src/index";

const prisma = createPrismaClient();
// Set SEED_EMAIL to your GitHub email: signing in with GitHub then links to the demo user.
const DEMO_EMAIL = process.env.SEED_EMAIL ?? "demo@hotfix.dev";
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();

interface Scenario {
  stack: string;
  title: string;
  severity: Severity;
  stage: IncidentStage;
  status?: "open" | "resolved" | "ignored";
  occurrences: number;
  firstSeenAgo: number;
  lastSeenAgo: number;
  env?: string;
  analysis?: {
    summary: string;
    rootCause: string;
    category: string;
    confidence: number;
    suspectCommit?: string;
    manualSteps?: string[];
    failed?: string;
  };
  fix?: {
    explanation: string;
    file: string;
    before: string;
    edits: FileEdit[];
    status: "ready" | "pr_open" | "merged";
    prNumber?: number;
    /** The regression test the model wrote, and whether the sandbox reproduced the failure. */
    test: { path: string; content: string };
    reproduced: boolean;
  };
}

const AUTH_TS = `import { cookies } from "next/headers";
import { db } from "./db";

export async function getUser() {
  const session = await getSession();
  return db.user.findUnique({ where: { email: session.user.email } });
}

async function getSession() {
  const token = (await cookies()).get("session")?.value;
  return token ? db.session.findUnique({ where: { token }, include: { user: true } }) : null;
}
`;

const CART_TS = `export interface CartItem {
  price: number;
  quantity: number;
}

export function calcTotal(items: CartItem[]): number {
  return items.map((i) => i.price * i.quantity).reduce((a, b) => a + b);
}
`;

const WEBHOOK_TS = `import { stripe } from "./stripe";

export async function handleWebhook(body: string, signature: string) {
  const event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === "invoice.paid") {
    const invoice = event.data.object;
    await markPaid(invoice.customer as string, invoice.lines.data[0].price.id);
  }
}

async function markPaid(customerId: string, priceId: string) {
  /* … */
}
`;

/** What the sandbox found, in the shape reproduce.ts stores (Reproduction). */
function demoReproduction(s: Scenario) {
  const fix = s.fix!;
  const revision = s.analysis?.suspectCommit ?? "4be91c0d2a7e";
  const errorLine = s.stack.split("\n")[0]!;
  const runs = (exitCode: number, matched: boolean) =>
    Array.from({ length: 3 }, () => ({ exitCode, matched }));
  const before = {
    status: "failed",
    runs: runs(1, fix.reproduced),
    output: fix.reproduced
      ? ` FAIL  ${fix.test.path}\n${errorLine}\n\n Test Files  1 failed (1)\n      Tests  1 failed (1)`
      : ` FAIL  ${fix.test.path}\nTypeError: stripe.webhooks.constructEvent is not a function\n\n Test Files  1 failed (1)`,
  };
  return {
    status: fix.reproduced ? "reproduced" : "different_failure",
    summary: fix.reproduced
      ? `Reproduced: the regression test failed 3/3 times on ${revision.slice(0, 7)} with the production error, and passed 3/3 times with the patch`
      : `Original failure not reproduced: the test failed, but not with the production error on ${revision.slice(0, 7)}`,
    revision,
    revisionSource: s.analysis?.suspectCommit ? "release" : "default_branch",
    testPath: fix.test.path,
    runner: "Docker",
    before,
    after: fix.reproduced
      ? {
          status: "passed",
          runs: runs(0, false),
          output: ` ✓ ${fix.test.path} (1 test)\n\n Test Files  1 passed (1)\n      Tests  1 passed (1)`,
        }
      : null,
    at: new Date(now).toISOString(),
  };
}

const SCENARIOS: Scenario[] = [
  {
    stack: `TypeError: Cannot read properties of null (reading 'user')
    at getUser (/var/task/src/lib/auth.ts:6:58)
    at async DashboardPage (/var/task/src/app/dashboard/page.tsx:12:16)`,
    title: "Dashboard crashes for logged-out visitors",
    severity: "high",
    stage: "pr_open",
    occurrences: 214,
    firstSeenAgo: 3 * HOUR,
    lastSeenAgo: 2 * MIN,
    analysis: {
      summary: "Anyone opening /dashboard without a session gets a 500 instead of the login page.",
      rootCause:
        "`getUser()` in `src/lib/auth.ts` dereferences `session.user` without checking that `getSession()` found a session. Commit `a91f2c4` made `/dashboard` reachable without the auth middleware, so logged-out requests now reach this code with `session === null`.",
      category: "null-reference",
      confidence: 0.93,
      suspectCommit: "a91f2c4e8d1b7f3a",
    },
    fix: {
      explanation:
        "Return `null` when there's no session so the page's existing `if (!user) redirect('/login')` branch runs.",
      file: "src/lib/auth.ts",
      before: AUTH_TS,
      edits: [
        {
          path: "src/lib/auth.ts",
          search:
            "  const session = await getSession();\n  return db.user.findUnique({ where: { email: session.user.email } });",
          replace:
            "  const session = await getSession();\n  if (!session?.user) return null;\n  return db.user.findUnique({ where: { email: session.user.email } });",
        },
      ],
      status: "pr_open",
      prNumber: 142,
      reproduced: true,
      test: {
        path: "src/lib/auth.logged-out.test.ts",
        content: `import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

describe("getUser without a session", () => {
  it("returns null instead of throwing, so the page redirects to /login", async () => {
    const { getUser } = await import("./auth");
    await expect(getUser()).resolves.toBeNull();
  });
});
`,
      },
    },
  },
  {
    stack: `TypeError: Reduce of empty array with no initial value
    at Array.reduce (<anonymous>)
    at calcTotal (/var/task/src/lib/cart.ts:7:52)
    at POST (/var/task/src/app/api/checkout/route.ts:21:17)`,
    title: "Checkout fails on an empty cart",
    severity: "critical",
    stage: "recovered",
    status: "resolved",
    occurrences: 58,
    firstSeenAgo: 2 * DAY,
    lastSeenAgo: 2 * DAY - 40 * MIN,
    analysis: {
      summary:
        "Checkout returns 500 when the cart is empty, which also breaks the 'clear cart' flow.",
      rootCause:
        "`calcTotal()` calls `reduce` without an initial value; for an empty array that throws.",
      category: "logic",
      confidence: 0.97,
      suspectCommit: "7c1e9a02bb31",
    },
    fix: {
      explanation: "Pass `0` as the initial value so an empty cart totals to zero.",
      file: "src/lib/cart.ts",
      before: CART_TS,
      edits: [
        {
          path: "src/lib/cart.ts",
          search: ".reduce((a, b) => a + b);",
          replace: ".reduce((a, b) => a + b, 0);",
        },
      ],
      status: "merged",
      prNumber: 138,
      reproduced: true,
      test: {
        path: "src/lib/cart.empty.test.ts",
        content: `import { expect, it } from "vitest";
import { calcTotal } from "./cart";

it("totals an empty cart to zero", () => {
  expect(calcTotal([])).toBe(0);
});
`,
      },
    },
  },
  {
    stack: `TypeError: Cannot read properties of undefined (reading 'price')
    at handleWebhook (/var/task/src/lib/billing.ts:7:62)
    at POST (/var/task/src/app/api/stripe/route.ts:9:3)`,
    title: "Stripe webhook crashes on invoices without line items",
    severity: "high",
    stage: "fix_ready",
    occurrences: 12,
    firstSeenAgo: 9 * HOUR,
    lastSeenAgo: 25 * MIN,
    analysis: {
      summary:
        "Zero-amount invoices (e.g. 100% coupons) have no line items, so the webhook throws and Stripe retries forever.",
      rootCause:
        "`handleWebhook` reads `invoice.lines.data[0].price.id` unconditionally. Invoices fully covered by a coupon arrive with `lines.data = []`.",
      category: "data",
      confidence: 0.86,
    },
    fix: {
      explanation:
        "Skip invoices without a priced line item instead of throwing, so Stripe stops retrying.",
      file: "src/lib/billing.ts",
      before: WEBHOOK_TS,
      edits: [
        {
          path: "src/lib/billing.ts",
          search: "    await markPaid(invoice.customer as string, invoice.lines.data[0].price.id);",
          replace:
            "    const priceId = invoice.lines.data[0]?.price?.id;\n    if (!priceId) return;\n    await markPaid(invoice.customer as string, priceId);",
        },
      ],
      status: "ready",
      reproduced: false,
      test: {
        path: "src/lib/billing.coupon.test.ts",
        content: `import { expect, it } from "vitest";
import { handleWebhook } from "./billing";

it("ignores invoices fully covered by a coupon", async () => {
  await expect(handleWebhook(JSON.stringify({ type: "invoice.paid" }), "sig")).resolves.toBeUndefined();
});
`,
      },
    },
  },
  {
    stack: `Error: connect ECONNREFUSED 10.0.3.12:6379
    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16)`,
    title: "Redis connection refused in production",
    severity: "critical",
    stage: "diagnosed",
    occurrences: 1312,
    firstSeenAgo: 50 * MIN,
    lastSeenAgo: 1 * MIN,
    analysis: {
      summary:
        "The API can't reach Redis, so rate limiting and sessions are failing for every request.",
      rootCause:
        "This is environmental: nothing in the repo changed recently around Redis. The host `10.0.3.12` refuses connections: the instance is down or was replaced with a new IP.",
      category: "infrastructure",
      confidence: 0.78,
      manualSteps: [
        "Check the Redis instance status in your cloud console",
        "If it was recreated, update REDIS_URL and redeploy",
        "Consider a fallback so sessions degrade gracefully when Redis is down",
      ],
    },
  },
  {
    stack: `PrismaClientKnownRequestError: Unique constraint failed on the fields: (\`email\`)
    at signup (/var/task/src/app/api/signup/route.ts:18:5)`,
    title: "PrismaClientKnownRequestError: Unique constraint failed on the fields: (`email`)",
    severity: "medium",
    stage: "analyzing",
    occurrences: 7,
    firstSeenAgo: 4 * MIN,
    lastSeenAgo: 1 * MIN,
  },
  {
    stack: `RangeError: Invalid time value
    at formatDate (/var/task/src/lib/format.ts:12:10)
    at InvoiceRow (/var/task/src/components/invoice-row.tsx:22:14)`,
    title: "RangeError: Invalid time value",
    severity: "low",
    stage: "failed",
    occurrences: 3,
    firstSeenAgo: 6 * DAY,
    lastSeenAgo: 4 * DAY,
    analysis: {
      summary: "",
      rootCause: "",
      category: "",
      confidence: 0,
      failed: "Anthropic rate limit hit after 3 retries. Click Re-analyze to try again.",
    },
  },
  {
    stack: `Error: ResizeObserver loop completed with undelivered notifications.`,
    title: "ResizeObserver loop completed with undelivered notifications",
    severity: "low",
    stage: "idle",
    status: "ignored",
    occurrences: 940,
    firstSeenAgo: 12 * DAY,
    lastSeenAgo: 3 * HOUR,
    env: "preview",
  },
];

async function main() {
  const existing = await prisma.user.findUnique({
    where: { email: DEMO_EMAIL },
    include: { memberships: true },
  });
  if (existing) {
    await prisma.workspace.deleteMany({
      where: { id: { in: existing.memberships.map((m) => m.workspaceId) } },
    });
    await prisma.user.delete({ where: { id: existing.id } });
  }

  const user = await prisma.user.create({
    data: {
      email: DEMO_EMAIL,
      name: "Demo Dev",
      emailVerified: true,
    },
  });
  const workspace = await prisma.workspace.create({
    data: {
      name: "Acme",
      members: { create: { userId: user.id, role: "owner" } },
      settings: { create: {} },
    },
  });
  const project = await prisma.project.create({
    data: {
      workspaceId: workspace.id,
      name: "acme-shop",
      slug: "acme-shop",
      repoOwner: "acme",
      repoName: "shop",
      ingestKey: `hf_demo_${Math.random().toString(36).slice(2, 12)}`,
      environments: [],
      ignorePatterns: [],
      lastEventAt: new Date(now - MIN),
    },
  });
  await prisma.project.create({
    data: {
      workspaceId: workspace.id,
      name: "acme-api",
      slug: "acme-api",
      repoOwner: "acme",
      repoName: "api",
      ingestKey: `hf_demo_${Math.random().toString(36).slice(2, 12)}`,
      pathPrefix: "apps/api",
      autoOpenPr: false,
    },
  });

  let seq = 0;
  for (const s of SCENARIOS) {
    seq++;
    const [err] = extractErrors(s.stack);
    if (!err) throw new Error(`Seed stack did not parse: ${s.title}`);
    const firstSeenAt = new Date(now - s.firstSeenAgo);
    const lastSeenAt = new Date(now - s.lastSeenAgo);
    const incident = await prisma.incident.create({
      data: {
        workspaceId: workspace.id,
        projectId: project.id,
        seq,
        fingerprint: fingerprint(err),
        title: s.title,
        errorType: err.errorType,
        message: err.message,
        culprit: formatCulprit(topFrame(err.frames)),
        status: s.status ?? "open",
        stage: s.stage,
        severity: s.severity,
        environment: s.env ?? "production",
        occurrences: s.occurrences,
        firstSeenAt,
        lastSeenAt,
        resolvedAt: s.status === "resolved" ? lastSeenAt : null,
      },
    });

    // Event samples spread between first and last seen.
    const samples = Math.min(s.occurrences, 12);
    await prisma.event.createMany({
      data: Array.from({ length: samples }, (_, i) => ({
        incidentId: incident.id,
        projectId: project.id,
        level: "error" as const,
        source: i % 3 === 0 ? ("sentry" as const) : ("vercel" as const),
        message: err.message,
        errorType: err.errorType,
        stack: err.stack,
        frames: err.frames as unknown as Prisma.InputJsonValue,
        environment: s.env ?? "production",
        // The commit production ran: the suspect commit when Hotfix found one.
        release: s.analysis?.suspectCommit ?? "dpl_8f3k2m1x",
        service: "acme-shop",
        url: "https://shop.acme.dev/dashboard",
        metadata: { requestId: `req_${i}${seq}`, statusCode: 500 },
        occurredAt: new Date(
          lastSeenAt.getTime() -
            ((lastSeenAt.getTime() - firstSeenAt.getTime()) * i) / Math.max(1, samples - 1),
        ),
        receivedAt: new Date(
          lastSeenAt.getTime() -
            ((lastSeenAt.getTime() - firstSeenAt.getTime()) * i) / Math.max(1, samples - 1),
        ),
      })),
    });

    const activity: { type: string; message: string; at: number; actor?: string }[] = [
      { type: "incident.created", message: "First seen via vercel", at: firstSeenAt.getTime() },
    ];

    if (s.analysis) {
      const failed = !!s.analysis.failed;
      const analysis = await prisma.analysis.create({
        data: {
          incidentId: incident.id,
          status: failed ? "failed" : "completed",
          provider: "anthropic",
          model: "claude-opus-5-5",
          title: failed ? null : s.title,
          summary: failed ? null : s.analysis.summary,
          rootCause: failed ? null : s.analysis.rootCause,
          category: failed ? null : s.analysis.category,
          confidence: failed ? null : s.analysis.confidence,
          suspectCommit: s.analysis.suspectCommit ?? null,
          manualSteps: s.analysis.manualSteps ?? [],
          filesInspected: s.fix ? [s.fix.file, "package.json"] : ["src/lib/redis.ts"],
          error: s.analysis.failed ?? null,
          durationMs: 18_400 + seq * 1700,
          inputTokens: 21_000 + seq * 1300,
          outputTokens: 1_400 + seq * 90,
          createdAt: new Date(firstSeenAt.getTime() + 5_000),
          completedAt: new Date(firstSeenAt.getTime() + 25_000),
        },
      });
      activity.push({
        type: "analysis.started",
        message: "Analyzing with claude-opus-5-5",
        at: firstSeenAt.getTime() + 5_000,
      });
      activity.push(
        failed
          ? {
              type: "analysis.failed",
              message: s.analysis.failed!,
              at: firstSeenAt.getTime() + 25_000,
            }
          : {
              type: "analysis.completed",
              message: `Root cause found (${Math.round(s.analysis.confidence * 100)}% confidence)`,
              at: firstSeenAt.getTime() + 25_000,
            },
      );

      if (s.fix) {
        const patched = applyEdits({ [s.fix.file]: s.fix.before }, s.fix.edits);
        const prUrl = s.fix.prNumber ? `https://github.com/acme/shop/pull/${s.fix.prNumber}` : null;
        await prisma.fix.create({
          data: {
            incidentId: incident.id,
            analysisId: analysis.id,
            status: s.fix.status,
            explanation: s.fix.explanation,
            edits: s.fix.edits as unknown as Prisma.InputJsonValue,
            diff: toUnifiedDiff(patched),
            branch: s.fix.prNumber
              ? `hotfix/${formatShortId(seq).toLowerCase()}-${shortSlug(s.title, 40)}`
              : null,
            prNumber: s.fix.prNumber ?? null,
            prUrl,
            createdAt: new Date(firstSeenAt.getTime() + 26_000),
            mergedAt: s.fix.status === "merged" ? new Date(firstSeenAt.getTime() + 38 * MIN) : null,
            testPath: s.fix.test.path,
            testContent: s.fix.test.content,
            reproduction: demoReproduction(s) as unknown as Prisma.InputJsonValue,
            autoOpen: s.fix.reproduced,
            ...(s.fix.prNumber
              ? {
                  ciStatus: "passed",
                  ciSha: "4be91c0",
                  ciSummary: "CI passed (3 checks)",
                  ciChecks: [
                    { name: "typecheck", state: "passed", url: null, details: null },
                    { name: "test", state: "passed", url: null, details: null },
                    { name: "build", state: "passed", url: null, details: null },
                  ],
                }
              : {}),
            ...(s.fix.status === "merged"
              ? {
                  mergeSha: "e3f9a17c2d84",
                  deployedRelease: "e3f9a17c2d84",
                  deployedAt: new Date(firstSeenAt.getTime() + 52 * MIN),
                  outcome: "verified",
                  outcomeAt: new Date(firstSeenAt.getTime() + 112 * MIN),
                }
              : {}),
          },
        });
        activity.push({
          type: "fix.ready",
          message: `Patch ready: ${s.fix.edits.length} edit(s), regression test ${s.fix.test.path}`,
          at: firstSeenAt.getTime() + 26_000,
        });
        activity.push({
          type: s.fix.reproduced ? "fix.reproduced" : "fix.not_reproduced",
          message: demoReproduction(s).summary,
          at: firstSeenAt.getTime() + 29_000,
        });
        if (s.fix.prNumber) {
          activity.push({
            type: "pr.opened",
            message: `Opened PR #${s.fix.prNumber}, waiting for CI`,
            at: firstSeenAt.getTime() + 31_000,
          });
          activity.push({
            type: "ci.passed",
            message: `CI passed on PR #${s.fix.prNumber}`,
            at: firstSeenAt.getTime() + 6 * MIN,
          });
          activity.push({
            type: "notification.sent",
            message: "Notified 1 channel (pr opened)",
            at: firstSeenAt.getTime() + 32_000,
          });
        }
        if (s.fix.status === "merged") {
          activity.push({
            type: "pr.merged",
            message: `Merged PR #${s.fix.prNumber}. Recovery unconfirmed until a release with it runs clean.`,
            at: firstSeenAt.getTime() + 38 * MIN,
            actor: "@demo",
          });
          activity.push({
            type: "fix.deployed",
            message: "Release e3f9a17c2d84 contains the fix; watching for 60 min",
            at: firstSeenAt.getTime() + 52 * MIN,
          });
          activity.push({
            type: "fix.verified",
            message:
              "Recovery confirmed: no new errors in the 60 min after release e3f9a17c2d84 went live, across 1,204 request(s) to /api/checkout",
            at: firstSeenAt.getTime() + 112 * MIN,
          });
        }
      }
    } else if (s.stage === "analyzing") {
      activity.push({
        type: "analysis.started",
        message: "Analyzing with claude-opus-5-5",
        at: firstSeenAt.getTime() + 3_000,
      });
    }
    if (s.status === "ignored")
      activity.push({
        type: "incident.ignored",
        message: "Marked as ignored",
        at: firstSeenAt.getTime() + HOUR,
        actor: "Demo Dev",
      });

    await prisma.activity.createMany({
      data: activity.map((a) => ({
        incidentId: incident.id,
        type: a.type,
        message: a.message,
        actor: a.actor ?? null,
        createdAt: new Date(a.at),
      })),
    });
  }

  // Background noise so the 14-day chart has shape.
  const noisy = await prisma.incident.findFirstOrThrow({
    where: { workspaceId: workspace.id, status: "ignored" },
  });
  const [noiseErr] = extractErrors(SCENARIOS[SCENARIOS.length - 1]!.stack);
  await prisma.event.createMany({
    data: Array.from({ length: 120 }, (_, i) => {
      const t = new Date(now - Math.floor(Math.random() * 13 * DAY) - (i % 5) * HOUR);
      return {
        incidentId: noisy.id,
        projectId: project.id,
        level: "error" as const,
        source: (["vercel", "vercel", "sentry", "cli", "docker", "http"] as const)[i % 6]!,
        message: noiseErr!.message,
        errorType: noiseErr!.errorType,
        frames: [] as unknown as Prisma.InputJsonValue,
        environment: "preview",
        occurredAt: t,
        receivedAt: t,
      };
    }),
  });

  await prisma.workspace.update({ where: { id: workspace.id }, data: { incidentSeq: seq } });
  console.log(
    `✓ Seeded demo workspace. Sign in with the GitHub account whose email is ${DEMO_EMAIL}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
