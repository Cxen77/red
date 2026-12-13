import { toNodeHandler } from "better-auth/node";
import express, { type Express, Router } from "express";
import { trustProxy } from "./config/env";
import { errorHandler, notFoundHandler } from "./lib/errors";
import { VERSION } from "./lib/version";
import { registerModules } from "./modules";
import { authRouter } from "./modules/auth/auth.routes";
import { AUTH_BASE_PATH, type Auth, getAuth } from "./modules/auth/better-auth";

export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxy);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  // Better Auth (GitHub sign-in, sessions). Mounted before the JSON parser, which it doesn't want.
  const handlers = new WeakMap<Auth, ReturnType<typeof toNodeHandler>>();
  app.all(`${AUTH_BASE_PATH}/*splat`, async (req, res) => {
    const auth = await getAuth();
    if (!auth) {
      res.status(503).json({
        error: { code: "github_not_configured", message: "Set up the GitHub App first" },
      });
      return;
    }
    let handler = handlers.get(auth);
    if (!handler) {
      handler = toNodeHandler(auth);
      handlers.set(auth, handler);
    }
    type NodeArgs = Parameters<typeof handler>;
    await handler(req as unknown as NodeArgs[0], res as unknown as NodeArgs[1]);
  });

  // Keep the raw body around: webhook signatures (Vercel, Sentry) are computed over it.
  const keepRaw = (req: express.Request, _res: unknown, buf: Buffer) => {
    req.rawBody = buf;
  };
  app.use(express.json({ limit: "5mb", verify: keepRaw }));
  app.use(
    express.text({ type: ["text/plain", "application/x-ndjson"], limit: "5mb", verify: keepRaw }),
  );
  // Slack interactivity posts form-encoded payloads, signed over the raw body.
  app.use(express.urlencoded({ extended: false, limit: "1mb", verify: keepRaw }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "hotfix-api", version: VERSION, time: new Date().toISOString() });
  });

  const v1 = Router();
  v1.use("/auth", authRouter);
  registerModules(v1);
  app.use("/v1", v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
