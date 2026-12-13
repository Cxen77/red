import { prisma } from "@hotfix/db";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { appUrl, env, isProd, trustProxy } from "../../config/env";
import { capture } from "../../lib/analytics";
import { HttpError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { type GithubAppCredentials, getGithubApp } from "../github/github.app";

export const AUTH_BASE_PATH = "/api/auth";
export const SESSION_COOKIE_PREFIX = "hotfix";

function createAuth(app: GithubAppCredentials) {
  return betterAuth({
    appName: "Hotfix",
    baseURL: appUrl,
    basePath: AUTH_BASE_PATH,
    secret: env.SESSION_SECRET,
    trustedOrigins: [appUrl],
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    // GitHub is the only way in: no passwords to leak, phish or brute-force.
    emailAndPassword: { enabled: false },
    socialProviders: {
      github: { clientId: app.clientId, clientSecret: app.clientSecret },
    },
    account: {
      encryptOAuthTokens: true,
      accountLinking: { enabled: true, trustedProviders: ["github"] },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    advanced: {
      cookiePrefix: SESSION_COOKIE_PREFIX,
      useSecureCookies: isProd && appUrl.startsWith("https://"),
      ipAddress: {
        // Only trust forwarded IPs when a real reverse proxy sets them (see TRUST_PROXY).
        ipAddressHeaders: trustProxy ? ["x-forwarded-for"] : [],
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // The first person to sign in owns the instance. After that, sign-ups are closed
            // unless ALLOW_SIGNUP is on, so a public URL doesn't let strangers in.
            if (!env.ALLOW_SIGNUP && (await prisma.user.count()) > 0) {
              throw new APIError("FORBIDDEN", {
                message: "Sign-ups are closed on this Hotfix instance",
              });
            }
            return { data: user };
          },
          after: async (user) => {
            const first = user.name?.split(" ")[0] || "My";
            await prisma.workspace.create({
              data: {
                name: `${first}'s workspace`,
                settings: { create: {} },
                members: { create: { userId: user.id, role: "owner" } },
              },
            });
            logger.info("user signed up", { userId: user.id });
            capture(user.id, "signed_up");
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: { appId: number; auth: Auth } | null = null;

/** Better Auth needs the GitHub App's OAuth credentials, which may be created at runtime. */
export async function getAuth(): Promise<Auth | null> {
  const app = await getGithubApp();
  if (!app) return null;
  if (!instance || instance.appId !== app.appId)
    instance = { appId: app.appId, auth: createAuth(app) };
  return instance.auth;
}

/** The signed-in user's GitHub token (refreshed when expired), for listing their repos. */
export async function githubUserToken(userId: string): Promise<string> {
  const auth = await getAuth();
  const account = await prisma.account.findFirst({ where: { userId, providerId: "github" } });
  // "github_reauth", not a plain 401: the Hotfix session is fine, only the GitHub token isn't.
  // The web app logs people out on a plain 401, which would loop straight back here.
  if (!auth || !account) throw new HttpError(401, "github_reauth", "Sign in with GitHub");
  const tokens = await auth.api
    .getAccessToken({ body: { accountId: account.id, userId } })
    .catch(() => null);
  if (!tokens?.accessToken)
    throw new HttpError(401, "github_reauth", "Your GitHub sign-in expired. Sign in again.");
  return tokens.accessToken;
}
