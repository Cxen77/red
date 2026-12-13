import { prisma, type Workspace } from "@hotfix/db";
import { type BillingDTO, HOSTED_PRICES } from "@hotfix/shared";
import { appUrl, billingEnabled, isHosted } from "../../config/env";
import { capture, captureForSubscription, captureForWorkspace } from "../../lib/analytics";
import { conflict, forbidden, HttpError, notFound } from "../../lib/errors";
import { logger } from "../../lib/logger";
import {
  createCheckout,
  createPortalLink,
  orderSubscriptionId,
  type Plan,
  type PolarEvent,
  planFor,
  revokeSubscription,
} from "./polar";

/** Lapsed workspaces keep their data this long, so resubscribing picks up where they left off. */
export const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type BillingFields = Pick<Workspace, "subscriptionStatus" | "currentPeriodEnd">;

/**
 * How long an "active" subscription keeps access past the end of its period when no renewal
 * arrives. Polar moves it on (renewed, past_due or canceled) within hours, so this only matters
 * if webhooks stop reaching us.
 */
const RENEWAL_SLACK_MS = 7 * DAY_MS;

/**
 * Whether a workspace may use Hotfix. Always true when self-hosted. A hosted workspace needs an
 * active Polar subscription, so a hosted instance without billing set up gives no access.
 * Polar keeps a subscription "active" until a scheduled cancellation takes effect at the end of
 * the period; every other status (past_due, canceled, unpaid, paused...) has no access.
 */
export function hasAccess(w: BillingFields, now = new Date()): boolean {
  if (!isHosted()) return true;
  if (w.subscriptionStatus !== "active") return false;
  return !w.currentPeriodEnd || w.currentPeriodEnd.getTime() + RENEWAL_SLACK_MS > now.getTime();
}

/** Statuses Polar won't bill again. */
const ENDED = new Set(["canceled", "incomplete_expired", "unpaid", "trial_ended"]);

/**
 * A new checkout is offered only before the first subscription or after one has ended. While a
 * payment is being retried (past_due) the fix is a new card in Manage billing, not a second
 * subscription.
 */
export const canSubscribe = (status: string | null) => !status || ENDED.has(status);

/**
 * A paid workspace that lost access for good, which starts the retention clock. Not while Polar
 * is still retrying a failed renewal (past_due), which either recovers or ends as canceled, and
 * not while the subscription is paused, since it resumes by itself.
 */
export const hasLapsed = (w: BillingFields, now = new Date()) =>
  !hasAccess(w, now) && w.subscriptionStatus !== "past_due" && w.subscriptionStatus !== "paused";

// Ingest, the worker and the poller ask on every event; the answer changes rarely.
const cache = new Map<string, { access: boolean; until: number }>();
const CACHE_MS = 30_000;

export async function workspaceHasAccess(workspaceId: string): Promise<boolean> {
  if (!isHosted()) return true;
  const hit = cache.get(workspaceId);
  if (hit && hit.until > Date.now()) return hit.access;
  const w = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { subscriptionStatus: true, currentPeriodEnd: true },
  });
  return remember(workspaceId, !!w && hasAccess(w));
}

function remember(workspaceId: string, access: boolean): boolean {
  if (cache.size > 10_000) cache.clear();
  cache.set(workspaceId, { access, until: Date.now() + CACHE_MS });
  return access;
}

export const forgetAccess = (workspaceId: string) => cache.delete(workspaceId);

export const subscriptionRequired = () =>
  new HttpError(
    402,
    "subscription_required",
    "This workspace needs a subscription. Subscribe on the Billing page.",
  );

export async function assertSubscribed(workspaceId: string): Promise<void> {
  if (!(await workspaceHasAccess(workspaceId))) throw subscriptionRequired();
}

async function membership(workspaceId: string, userId: string) {
  const m = await prisma.membership.findUnique({
    where: { userId_workspaceId: { userId, workspaceId } },
    include: { workspace: true, user: true },
  });
  if (!m) throw notFound("Workspace");
  return m;
}

