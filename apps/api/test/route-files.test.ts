import { describe, expect, test } from "bun:test";
import { buildRepoContext, schemaFiles } from "../src/modules/analysis/context";
import {
  calleesBefore,
  dataBefore,
  findRouteLine,
  handlerModules,
  routeCandidates,
} from "../src/modules/analysis/route-files";
import type { GithubClient } from "../src/modules/github/github.client";

const APP = `import express from "express";
import { saveProductImage, imageUpload } from "./catalog/images";
import { confirmOrder, listCustomerOrders } from "./orders/orders";
import { prisma } from "./db";

export function createApp() {
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.put("/products/:id/image", async (req, res) => {
    res.json(await saveProductImage(req.params.id, imageUpload.parse(req.body)));
  });
  app.get("/customers/:id/orders", async (req, res) => {
    res.json({ orders: await listCustomerOrders(req.params.id) });
  });
  return app;
}`;

const FILES: Record<string, string> = {
  "src/app.ts": APP,
  "src/orders/orders.ts": "export async function listCustomerOrders(id: string) { return []; }",
  "src/catalog/images.ts": "export async function saveProductImage() {}",
  "src/observability.ts": "export function requestMetrics(req, res, next) {\n  next();\n}",
  "src/db.ts": "export const prisma = {};",
  "test/orders.test.ts": 'it("x", () => {});',
  "src/checkout/discounts.ts": "export function discountFor() { return 0; }",
  "src/payments/client.ts": "export class PaymentProviderError extends Error {}",
  "src/checkout/checkout.ts": [
    'import { discountFor } from "./discounts";',
    'import { PaymentProviderError } from "../payments/client";',
    'import type { Shipping } from "../shipping/rates";',
    "export async function checkout(deps: { payments: any }, input: any) {",
    "  const discountCents = discountFor(input.discountCode, 100);",
    "  const total = 100 - discountCents;",
    "  return deps.payments.charge({ amountCents: total });",
    "}",
  ].join("\n"),
  "src/shipping/rates.ts": "export interface Shipping {}",
  "prisma/schema.prisma": "model Order {\n  id String @id\n  priceCents Int\n}",
};

function gh(): GithubClient {
  return {
    getBranchSha: async () => "base",
    listFiles: async () => Object.keys(FILES),
    getFile: async (_o: string, _r: string, path: string) => FILES[path] ?? null,
    listCommits: async () => [],
    getCommit: async () => ({ sha: "x", message: "", author: null, date: null, files: [] }),
  } as unknown as GithubClient;
}

const project = { repoOwner: "o", repoName: "r", defaultBranch: "main", pathPrefix: "" };

