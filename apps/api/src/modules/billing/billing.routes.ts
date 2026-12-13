import { Router } from "express";
import { env } from "../../config/env";
import { HttpError } from "../../lib/errors";
import { workspaceId } from "../../lib/http";
import { logger } from "../../lib/logger";
import { requireAuth } from "../../middleware/auth";
import { applyWebhook, billingState, portalLink, startCheckout } from "./billing.service";
import { type PolarEvent, verifyWebhook } from "./polar";

export const billingRouter = Router();

/** Polar webhooks. Signed (Standard Webhooks); the signature is the authorization. */
billingRouter.post("/webhook", async (req, res) => {
  if (!env.POLAR_WEBHOOK_SECRET) throw new HttpError(404, "not_found", "Billing is off");
  const raw = req.rawBody ?? Buffer.from("");
  const headers = {
    id: String(req.headers["webhook-id"] ?? ""),
    timestamp: String(req.headers["webhook-timestamp"] ?? ""),
    signature: String(req.headers["webhook-signature"] ?? ""),
  };
  if (!verifyWebhook(env.POLAR_WEBHOOK_SECRET, headers, raw))
    throw new HttpError(401, "invalid_signature", "Bad webhook signature");
  let event: PolarEvent;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "bad_request", "Webhook body is not JSON");
  }
  if (typeof event?.type !== "string") throw new HttpError(400, "bad_request", "No event type");
  // Errors other than these reach the error handler as a 500, so Polar retries the delivery.
  const result = await applyWebhook(headers.id, event);
  logger.info("billing webhook", { type: event.type, id: headers.id, result });
  res.json({ ok: true });
});

billingRouter.get("/", requireAuth, async (req, res) => {
  res.json({ billing: await billingState(workspaceId(req), req.auth!.userId) });
});

billingRouter.post("/checkout", requireAuth, async (req, res) => {
  res.json({ url: await startCheckout(workspaceId(req), req.auth!.userId) });
});

billingRouter.post("/portal", requireAuth, async (req, res) => {
  res.json({ url: await portalLink(workspaceId(req), req.auth!.userId) });
});
