import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { env } from "../src/config/env";
import { HttpError } from "../src/lib/errors";
import {
  createCheckout,
  createPortalLink,
  orderSubscriptionId,
  planFor,
  revokeSubscription,
  verifyWebhook,
} from "../src/modules/billing/polar";

const key = Buffer.from("test-signing-key-test-signing-key");
const secret = `whsec_${key.toString("base64")}`;
const body = Buffer.from(JSON.stringify({ type: "subscription.active", data: {} }));
const now = 1_800_000_000_000;
const ts = String(now / 1000);
const sign = (id: string, t: string, b: Buffer, k = key) =>
  `v1,${createHmac("sha256", k).update(`${id}.${t}.`).update(b).digest("base64")}`;

describe("verifyWebhook", () => {
  test("accepts a correct Standard Webhooks signature", () => {
    const headers = { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, body) };
    expect(verifyWebhook(secret, headers, body, now)).toBe(true);
  });

  test("accepts any matching signature in a rotated list", () => {
    const signature = `v1,AAAA ${sign("msg_1", ts, body)}`;
    expect(verifyWebhook(secret, { id: "msg_1", timestamp: ts, signature }, body, now)).toBe(true);
  });

  test("rejects a changed body, id, wrong key or old timestamp", () => {
    const good = sign("msg_1", ts, body);
    const v = (h: Partial<{ id: string; timestamp: string; signature: string }>, b = body) =>
      verifyWebhook(secret, { id: "msg_1", timestamp: ts, signature: good, ...h }, b, now);
    expect(v({}, Buffer.from(`${body} `))).toBe(false);
    expect(v({ id: "msg_2" })).toBe(false);
    expect(v({ signature: sign("msg_1", ts, body, Buffer.from("other")) })).toBe(false);
    const old = String(now / 1000 - 600);
    expect(v({ timestamp: old, signature: sign("msg_1", old, body) })).toBe(false);
    expect(v({ signature: "" })).toBe(false);
  });
});

describe("Polar API calls", () => {
  const realFetch = globalThis.fetch;
  const saved = { ...env };
  let requests: { method: string; url: string; body: unknown; headers: Headers }[] = [];
  const reply = (status: number, body: unknown) => {
    requests = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      requests.push({
        method: init.method ?? "GET",
        url,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        headers: new Headers(init.headers),
      });
      return status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
  };
  beforeEach(() => {
    env.POLAR_ACCESS_TOKEN = "polar_oat_x";
    env.POLAR_PRODUCT_ID = "prod_monthly";
    env.POLAR_ENVIRONMENT = "sandbox";
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    Object.assign(env, saved);
  });

  test("checkout names the workspace and the one product, with no trial", async () => {
    reply(201, { url: "https://sandbox.polar.sh/checkout/x" });
    const url = await createCheckout({
      workspaceId: "ws_1",
      email: "a@example.com",
      name: "A",
      successUrl: "https://usehotfix.com/billing?checkout=done",
      returnUrl: "https://usehotfix.com/billing",
    });
    expect(url).toBe("https://sandbox.polar.sh/checkout/x");
    const [r] = requests;
    expect(r!.method).toBe("POST");
    expect(r!.url).toBe("https://sandbox-api.polar.sh/v1/checkouts/");
    expect(r!.headers.get("authorization")).toBe("Bearer polar_oat_x");
    expect(r!.headers.get("polar-version")).toBe("2026-10");
    expect(r!.body).toMatchObject({
      products: ["prod_monthly"],
      external_customer_id: "ws_1",
      allow_trial: false,
      metadata: { workspace_id: "ws_1" },
    });
  });

  test("the portal opens for the stored Polar customer", async () => {
    reply(201, { customer_portal_url: "https://polar.sh/portal/x" });
    env.POLAR_ENVIRONMENT = "production";
    expect(await createPortalLink("cus_1", "https://usehotfix.com/billing")).toBe(
      "https://polar.sh/portal/x",
    );
    expect(requests[0]!.url).toBe("https://api.polar.sh/v1/customer-sessions/");
    expect(requests[0]!.body).toEqual({
      customer_id: "cus_1",
      return_url: "https://usehotfix.com/billing",
    });
  });

  test("revoke sends DELETE; an order names its subscription", async () => {
    reply(200, {});
    await revokeSubscription("sub_1");
    expect(requests[0]).toMatchObject({
      method: "DELETE",
      url: "https://sandbox-api.polar.sh/v1/subscriptions/sub_1",
    });
    reply(200, { subscription_id: "sub_2", product_id: "prod_monthly" });
    expect(await orderSubscriptionId("ord_1")).toBe("sub_2");
    reply(200, { subscription_id: "sub_2", product_id: null, subscription: { product_id: "x" } });
    expect(await orderSubscriptionId("ord_1")).toBeNull();
    expect(requests[0]!.url).toBe("https://sandbox-api.polar.sh/v1/orders/ord_1");
  });

  test("a refusal carries Polar's status and error code", async () => {
    reply(403, { error: "AlreadyCanceledSubscription", detail: "already" });
    const err = await revokeSubscription("sub_1").catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.details).toEqual({
      upstreamStatus: 403,
      upstreamError: "AlreadyCanceledSubscription",
    });
  });

  test("planFor knows only the configured product", () => {
    expect(planFor("prod_monthly")).toBe("monthly");
    expect(planFor("prod_other")).toBeNull();
    expect(planFor(undefined)).toBeNull();
  });
});