export async function billingState(workspaceId: string, userId: string): Promise<BillingDTO> {
  const { workspace: w, role } = await membership(workspaceId, userId);
  // Fresh from the database: refresh this process's cache too, so the app agrees right away.
  const access = remember(w.id, hasAccess(w));
  return {
    enabled: billingEnabled(),
    hasAccess: access,
    status: w.subscriptionStatus,
    plan: (w.subscriptionPlan as Plan | null) ?? null,
    currentPeriodEnd: w.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: w.cancelAtPeriodEnd,
    canManage: !!w.billingCustomerId,
    canSubscribe: canSubscribe(w.subscriptionStatus),
    isOwner: role === "owner",
    deleteAfter:
      !access && w.lapsedAt && !w.dataClearedAt
        ? new Date(w.lapsedAt.getTime() + RETENTION_DAYS * DAY_MS).toISOString()
        : null,
    dataDeleted: !access && !!w.dataClearedAt,
    prices: HOSTED_PRICES,
  };
}

function requireBilling() {
  if (!billingEnabled()) throw notFound("Billing");
}

export async function startCheckout(workspaceId: string, userId: string): Promise<string> {
  requireBilling();
  const { workspace: w, role, user } = await membership(workspaceId, userId);
  if (role !== "owner") throw forbidden("Only the workspace owner can subscribe");
  if (!canSubscribe(w.subscriptionStatus))
    throw conflict(
      "This workspace already has a subscription. Use Manage billing to update your card or resume it.",
    );
  const url = await createCheckout({
    workspaceId,
    email: user.email,
    name: user.name || user.email,
    successUrl: `${appUrl}/billing?checkout=done`,
    returnUrl: `${appUrl}/billing`,
  });
  capture(userId, "checkout_started", {
    workspace_id: workspaceId,
    resubscribe: !!w.subscribedAt,
  });
  return url;
}

export async function portalLink(workspaceId: string, userId: string): Promise<string> {
  requireBilling();
  const { workspace: w, role } = await membership(workspaceId, userId);
  if (role !== "owner") throw forbidden("Only the workspace owner can manage billing");
  if (!w.billingCustomerId) throw conflict("This workspace has no billing account yet");
  return createPortalLink(w.billingCustomerId, `${appUrl}/billing`);
}

/**
 * The workspace a subscription event is about. Checkout puts the workspace id in the metadata,
 * so that decides, then the customer's external id (Polar keeps a customer's first one, which
 * can name a deleted workspace when someone signs up again with the same email). If the named
 * workspace is gone, nothing matches. Then the subscription and customer ids stored on a
 * workspace.
 */
async function workspaceFor(d: PolarEvent["data"]): Promise<string | null> {
  const fromMetadata = d.metadata?.workspace_id;
  const named =
    typeof fromMetadata === "string" && fromMetadata ? fromMetadata : d.customer?.external_id;
  if (named) {
    const w = await prisma.workspace.findUnique({ where: { id: named } });
    return w?.id ?? null;
  }
  if (d.id) {
    const w = await prisma.workspace.findUnique({ where: { subscriptionId: d.id } });
    if (w) return w.id;
  }
  const customerId = d.customer_id ?? d.customer?.id;
  if (customerId) {
    const w = await prisma.workspace.findFirst({
      where: { billingCustomerId: customerId },
      orderBy: { createdAt: "asc" },
    });
    if (w) return w.id;
  }
  return null;
}

/**
 * Revokes a subscription. True when it's ended, whether now or before (Polar answers 403
 * AlreadyCanceledSubscription, or 404 for one it doesn't know). Throws when it might still bill:
 * Polar unreachable, a locked subscription (409, mid-update), a bad API key.
 */
async function revokeIfLive(subscriptionId: string, timeoutMs?: number): Promise<void> {
  try {
    await revokeSubscription(subscriptionId, timeoutMs);
  } catch (err) {
    const { upstreamStatus, upstreamError } =
      ((err as HttpError).details as { upstreamStatus?: number; upstreamError?: string }) ?? {};
    // Matched on Polar's error code too: a removed API version also answers 404.
    if (
      (upstreamStatus === 404 && upstreamError === "ResourceNotFound") ||
      (upstreamStatus === 403 && upstreamError === "AlreadyCanceledSubscription")
    )
      return;
    throw err;
  }
}

/**
 * Money given back ends the subscription it paid for: a full refund (order.refunded with the
 * status "refunded") or a dispute being opened. A partial refund leaves it running, so a
 * goodwill credit doesn't cut anyone off. For a duplicate charge, refund the duplicate's order
 * in full: that revokes the duplicate subscription and leaves the other one alone.
 * Polar then sends subscription.revoked, which ends the access. Throws (so Polar retries the
 * delivery) when the revoke can't be confirmed. Returns the revoked subscription's id, or null
 * when the event isn't a refund or dispute that ends one.
 */
