import { Router } from "express";
import { z } from "zod";
import { appUrl, isHosted } from "../../config/env";
import { signToken, verifyToken } from "../../lib/crypto";
import { conflict, forbidden } from "../../lib/errors";
import { parseQuery } from "../../lib/http";
import { logger } from "../../lib/logger";
import { requireAuth } from "../../middleware/auth";
import { rateLimit } from "../../middleware/rate-limit";
import { githubUserToken } from "../auth/better-auth";
import {
  appManifest,
  createAppFromManifest,
  getGithubApp,
  installUrl,
  listUserInstallations,
} from "./github.app";

export const githubRouter = Router();

// A hosted instance gets its GitHub App from env vars; nobody may create one through the UI.
githubRouter.use("/manifest", (_req, _res, next) => {
  next(isHosted() ? forbidden("The GitHub App is configured by the operator") : undefined);
});

/**
 * First-run setup: what the login page posts to GitHub to create this instance's GitHub App.
 * Only works while no app exists, so it can't be used to replace a configured app.
 */
githubRouter.get("/manifest", rateLimit({ limit: 20, windowMs: 60_000 }), async (req, res) => {
  if (await getGithubApp()) throw conflict("This instance already has a GitHub App");
  const { org } = parseQuery(
    z.object({
      org: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9-]{1,39}$/)
        .optional()
        .or(z.literal("")),
    }),
    req,
  );
  const state = signToken({ p: "github-manifest" }, 60 * 60);
  const base = org
    ? `https://github.com/organizations/${org}/settings/apps/new`
    : "https://github.com/settings/apps/new";
  res.json({ action: `${base}?state=${encodeURIComponent(state)}`, manifest: appManifest() });
});

/** GitHub redirects here after "Create GitHub App" with a one-time code. */
githubRouter.get("/manifest/callback", async (req, res) => {
  const code = String(req.query.code ?? "");
  const state = verifyToken<{ p: string }>(String(req.query.state ?? ""));
  if (!code || state?.p !== "github-manifest") {
    return res.redirect(
      `${appUrl}/login?github_error=${encodeURIComponent("Setup link expired. Try again.")}`,
    );
  }
  try {
    await createAppFromManifest(code);
    res.redirect(`${appUrl}/login?github=ready`);
  } catch (err) {
    logger.warn("github app setup failed", { err });
    res.redirect(`${appUrl}/login?github_error=${encodeURIComponent((err as Error).message)}`);
  }
});

/** GitHub sends people here after installing the app on more repositories. */
githubRouter.get("/setup", (_req, res) => {
  res.redirect(`${appUrl}/projects?installed=1`);
});

/** Repos the signed-in user can connect: our app's installations they have access to. */
githubRouter.get("/installations", requireAuth, async (req, res) => {
  const app = await getGithubApp();
  const installations = await listUserInstallations(await githubUserToken(req.auth!.userId));
  res.json({ installations, installUrl: app ? installUrl(app) : null });
});
