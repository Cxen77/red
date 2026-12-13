import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { env } from "../../src/config/env";
import { encryptJson } from "../../src/lib/crypto";
import {
  applyWebhook,
  billingState,
  forgetAccess,
  hasAccess,
  portalLink,
  startCheckout,
  workspaceHasAccess,
} from "../../src/modules/billing/billing.service";
import { jobAllowed, sweepLapsedWorkspaces } from "../../src/modules/billing/gate";
import type { PolarEvent } from "../../src/modules/billing/polar";
import { incident, project, resetDb, workspace } from "./harness";

function enableBilling() {
  env.HOSTED = true;
  env.POLAR_ACCESS_TOKEN = "polar_oat_x";
  env.POLAR_WEBHOOK_SECRET = "whsec_eA==";
  env.POLAR_PRODUCT_ID = "prod_monthly";
}

function disableBilling() {
  env.HOSTED = false;
  env.POLAR_ACCESS_TOKEN = undefined;
  env.POLAR_WEBHOOK_SECRET = undefined;
  env.POLAR_PRODUCT_ID = undefined;
}

const at = (minutes: number) => new Date(Date.UTC(2027, 0, 1, 0, minutes)).toISOString();
const DAY = 24 * 60 * 60_000;
const future = new Date(Date.now() + 20 * DAY).toISOString();

/** A subscription webhook for the workspace `owner` (its Polar external id), if given. */
function event(
  type: string,
  data: Partial<PolarEvent["data"]>,
  minutes = 0,
  owner?: string,
): PolarEvent {
  return {
    type,
    timestamp: at(minutes),
    data: {
      id: "sub_1",
      product_id: "prod_monthly",
      modified_at: at(minutes),
      customer_id: "cus_1",
      customer: { id: "cus_1", external_id: owner ?? null, email: "a@example.com" },
      ...data,
    },
  };
}