describe("finding a route's handler by its code", () => {
  test("Express, Flask and router-mounted paths", () => {
    expect(findRouteLine("/customers/:id/orders", APP)).toEqual({ line: 12, exact: true });
    expect(findRouteLine("/users/:id", '@app.route("/users/<int:user_id>")')).toEqual({
      line: 1,
      exact: true,
    });
    // router.get("/:id/orders") mounted under app.use("/customers", router)
    expect(findRouteLine("/customers/:id/orders", 'router.get("/:id/orders", h)')).toEqual({
      line: 1,
      exact: false,
    });
    expect(findRouteLine("/customers/:id", 'router.get("/:id", h)')).toBeNull();
    // A raw path reported before the router ran: concrete ids match declared parameters.
    expect(findRouteLine("/products/p_olive/image", APP)).toEqual({ line: 9, exact: true });
    expect(findRouteLine("/p_olive/x", 'app.get("/:a/:b", h)')).toBeNull();
    expect(findRouteLine("/checkout", 'const url = "/checkout-old";')).toBeNull();
  });

  test("follows the handler into the module it calls", () => {
    expect(handlerModules("src/app.ts", APP, 12, Object.keys(FILES))).toEqual([
      "src/orders/orders.ts",
    ]);
  });

  test("searches server-looking source files first, never tests or dependencies", () => {
    const c = routeCandidates([
      "src/lib/money.ts",
      "src/app.ts",
      "node_modules/express/index.js",
      "test/app.test.ts",
      "src/routes/orders.ts",
    ]);
    expect(c.slice(0, 2).sort()).toEqual(["src/app.ts", "src/routes/orders.ts"]);
    expect(c).not.toContain("node_modules/express/index.js");
    expect(c).not.toContain("test/app.test.ts");
  });

  test("a slow route with no stack trace gets its handler and the function it calls", async () => {
    const ctx = await buildRepoContext(gh(), project, [], "/customers/:id/orders");
    expect(ctx.files.map((f) => f.path)).toEqual(["src/app.ts", "src/orders/orders.ts"]);
    expect(ctx.files[0]!.frameLines).toEqual([12]);
  });

  test("a stack that stops in middleware still gets the route's handler", async () => {
    const ctx = await buildRepoContext(
      gh(),
      project,
      [{ file: "/app/src/observability.ts", line: 2, fn: "requestMetrics", inApp: true }],
      "/products/:id/image",
    );
    expect(ctx.files.map((f) => f.path)).toEqual([
      "src/observability.ts",
      "src/app.ts",
      "src/catalog/images.ts",
    ]);
    expect(ctx.notes.join(" ")).toContain("stops before the handler for /products/:id/image");
  });

  test("helpers called just before the failing line are shown, types aren't", async () => {
    const ctx = await buildRepoContext(gh(), project, [
      { file: "/app/src/checkout/checkout.ts", line: 7, fn: "checkout", inApp: true },
    ]);
    expect(ctx.files.map((f) => f.path)).toEqual([
      "src/checkout/checkout.ts",
      "src/checkout/discounts.ts",
    ]);
  });

  test("only helpers that compute something, not error constructors or shared objects", () => {
    const content = [
      'import { badRequest, HttpError } from "./lib/errors";',
      'import { config } from "./config";',
      'import { prisma } from "./db";',
      'import { discountFor } from "./discounts";',
      "export async function checkout(input: any) {",
      "  if (!input) throw badRequest('empty');",
      "  if (input.x) throw new HttpError(400, 'x');",
      "  const order = await prisma.order.findUnique({});",
      "  const url = config.paymentsUrl;",
      "  const d = discountFor(input.code, 100);",
      "  return charge(url, d);",
      "}",
    ].join("\n");
    const paths = ["src/lib/errors.ts", "src/config.ts", "src/db.ts", "src/discounts.ts"];
    expect(calleesBefore("src/checkout.ts", content, 11, paths)).toEqual(["src/discounts.ts"]);
  });

  test("lookup tables and constants the failing code reads, not shared objects or calls", () => {
    const content = [
      'import { WAREHOUSES, carrierFor } from "../catalog.js";',
      'import { config } from "../config.js";',
      'import { prisma } from "../db.js";',
      'import { MAX_PARCEL_GRAMS } from "./pack.js";',
      'import { rateFor } from "./rates.js";',
      "export function labelFor(parcel, destination) {",
      "  const heavy = parcel.grams > MAX_PARCEL_GRAMS;",
      "  const host = config.labelsUrl;",
      "  const log = prisma.label.create({});",
      "  const cost = rateFor(parcel);",
      "  const origin = WAREHOUSES[parcel.items[0].warehouse];",
      "  return { from: origin.address, heavy, cost, host, log };",
      "}",
    ].join("\n");
    const paths = [
      "src/catalog.js",
      "src/config.js",
      "src/db.js",
      "src/shipping/pack.js",
      "src/shipping/rates.js",
    ];
    // WAREHOUSES is indexed and MAX_PARCEL_GRAMS is a constant; config and prisma are shared
    // objects, and rateFor is a call (calleesBefore's job).
    expect(dataBefore("src/shipping/labels.js", content, 11, paths)).toEqual([
      "src/catalog.js",
      "src/shipping/pack.js",
    ]);
  });

  test("the context includes the data the failing line looked up", async () => {
    const repo: Record<string, string> = {
      "src/catalog.js": 'export const WAREHOUSES = { rno: { code: "RNO" } };',
      "src/shipping/labels.js": [
        'import { WAREHOUSES } from "../catalog.js";',
        "export function labelFor(parcel) {",
        "  const origin = WAREHOUSES[parcel.items[0].warehouse];",
        "  return origin.code;",
        "}",
      ].join("\n"),
    };
    const client = {
      getBranchSha: async () => "abc1234",
      listFiles: async () => Object.keys(repo),
      getFile: async (_o: string, _r: string, path: string) => repo[path] ?? null,
      listCommits: async () => [],
    } as unknown as GithubClient;
    const ctx = await buildRepoContext(client, project, [
      { file: "src/shipping/labels.js", line: 3, fn: "labelFor", inApp: true },
    ]);
    expect(ctx.files.map((f) => f.path)).toEqual(["src/shipping/labels.js", "src/catalog.js"]);
    expect(ctx.trace.some((s) => s.detail === "data read in src/shipping/labels.js")).toBe(true);
  });

  test("the data model comes along, read-only", async () => {
    const ctx = await buildRepoContext(gh(), project, []);
    expect(ctx.schema).toEqual([
      { path: "prisma/schema.prisma", content: FILES["prisma/schema.prisma"]! },
    ]);
    expect(ctx.files.map((f) => f.path)).not.toContain("prisma/schema.prisma");
    expect(schemaFiles(["app/models.py", "src/x.ts"])).toEqual(["app/models.py"]);
    expect(schemaFiles(["src/db/schema.ts"])).toEqual(["src/db/schema.ts"]);
  });
});
