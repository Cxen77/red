import { prisma } from "@hotfix/db";
import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";
import { unauthorized } from "../lib/errors";
import { getAuth } from "../modules/auth/better-auth";
import { subscriptionRequired, workspaceHasAccess } from "../modules/billing/billing.service";

// Reachable without a subscription: the account itself (sign out, delete) and paying.
const UNPAID_ROUTERS = new Set(["/v1/auth", "/v1/billing"]);

/**
 * Resolve the Better Auth session cookie into `req.auth`. On the hosted instance, everything
 * else answers 402 until the workspace subscribes.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const auth = await getAuth();
  if (!auth) return next(unauthorized("Set up GitHub sign-in first"));
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return next(unauthorized());

  const membership = await prisma.membership.findFirst({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
  });
  if (!membership) return next(unauthorized("No workspace for this account"));

  req.auth = {
    userId: session.user.id,
    workspaceId: membership.workspaceId,
    sessionId: session.session.id,
  };
  if (!UNPAID_ROUTERS.has(req.baseUrl) && !(await workspaceHasAccess(membership.workspaceId)))
    return next(subscriptionRequired());
  next();
};
