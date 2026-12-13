import { createHmac } from "node:crypto";
import { env } from "../../config/env";
import { safeEqual } from "../../lib/crypto";
import { HttpError } from "../../lib/errors";
import { logger } from "../../lib/logger";

/**
 * The small part of Polar's API Hotfix uses: subscription checkout, the customer portal and
 * ending a subscription. Plain fetch, no SDK. https://polar.sh/docs/api-reference
 */
const BASE = {
  sandbox: "https://sandbox-api.polar.sh",
  production: "https://api.polar.sh",
} as const;

/** Pinned so payloads keep their shape. The webhook endpoint must use the same version. */
const API_VERSION = "2026-10";

async function polar<T>(
  method: string,
  path: string,
  body?: object,
  timeoutMs = 15_000,
): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${BASE[env.POLAR_ENVIRONMENT]}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}`,
        "polar-version": API_VERSION,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    logger.warn("polar request failed", { path, err });
    throw new HttpError(502, "billing_unavailable", "The payment provider can't be reached");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Logged for the operator; people see a plain message.
    logger.warn("polar request rejected", { path, status: res.status, body: text.slice(0, 500) });
    let upstreamError: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed?.error === "string") upstreamError = parsed.error;
    } catch {
      // Not JSON; the status alone has to do.
    }
    throw new HttpError(502, "billing_unavailable", "The payment provider refused the request", {
      upstreamStatus: res.status,
      upstreamError,
    });
  }
  if (res.status === 204) return null;
  return (await res.json()) as T;
}

/** The one hosted plan. Kept as a type so the billing screen can name it. */
export type Plan = "monthly";

export function planFor(productId: string | null | undefined): Plan | null {
  return productId && productId === env.POLAR_PRODUCT_ID ? "monthly" : null;
}

/**
 * A checkout for the workspace. The workspace id goes in the metadata, which Polar copies to the
 * subscription, so every event about it names the workspace. It's also sent as the customer's
 * external id, but Polar keeps a customer's first external id, so the metadata comes first.
 */
export async function createCheckout(input: {
  workspaceId: string;
  email: string;
  name: string;
  successUrl: string;
  returnUrl: string;
}): Promise<string> {
  const session = await polar<{ url?: string }>("POST", "/v1/checkouts/", {
    products: [env.POLAR_PRODUCT_ID],
    external_customer_id: input.workspaceId,
    customer_email: input.email,
    customer_name: input.name,
    require_billing_address: true,
    allow_trial: false,
    success_url: input.successUrl,
    return_url: input.returnUrl,
    metadata: { workspace_id: input.workspaceId },
  });
  if (!session?.url) throw new HttpError(502, "billing_unavailable", "No checkout link");
  return session.url;
}

export async function createPortalLink(customerId: string, returnUrl: string): Promise<string> {
  const session = await polar<{ customer_portal_url?: string }>("POST", "/v1/customer-sessions/", {
    customer_id: customerId,
    return_url: returnUrl,
  });
  if (!session?.customer_portal_url)
    throw new HttpError(502, "billing_unavailable", "No billing portal link");
  return session.customer_portal_url;
}

/**
 * Ends the subscription now (revoke), not at the end of the period. Calls made while answering
 * a webhook pass a short timeout: Polar gives up on a delivery after 10 seconds.
 */
export async function revokeSubscription(subscriptionId: string, timeoutMs?: number) {
  await polar(
    "DELETE",
    `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
    undefined,
    timeoutMs,
  );
}

/** The Hotfix subscription an order paid for, or null (none, or another product's). */
export async function orderSubscriptionId(
  orderId: string,
  timeoutMs?: number,
): Promise<string | null> {
  const order = await polar<{
    subscription_id?: string | null;
    product_id?: string | null;
    subscription?: { product_id?: string | null } | null;
  }>("GET", `/v1/orders/${encodeURIComponent(orderId)}`, undefined, timeoutMs);
  // An order's own product_id can be null; its subscription always names one.
  if (!planFor(order?.product_id ?? order?.subscription?.product_id)) return null;
  return order?.subscription_id ?? null;
}

/**
 * Standard Webhooks signature check: HMAC-SHA256 over "id.timestamp.body" with the base64 key
 * after "whsec_", compared with each "v1,<base64>" in the header. Five minutes of clock skew.
 * Polar endpoints created from 8 September 2026 sign this way.
 */
export function verifyWebhook(
  secret: string,
  headers: { id: string; timestamp: string; signature: string },
  rawBody: Buffer,
  now = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.`)
    .update(rawBody)
    .digest("base64");
  return signature
    .split(" ")
    .some((part) => part.startsWith("v1,") && safeEqual(part.slice(3), expected));
}

/**
 * The parts of a Polar webhook Hotfix reads (API version 2026-10): subscription events, and the
 * order.refunded and dispute.created events that end a subscription.
 */
export interface PolarEvent {
  type: string;
  timestamp: string;
  data: {
    id?: string;
    /** When the object last changed; null until its first change. */
    modified_at?: string | null;
    created_at?: string;
    status?: string;
    product_id?: string | null;
    /** On orders, whose own product_id can be null. */
    subscription?: { product_id?: string | null } | null;
    current_period_end?: string | null;
    cancel_at_period_end?: boolean;
    customer_id?: string;
    /** On orders. */
    subscription_id?: string | null;
    /** On disputes. */
    order_id?: string;
    customer?: { id?: string; external_id?: string | null; email?: string };
    metadata?: Record<string, unknown>;
  };
}