async function owner(workspaceId: string, email = "o@example.com") {
  const u = await prisma.user.create({ data: { name: "O", email } });
  await prisma.membership.create({ data: { userId: u.id, workspaceId, role: "owner" } });
  return u;
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("billing", () => {
  beforeEach(async () => {
    await resetDb();
    enableBilling();
  });
  afterEach(disableBilling);

  test("activation for the workspace's customer grants access and records the plan", async () => {
    const w = await workspace();
    expect(await workspaceHasAccess(w.id)).toBe(false);
    const result = await applyWebhook(
      "msg_1",
      event("subscription.updated", { status: "active", current_period_end: future }, 0, w.id),
    );
    expect(result).toBe("applied");
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved).toMatchObject({
      subscriptionId: "sub_1",
      billingCustomerId: "cus_1",
      subscriptionStatus: "active",
      subscriptionPlan: "monthly",
      lapsedAt: null,
    });
    expect(saved.subscribedAt).not.toBeNull();
    expect(await workspaceHasAccess(w.id)).toBe(true);
  });

  test("checkout metadata names the workspace when the customer has no external id", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.updated", { status: "active", metadata: { workspace_id: w.id } }),
    );
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.subscriptionStatus).toBe("active");
  });

  test("a redelivered webhook is applied once; an older state changes nothing", async () => {
    const w = await workspace();
    const active = event("subscription.updated", { status: "active" }, 10, w.id);
    expect(await applyWebhook("msg_1", active)).toBe("applied");
    expect(await applyWebhook("msg_1", active)).toBe("duplicate");
    const late = event("subscription.updated", { status: "past_due" }, 5, w.id);
    expect(await applyWebhook("msg_2", late)).toBe("ignored");
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.subscriptionStatus).toBe("active");
    expect(await prisma.billingEvent.count()).toBe(2);
  });

  test("later events match by the stored subscription id", async () => {
    const w = await workspace();
    await applyWebhook("m1", event("subscription.updated", { status: "active" }, 1, w.id));
    await applyWebhook(
      "m2",
      event(
        "subscription.updated",
        { status: "past_due", customer: undefined, customer_id: undefined },
        2,
      ),
    );
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.subscriptionStatus).toBe("past_due");
  });

  test("a scheduled cancellation keeps access until Polar revokes it", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.updated", { status: "active", current_period_end: future }, 1, w.id),
    );
    await applyWebhook(
      "m2",
      event(
        "subscription.canceled",
        { status: "active", cancel_at_period_end: true, current_period_end: future },
        2,
        w.id,
      ),
    );
    let saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(hasAccess(saved)).toBe(true);
    expect(saved.cancelAtPeriodEnd).toBe(true);
    expect(saved.lapsedAt).toBeNull();

    await applyWebhook(
      "m3",
      event("subscription.revoked", { status: "canceled", current_period_end: at(0) }, 3, w.id),
    );
    saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(hasAccess(saved)).toBe(false);
    expect(saved.lapsedAt).not.toBeNull();
  });

  test("an immediate revoke (refund or dispute) ends access even mid-period", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.updated", { status: "active", current_period_end: future }, 1, w.id),
    );
    await applyWebhook(
      "m2",
      event("subscription.revoked", { status: "canceled", current_period_end: future }, 2, w.id),
    );
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(hasAccess(saved)).toBe(false);
    expect(await workspaceHasAccess(w.id)).toBe(false);
    expect(saved.lapsedAt).not.toBeNull();
  });

  test("a failed renewal (past_due) pauses access until the card is fixed", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.updated", { status: "past_due", current_period_end: future }, 1, w.id),
    );
    expect(await workspaceHasAccess(w.id)).toBe(false);
    await applyWebhook(
      "m2",
      event("subscription.updated", { status: "active", current_period_end: future }, 2, w.id),
    );
    expect(await workspaceHasAccess(w.id)).toBe(true);
  });

  test("an active subscription whose period ended over a week ago stops giving access", () => {
    const stale = {
      subscriptionStatus: "active",
      currentPeriodEnd: new Date(Date.now() - 8 * DAY),
    };
    const recent = { subscriptionStatus: "active", currentPeriodEnd: new Date(Date.now() - DAY) };
    expect(hasAccess(stale)).toBe(false);
    expect(hasAccess(recent)).toBe(true);
  });

  test("an old subscription ending doesn't end the current one", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.updated", { id: "sub_new", status: "active" }, 1, w.id),
    );
    expect(
      await applyWebhook(
        "m2",
        event("subscription.revoked", { id: "sub_old", status: "canceled" }, 2, w.id),
      ),
    ).toBe("ignored");
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.subscriptionId).toBe("sub_new");
    expect(saved.subscriptionStatus).toBe("active");
  });

  test("unknown workspaces and other event types are recorded and ignored", async () => {
    expect(await applyWebhook("m1", event("subscription.updated", { status: "active" }))).toBe(
      "ignored",
    );
    expect(await applyWebhook("m2", { type: "order.paid", timestamp: at(0), data: {} })).toBe(
      "ignored",
    );
    expect(await prisma.billingEvent.count()).toBe(2);
  });

  test("an external id naming a deleted workspace matches nothing", async () => {
    const w = await workspace();
    await prisma.workspace.update({ where: { id: w.id }, data: { billingCustomerId: "cus_1" } });
    const result = await applyWebhook(
      "m1",
      event("subscription.updated", { status: "active" }, 0, "deleted-workspace"),
    );
    expect(result).toBe("ignored");
    expect(
      (await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } })).subscriptionStatus,
    ).toBeNull();
  });

  test("self-hosted: billing off, everything allowed", async () => {
    disableBilling();
    const w = await workspace();
    expect(await workspaceHasAccess(w.id)).toBe(true);
    const u = await owner(w.id);
    const state = await billingState(w.id, u.id);
    expect(state).toMatchObject({ enabled: false, hasAccess: true });
  });

  test("hosted without Polar set up: nobody has access and checkout is closed", async () => {
    disableBilling();
    env.HOSTED = true;
    const p = await project();
    const i = await incident(p);
    const u = await owner(p.workspaceId);
    expect(await workspaceHasAccess(p.workspaceId)).toBe(false);
    expect(await jobAllowed({ incidentId: i.id })).toBe(false);
    expect(await billingState(p.workspaceId, u.id)).toMatchObject({
      enabled: false,
      hasAccess: false,
    });
  });

  test("background work for an unpaid workspace is skipped", async () => {
    const p = await project();
    const i = await incident(p);
    expect(await jobAllowed({ incidentId: i.id })).toBe(false);
    expect(await jobAllowed({ incidentId: "gone" })).toBe(true);
    await prisma.workspace.update({
      where: { id: p.workspaceId },
      data: { subscriptionStatus: "active" },
    });
    forgetAccess(p.workspaceId);
    expect(await jobAllowed({ incidentId: i.id })).toBe(true);
  });

  test("data is deleted 30 days after lapsing; the workspace stays", async () => {
    const p = await project();
    await incident(p);
    await prisma.workspaceSettings.create({
      data: { workspaceId: p.workspaceId, llmApiKeyEnc: "x", e2bApiKeyEnc: "y" },
    });
    await prisma.notificationChannel.create({
      data: {
        workspaceId: p.workspaceId,
        type: "webhook",
        name: "w",
        configEnc: encryptJson({ url: "https://example.com" }),
        callbackSecret: "s",
      },
    });
    await prisma.workspace.update({
      where: { id: p.workspaceId },
      data: {
        subscriptionStatus: "canceled",
        subscribedAt: new Date(Date.now() - 60 * DAY),
        currentPeriodEnd: new Date(Date.now() - 10 * DAY),
      },
    });

    await sweepLapsedWorkspaces();
    let w = await prisma.workspace.findUniqueOrThrow({ where: { id: p.workspaceId } });
    // Lapsed when the paid period ended, not when the sweep noticed.
    expect(w.lapsedAt?.getTime()).toBe(w.currentPeriodEnd?.getTime());
    expect(await prisma.project.count()).toBe(1);

    await sweepLapsedWorkspaces(new Date(Date.now() + 21 * DAY));
    w = await prisma.workspace.findUniqueOrThrow({ where: { id: p.workspaceId } });
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.incident.count()).toBe(0);
    expect(await prisma.notificationChannel.count()).toBe(0);
    const settings = await prisma.workspaceSettings.findUniqueOrThrow({
      where: { workspaceId: p.workspaceId },
    });
    expect([settings.llmApiKeyEnc, settings.e2bApiKeyEnc]).toEqual([null, null]);
    expect(w.id).toBe(p.workspaceId);
  });

  test("the sweep clears data once, and not after a resubscription", async () => {
    const p = await project();
    await prisma.workspace.update({
      where: { id: p.workspaceId },
      data: {
        subscriptionStatus: "active",
        subscribedAt: new Date(Date.now() - 90 * DAY),
        lapsedAt: new Date(Date.now() - 40 * DAY),
      },
    });
    await sweepLapsedWorkspaces();
    expect(await prisma.project.count()).toBe(1);

    await prisma.workspace.update({
      where: { id: p.workspaceId },
      data: { subscriptionStatus: "canceled", currentPeriodEnd: null },
    });
    await sweepLapsedWorkspaces();
    expect(await prisma.project.count()).toBe(0);
    const w = await prisma.workspace.findUniqueOrThrow({ where: { id: p.workspaceId } });
    expect(w.dataClearedAt).not.toBeNull();
  });

  test("a late subscription.created with the same timestamp doesn't undo the activation", async () => {
    const w = await workspace();
    await applyWebhook("m1", event("subscription.active", { status: "active" }, 2, w.id));
    expect(
      await applyWebhook("m2", event("subscription.created", { status: "incomplete" }, 2, w.id)),
    ).toBe("ignored");
    expect(await workspaceHasAccess(w.id)).toBe(true);
  });

  test("subscription.created arriving after the activation doesn't undo it", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.active", { status: "active", created_at: at(0) }, 2, w.id),
    );
    // Created first, delivered last: no modified_at yet, and a later delivery timestamp.
    const created = event(
      "subscription.created",
      { status: "incomplete", modified_at: null, created_at: at(0) },
      0,
      w.id,
    );
    created.timestamp = at(5);
    expect(await applyWebhook("m2", created)).toBe("ignored");
    expect(await workspaceHasAccess(w.id)).toBe(true);
  });

  test("signing up again with the same email: the checkout metadata wins", async () => {
    const w = await workspace();
    // Polar kept the customer from a deleted workspace, with its old external id.
    const result = await applyWebhook(
      "m1",
      event(
        "subscription.active",
        { status: "active", metadata: { workspace_id: w.id } },
        0,
        "deleted-workspace",
      ),
    );
    expect(result).toBe("applied");
    expect(await workspaceHasAccess(w.id)).toBe(true);
  });

  test("a second subscription replaces the current one only when it's new and running", async () => {
    const w = await workspace();
    await applyWebhook("m1", event("subscription.active", { status: "active" }, 1, w.id));
    // An old duplicate on the same customer, scheduled to end, can't take over.
    expect(
      await applyWebhook(
        "m2",
        event(
          "subscription.canceled",
          { id: "sub_2", status: "active", cancel_at_period_end: true },
          2,
          w.id,
        ),
      ),
    ).toBe("ignored");
    // A second checkout while the first is running (two tabs) doesn't take over either, so
    // refunding the duplicate's order leaves the first one in place.
    const fresh = event(
      "subscription.active",
      { id: "sub_3", status: "active", metadata: { workspace_id: w.id } },
      3,
      w.id,
    );
    expect(await applyWebhook("m3", fresh)).toBe("ignored");
    expect(
      await applyWebhook(
        "m4",
        event("subscription.revoked", { id: "sub_3", status: "canceled" }, 4, w.id),
      ),
    ).toBe("ignored");
    expect(await workspaceHasAccess(w.id)).toBe(true);
    // Once the stored one is set to end, a fresh one from this workspace's checkout replaces it.
    await applyWebhook(
      "m5",
      event("subscription.canceled", { status: "active", cancel_at_period_end: true }, 5, w.id),
    );
    expect(await applyWebhook("m6", { ...fresh, timestamp: at(6) })).toBe("ignored");
    const resubscribed = event(
      "subscription.active",
      { id: "sub_4", status: "active", metadata: { workspace_id: w.id } },
      6,
      w.id,
    );
    expect(await applyWebhook("m7", resubscribed)).toBe("applied");
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.subscriptionId).toBe("sub_4");
  });

  test("subscriptions to another product in the Polar organization are ignored", async () => {
    const w = await workspace();
    expect(
      await applyWebhook(
        "m1",
        event("subscription.active", { status: "active", product_id: "prod_other" }, 0, w.id),
      ),
    ).toBe("ignored");
    expect(await workspaceHasAccess(w.id)).toBe(false);
  });

  test("a paused subscription doesn't start the deletion clock", async () => {
    const w = await workspace();
    await applyWebhook("m1", event("subscription.active", { status: "active" }, 1, w.id));
    await applyWebhook("m2", event("subscription.updated", { status: "paused" }, 2, w.id));
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(hasAccess(saved)).toBe(false);
    expect(saved.lapsedAt).toBeNull();
  });

  test("a failed renewal doesn't start the deletion clock until Polar gives up", async () => {
    const w = await workspace();
    const u = await owner(w.id);
    await applyWebhook(
      "m1",
      event("subscription.active", { status: "active", current_period_end: future }, 1, w.id),
    );
    await applyWebhook(
      "m2",
      event("subscription.updated", { status: "past_due", current_period_end: future }, 2, w.id),
    );
    let saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.lapsedAt).toBeNull();
    expect((await billingState(w.id, u.id)).deleteAfter).toBeNull();
    await sweepLapsedWorkspaces();
    saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.lapsedAt).toBeNull();

    await applyWebhook(
      "m3",
      event("subscription.revoked", { status: "canceled", current_period_end: future }, 3, w.id),
    );
    saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.lapsedAt).not.toBeNull();
  });

  test("the sweep marks an active subscription with no renewal well past its period", async () => {
    const w = await workspace();
    const ended = new Date(Date.now() - 10 * DAY);
    await prisma.workspace.update({
      where: { id: w.id },
      data: {
        subscriptionStatus: "active",
        subscribedAt: new Date(Date.now() - 40 * DAY),
        currentPeriodEnd: ended,
      },
    });
    await sweepLapsedWorkspaces();
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.lapsedAt?.getTime()).toBe(ended.getTime());
  });

  test("a first payment that never completes doesn't start the deletion clock", async () => {
    const w = await workspace();
    await applyWebhook(
      "m1",
      event("subscription.updated", { status: "incomplete_expired" }, 0, w.id),
    );
    const saved = await prisma.workspace.findUniqueOrThrow({ where: { id: w.id } });
    expect(saved.subscriptionStatus).toBe("incomplete_expired");
    expect(saved.lapsedAt).toBeNull();
    expect(saved.subscribedAt).toBeNull();
  });
});

