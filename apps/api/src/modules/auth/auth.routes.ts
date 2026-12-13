import { Router } from "express";
import { z } from "zod";
import { parseBody } from "../../lib/http";
import { requireAuth } from "../../middleware/auth";
import { rateLimit } from "../../middleware/rate-limit";
import * as auth from "./auth.service";
import { SESSION_COOKIE_PREFIX } from "./better-auth";

/** Sign-in, sign-out and sessions are Better Auth's (/api/auth/*); these are app-level extras. */
export const authRouter = Router();

authRouter.get("/config", async (_req, res) => {
  res.json(await auth.authConfig());
});

authRouter.get("/me", requireAuth, async (req, res) => {
  res.json({ user: await auth.getMe(req.auth!.userId) });
});

/** Where a new account came from (hosted analytics). Ignored for accounts older than 30 min. */
authRouter.post(
  "/attribution",
  requireAuth,
  // Once per account (the window outlasts the 30 minutes it's accepted for), so a reload or a
  // second tab can't count a sign-up twice.
  rateLimit({ limit: 1, windowMs: 60 * 60_000, key: (req) => `attribution:${req.auth!.userId}` }),
  async (req, res) => {
    const tag = z.string().max(200).optional();
    const body = parseBody(
      z.object({ source: tag, medium: tag, campaign: tag, referrer: tag }),
      req,
    );
    await auth.recordAttribution(req.auth!.userId, body);
    res.status(204).end();
  },
);

/** Deletes the signed-in account. The body must say "delete", so a stray request can't. */
authRouter.delete("/me", requireAuth, async (req, res) => {
  parseBody(z.object({ confirm: z.literal("delete", "Type delete to confirm") }), req);
  await auth.deleteAccount(req.auth!.userId);
  // The session row is gone; drop the cookies too, or the web app keeps treating us as signed in.
  for (const secure of ["", "__Secure-"])
    for (const name of ["session_token", "session_data", "dont_remember"])
      res.clearCookie(`${secure}${SESSION_COOKIE_PREFIX}.${name}`, {
        path: "/",
        // Browsers only accept a __Secure- cookie, even an expired one, with Secure set.
        secure: !!secure,
      });
  res.status(204).end();
});