/** Polar waits 10 seconds for a webhook answer; a dispute makes two calls. */
const WEBHOOK_CALL_MS = 4_000;

/** Events about another product in the same Polar organization are none of Hotfix's business. */
const isOurProduct = (d: PolarEvent["data"]) =>
  !!planFor(d.product_id ?? d.subscription?.product_id);

async function endRefundedSubscription(event: PolarEvent): Promise<string | null> {
  const d = event.data ?? {};
  let subscriptionId: string | null = null;
  if (event.type === "order.refunded" && d.status === "refunded")
    subscriptionId = isOurProduct(d) ? (d.subscription_id ?? null) : null;
  else if (event.type === "dispute.created" && d.order_id)
    subscriptionId = await orderSubscriptionId(d.order_id, WEBHOOK_CALL_MS);
  else return null;
  if (!subscriptionId) return null;
  await revokeIfLive(subscriptionId, WEBHOOK_CALL_MS);
  logger.info("revoked a refunded or disputed subscription", {
    type: event.type,
    subscriptionId,
  });
  return subscriptionId;
}

/** The subscription change worth an analytics event, if any. */
function subscriptionMilestone(
  before: Pick<Workspace, "subscriptionStatus" | "cancelAtPeriodEnd" | "subscribedAt">,
  status: string | null,
  cancelAtPeriodEnd: boolean,
): string | null {
  const was = before.subscriptionStatus;
  if (status === "active" && was !== "active") return "subscription_activated";
  if (status === "active" && cancelAtPeriodEnd && !before.cancelAtPeriodEnd)
    return "subscription_canceled";
  if (status === "active" && !cancelAtPeriodEnd && before.cancelAtPeriodEnd)
    return "subscription_uncanceled";
  if (status === "past_due" && was !== "past_due") return "subscription_past_due";
  // Only a subscription that once had access can end; a first checkout that never paid can't.
  if (status && ENDED.has(status) && was && !ENDED.has(was) && before.subscribedAt)
    return "subscription_ended";
  return null;
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Applies one verified webhook delivery. Each webhook-id is applied once. Only subscription
 * events change anything; they all carry the whole subscription, so the latest state wins. The
 * workspace row is locked and read again inside the transaction, so two deliveries for it apply
 * one after the other, and a state older than the last one applied is recorded but changes
 * nothing (Polar doesn't promise order). Returns what happened, for the log.
 */
export async function applyWebhook(
  webhookId: string,
  event: PolarEvent,
): Promise<"applied" | "duplicate" | "ignored" | "revoked"> {
  const d = event.data ?? {};
  const seen = await prisma.billingEvent.findUnique({
    where: { id: webhookId },
    select: { id: true },
  });
  if (seen) return "duplicate";
  // Before the delivery is recorded, so a failed revoke is retried. Revoking twice is harmless.
  const revoked = await endRefundedSubscription(event);
  if (revoked) {
    const { count } = await prisma.billingEvent.createMany({
      data: [{ id: webhookId, type: event.type }],
      skipDuplicates: true,
    });
    // Only the delivery that recorded it counts, so retries and duplicates don't.
    if (count > 0)
      captureForSubscription(revoked, "subscription_refunded", {
        reason: event.type === "dispute.created" ? "dispute" : "refund",
      });
    return "revoked";
  }
  const isSubscription =
    event.type.startsWith("subscription.") && !!d.id && !!d.status && isOurProduct(d);
  const match = isSubscription ? await workspaceFor(d) : null;
  if (isSubscription && !match)
    logger.warn("billing event for an unknown workspace", {
      type: event.type,
      subscriptionId: d.id,
    });

  // The subscription milestone this delivery reached, for analytics once it's committed.
  let milestone: string | null = null;
  let firstPayment = false;
  const result = await prisma.$transaction(async (tx) => {
    const inserted = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "BillingEvent" (id, type, "workspaceId")
      VALUES (${webhookId}, ${event.type}, ${match ?? null})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    if (inserted.length === 0) return "duplicate" as const;
    if (!match) return "ignored" as const;
    await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${match} FOR UPDATE`;
    const w = await tx.workspace.findUnique({ where: { id: match } });
    // Polar's own clock for the subscription. modified_at is null until its first change, and
    // the delivery timestamp is a different clock, so it's only the last resort.
    const at = parseDate(d.modified_at) ?? parseDate(d.created_at) ?? parseDate(event.timestamp);
    if (!w || !at) return "ignored" as const;
    if (w.subscriptionEventAt && at < w.subscriptionEventAt) return "ignored" as const;
    // Polar never moves a subscription back to incomplete. Timestamps are only kept to the
    // millisecond, so a late subscription.created can tie with the activation; it loses.
    if (
      d.id === w.subscriptionId &&
      d.status === "incomplete" &&
      w.subscriptionStatus &&
      w.subscriptionStatus !== "incomplete"
    )
      return "ignored" as const;
    const now = new Date();
    const paidNow = hasAccess(w, now);
    // Another subscription replaces the stored one once that one has ended, or when it's a new,
    // running one from this workspace's own checkout and the stored one is unpaid or set to end.
    // Late events about an old subscription change nothing. Neither does a second checkout
    // while one is running (two tabs): refunding that duplicate's order revokes it and leaves
    // the stored one alone.
    const fresh =
      (!paidNow || w.cancelAtPeriodEnd) &&
      d.status === "active" &&
      !d.cancel_at_period_end &&
      d.metadata?.workspace_id === w.id;
    if (
      w.subscriptionId &&
      d.id !== w.subscriptionId &&
      !canSubscribe(w.subscriptionStatus) &&
      !fresh
    )
      return "ignored" as const;
    const next = {
      subscriptionStatus: d.status ?? w.subscriptionStatus,
      currentPeriodEnd: parseDate(d.current_period_end) ?? w.currentPeriodEnd,
    };
    const access = hasAccess(next, now);
    await tx.workspace.update({
      where: { id: w.id },
      data: {
        ...next,
        subscriptionId: d.id ?? w.subscriptionId,
        billingCustomerId: d.customer_id ?? d.customer?.id ?? w.billingCustomerId,
        subscriptionPlan: planFor(d.product_id) ?? w.subscriptionPlan,
        cancelAtPeriodEnd: d.cancel_at_period_end ?? false,
        subscriptionEventAt: at,
        subscribedAt: w.subscribedAt ?? (access ? now : null),
        // Only a workspace that paid can lapse; a failed first checkout just stays unpaid. A
        // failed renewal (past_due) isn't a lapse yet: Polar retries it for about three weeks.
        lapsedAt: !hasLapsed(next, now)
          ? null
          : (w.lapsedAt ?? (paidNow || w.subscribedAt ? now : null)),
        dataClearedAt: access ? null : w.dataClearedAt,
      },
    });
    milestone = subscriptionMilestone(w, next.subscriptionStatus, d.cancel_at_period_end ?? false);
    firstPayment = !w.subscribedAt && access;
    return "applied" as const;
  });
  if (match) forgetAccess(match);
  if (match && result === "applied" && milestone)
    captureForWorkspace(
      match,
      milestone,
      milestone === "subscription_activated" ? { first_payment: firstPayment } : {},
    );
  return result;
}

/** Best effort, when the workspace is being deleted with its account. */
export async function cancelForDeletedWorkspace(
  w: Pick<Workspace, "id" | "subscriptionId" | "subscriptionStatus">,
  pause = (ms: number) => Bun.sleep(ms),
) {
  if (!isHosted() || !w.subscriptionId) return;
  if (ENDED.has(w.subscriptionStatus ?? "")) return;
  // A subscription that may still bill, and no way to reach Polar: keep the account.
  if (!billingEnabled())
    throw new HttpError(
      502,
      "billing_unavailable",
      "Couldn't cancel your subscription with the payment provider, so nothing was deleted. Try again later.",
    );
  for (let attempt = 1; ; attempt++) {
    try {
      // Already revoked or unknown to Polar counts as done: nothing is left to charge.
      await revokeIfLive(w.subscriptionId);
      return;
    } catch (err) {
      const upstream = ((err as HttpError).details as { upstreamStatus?: number } | undefined)
        ?.upstreamStatus;
      // Anything else (down, rate limited, a bad API key) could leave the card being charged,
      // so stop. Timeouts, rate limits, a subscription locked mid-update (409) and server errors
      // are worth another try.
      const transient =
        !upstream || upstream === 408 || upstream === 409 || upstream === 429 || upstream >= 500;
      if (!transient || attempt >= 3)
        throw new HttpError(
          502,
          "billing_unavailable",
          "Couldn't cancel your subscription with the payment provider, so nothing was deleted. Try again in a few minutes.",
        );
      await pause(attempt * 1000);
    }
  }
}