/** Replaces fetch with a fake Polar. `answer` picks the reply for each request. */
function fakePolar(answer: (method: string, path: string) => [number, unknown]) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";
    const path = new URL(url).pathname;
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const [status, body] = answer(method, path);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return calls;
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("billing with Polar calls", () => {
  const realFetch = globalThis.fetch;
  beforeEach(async () => {
    await resetDb();
    enableBilling();
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    disableBilling();
  });

  test("checkout is offered only before a subscription or after it ended", async () => {
    const w = await workspace();
    const u = await owner(w.id);
    fakePolar(() => [201, { url: "https://polar.test/checkout" }]);
    expect(await startCheckout(w.id, u.id)).toBe("https://polar.test/checkout");
    expect((await billingState(w.id, u.id)).canSubscribe).toBe(true);
    for (const status of ["active", "past_due", "paused", "incomplete", "trialing"]) {
      await prisma.workspace.update({ where: { id: w.id }, data: { subscriptionStatus: status } });
      await expect(startCheckout(w.id, u.id)).rejects.toThrow(/already has a subscription/);
      expect((await billingState(w.id, u.id)).canSubscribe).toBe(false);
    }
    for (const status of ["canceled", "incomplete_expired", "unpaid"]) {
      await prisma.workspace.update({ where: { id: w.id }, data: { subscriptionStatus: status } });
      expect(await startCheckout(w.id, u.id)).toBe("https://polar.test/checkout");
    }
  });

  test("the portal opens for the stored Polar customer, not the workspace id", async () => {
    const w = await workspace();
    const u = await owner(w.id);
    await prisma.workspace.update({ where: { id: w.id }, data: { billingCustomerId: "cus_7" } });
    const calls = fakePolar(() => [201, { customer_portal_url: "https://polar.test/portal" }]);
    expect(await portalLink(w.id, u.id)).toBe("https://polar.test/portal");
    expect(calls[0]!.body).toMatchObject({ customer_id: "cus_7" });
  });

  test("a full refund revokes the subscription it paid for; a partial one doesn't", async () => {
    const calls = fakePolar(() => [200, {}]);
    const refund = (id: string, status: string) =>
      applyWebhook(id, {
        type: "order.refunded",
        timestamp: at(0),
        data: { id: "ord_1", status, subscription_id: "sub_1", product_id: "prod_monthly" },
      });
    expect(await refund("m1", "partially_refunded")).toBe("ignored");
    expect(calls).toHaveLength(0);
    expect(await refund("m2", "refunded")).toBe("revoked");
    expect(calls).toEqual([{ method: "DELETE", path: "/v1/subscriptions/sub_1", body: undefined }]);
    expect(await prisma.billingEvent.count()).toBe(2);
  });

  test("a refund of another product's order revokes nothing", async () => {
    const calls = fakePolar(() => [200, {}]);
    const result = await applyWebhook("m1", {
      type: "order.refunded",
      timestamp: at(0),
      data: { id: "ord_1", status: "refunded", subscription_id: "sub_1", product_id: "prod_other" },
    });
    expect(result).toBe("ignored");
    expect(calls).toHaveLength(0);
    // A dispute names only the order; the order says which product it was for.
    const disputeCalls = fakePolar(() => [
      200,
      { subscription_id: "sub_1", product_id: "prod_other" },
    ]);
    await applyWebhook("m2", {
      type: "dispute.created",
      timestamp: at(0),
      data: { id: "dsp_1", status: "needs_response", order_id: "ord_1" },
    });
    expect(disputeCalls.map((c) => c.method)).toEqual(["GET"]);
  });

  test("a redelivered refund isn't sent to Polar again", async () => {
    const calls = fakePolar(() => [200, {}]);
    const refunded: PolarEvent = {
      type: "order.refunded",
      timestamp: at(0),
      data: {
        id: "ord_1",
        status: "refunded",
        subscription_id: "sub_1",
        product_id: "prod_monthly",
      },
    };
    expect(await applyWebhook("m1", refunded)).toBe("revoked");
    expect(await applyWebhook("m1", refunded)).toBe("duplicate");
    expect(calls).toHaveLength(1);
  });

  test("an opened dispute revokes the subscription of the disputed order", async () => {
    const calls = fakePolar((method) =>
      method === "GET"
        ? [
            200,
            {
              subscription_id: "sub_1",
              product_id: null,
              subscription: { product_id: "prod_monthly" },
            },
          ]
        : [200, {}],
    );
    const result = await applyWebhook("m1", {
      type: "dispute.created",
      timestamp: at(0),
      data: { id: "dsp_1", status: "needs_response", order_id: "ord_1" },
    });
    expect(result).toBe("revoked");
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /v1/orders/ord_1",
      "DELETE /v1/subscriptions/sub_1",
    ]);
  });

  test("a refund for a subscription already revoked is fine; Polar down is retried", async () => {
    fakePolar(() => [403, { error: "AlreadyCanceledSubscription", detail: "x" }]);
    const refunded: PolarEvent = {
      type: "order.refunded",
      timestamp: at(0),
      data: {
        id: "ord_1",
        status: "refunded",
        subscription_id: "sub_1",
        product_id: "prod_monthly",
      },
    };
    expect(await applyWebhook("m1", refunded)).toBe("revoked");
    fakePolar(() => [503, {}]);
    await expect(applyWebhook("m2", refunded)).rejects.toThrow();
    // Not recorded, so Polar's retry gets another go.
    expect(await prisma.billingEvent.findUnique({ where: { id: "m2" } })).toBeNull();
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("deleting a paid account", () => {
  const realFetch = globalThis.fetch;
  beforeEach(async () => {
    await resetDb();
    enableBilling();
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    env.HOSTED = false;
    disableBilling();
  });

  async function paidUser() {
    const w = await workspace();
    await prisma.workspace.update({
      where: { id: w.id },
      data: { subscriptionId: "sub_9", subscriptionStatus: "active" },
    });
    const u = await prisma.user.create({ data: { name: "p", email: "p@example.com" } });
    await prisma.membership.create({ data: { userId: u.id, workspaceId: w.id, role: "owner" } });
    return u;
  }
  const answer = (status: number) => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response("x", { status });
    }) as unknown as typeof fetch;
    return () => calls;
  };

  test("Polar down: nothing is deleted and the person is told to retry", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    const calls = answer(503);
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(calls()).toBe(3);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.workspace.count()).toBe(1);
  }, 15_000);

  test("Polar rate limits are retried, a rejected API key stops the deletion", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    let calls = answer(429);
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(calls()).toBe(3);
    calls = answer(401);
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(calls()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
  }, 15_000);

  test("Polar says it's already revoked (403): the account is deleted", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    const calls = fakePolar(() => [403, { error: "AlreadyCanceledSubscription", detail: "x" }]);
    await deleteAccount(u.id);
    expect(calls).toHaveLength(1);
    expect(await prisma.user.count()).toBe(0);
  });

  test("other refusals stop the deletion; a locked subscription (409) is retried", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    let calls = fakePolar(() => [403, { error: "NotPermitted", detail: "x" }]);
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(calls).toHaveLength(1);
    calls = fakePolar(() => [409, { error: "SubscriptionLocked", detail: "x" }]);
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(calls).toHaveLength(3);
    expect(await prisma.user.count()).toBe(1);
  }, 15_000);

  test("Polar says the subscription is gone (404): the account is deleted", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    const calls = fakePolar(() => [404, { error: "ResourceNotFound", detail: "x" }]);
    await deleteAccount(u.id);
    expect(calls).toHaveLength(1);
    expect(await prisma.user.count()).toBe(0);
  });

  test("a 404 that isn't about the subscription (a retired API version) stops it", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    answer(404);
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(await prisma.user.count()).toBe(1);
  });

  test("hosted with Polar switched off: a paid account isn't deleted", async () => {
    const { deleteAccount } = await import("../../src/modules/auth/auth.service");
    const u = await paidUser();
    disableBilling();
    env.HOSTED = true;
    await expect(deleteAccount(u.id)).rejects.toThrow(/nothing was deleted/);
    expect(await prisma.user.count()).toBe(1);
  });
});
