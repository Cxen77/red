import { createSign, randomBytes } from "node:crypto";
import { prisma } from "@hotfix/db";
import { appUrl, env } from "../../config/env";
import { decrypt, encrypt } from "../../lib/crypto";
import { badRequest, HttpError, permanent } from "../../lib/errors";
import { GithubClient } from "./github.client";

/**
 * The instance's GitHub App. It does two jobs:
 *  - signs people in (its OAuth client id/secret, via Better Auth), and
 *  - gives Hotfix short-lived tokens scoped to the repos it was installed on.
 *
 * Self-hosters create it in one click (manifest flow, stored encrypted in the database).
 * Hosted/infra-as-code setups can pass GITHUB_APP_* env vars instead.
 */
export interface GithubAppCredentials {
  appId: number;
  slug: string;
  name: string;
  htmlUrl: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
}

// Only a found app is cached. "No app yet" is read again each time, because the app can be
// created in another process (the API) while this one (the worker) keeps running.
let cached: GithubAppCredentials | undefined;

export async function getGithubApp(): Promise<GithubAppCredentials | null> {
  if (cached) return cached;
  if (
    env.GITHUB_APP_ID &&
    env.GITHUB_APP_SLUG &&
    env.GITHUB_CLIENT_ID &&
    env.GITHUB_CLIENT_SECRET &&
    env.GITHUB_APP_PRIVATE_KEY
  ) {
    cached = {
      appId: env.GITHUB_APP_ID,
      slug: env.GITHUB_APP_SLUG,
      name: env.GITHUB_APP_SLUG,
      htmlUrl: `https://github.com/apps/${env.GITHUB_APP_SLUG}`,
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      privateKey: env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
    return cached;
  }
  const row = await prisma.githubApp.findUnique({ where: { id: "default" } });
  if (!row) return null;
  cached = {
    appId: row.appId,
    slug: row.slug,
    name: row.name,
    htmlUrl: row.htmlUrl,
    clientId: row.clientId,
    clientSecret: decrypt(row.clientSecretEnc),
    privateKey: decrypt(row.privateKeyEnc),
  };
  return cached;
}

export function installUrl(app: Pick<GithubAppCredentials, "slug">): string {
  return `https://github.com/apps/${app.slug}/installations/new`;
}

// ── App JWT + installation tokens ──────────────────────────────────────────

function appJwt(app: GithubAppCredentials): string {
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iat: now - 60, exp: now + 540, iss: String(app.appId) })}`;
  const sig = createSign("RSA-SHA256").update(body).sign(app.privateKey).toString("base64url");
  return `${body}.${sig}`;
}

const tokenCache = new Map<number, { token: string; expiresAt: number }>();

/** A 1-hour token limited to the repos and permissions of one installation. */
export async function installationToken(installationId: number): Promise<string> {
  const hit = tokenCache.get(installationId);
  if (hit && hit.expiresAt - Date.now() > 5 * 60_000) return hit.token;
  const app = await getGithubApp();
  if (!app) throw badRequest("Set up the GitHub App first (Settings → GitHub & sandbox)");
  const res = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${appJwt(app)}`,
        accept: "application/vnd.github+json",
        "user-agent": "hotfix-oss",
      },
    },
  );
  if (res.status === 404)
    throw permanent(
      badRequest("Hotfix's GitHub App is no longer installed on this repository. Reinstall it."),
    );
  if (!res.ok)
    throw new HttpError(502, "github_error", `GitHub token request failed (${res.status})`);
  const data = (await res.json()) as { token: string; expires_at: string };
  tokenCache.set(installationId, {
    token: data.token,
    expiresAt: new Date(data.expires_at).getTime(),
  });
  return data.token;
}

export async function githubForInstallation(installationId: number): Promise<GithubClient> {
  return new GithubClient(await installationToken(installationId));
}

/** GitHub client for a project's repo, or a clear error when the repo isn't connected. */
export async function githubForProject(project: {
  githubInstallationId: number | null;
}): Promise<GithubClient> {
  if (!project.githubInstallationId)
    throw permanent(
      badRequest(
        "This project isn't connected to GitHub. Pick its repository again in the project settings.",
      ),
    );
  return githubForInstallation(project.githubInstallationId);
}

// ── What the signed-in user can see (their own OAuth token) ────────────────

export interface UserInstallation {
  id: number;
  account: string;
  accountType: string;
  avatarUrl: string | null;
  repos: { owner: string; name: string; defaultBranch: string; private: boolean }[];
}

async function userGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "hotfix-oss",
    },
  });
  if (res.status === 401) throw new HttpError(401, "github_reauth", "Sign in with GitHub again");
  if (!res.ok) throw new HttpError(502, "github_error", `GitHub request failed (${res.status})`);
  return (await res.json()) as T;
}

interface UserRepo {
  name: string;
  owner: { login: string };
  default_branch: string;
  private: boolean;
  /** The signed-in user's own access, which GitHub includes for user tokens. */
  permissions?: { admin?: boolean; maintain?: boolean; push?: boolean };
}

/**
 * Whether the user may change the repo. Hotfix opens and merges PRs with the app's token, so a
 * collaborator with read access could otherwise get write actions through Hotfix.
 */
export function canWrite(r: Pick<UserRepo, "permissions">): boolean {
  return !!(r.permissions?.push || r.permissions?.maintain || r.permissions?.admin);
}

/** Installations of our app the user can access, with the repos they can write to. */
export async function listUserInstallations(userToken: string): Promise<UserInstallation[]> {
  const { installations } = await userGet<{
    installations: {
      id: number;
      account: { login: string; type: string; avatar_url?: string } | null;
    }[];
  }>(userToken, "/user/installations?per_page=100");
  const all = await Promise.all(
    installations.map(async (i) => {
      const { repositories } = await userGet<{ repositories: UserRepo[] }>(
        userToken,
        `/user/installations/${i.id}/repositories?per_page=100`,
      );
      return {
        id: i.id,
        account: i.account?.login ?? "unknown",
        accountType: i.account?.type ?? "User",
        avatarUrl: i.account?.avatar_url ?? null,
        repos: repositories.filter(canWrite).map((r) => ({
          owner: r.owner.login,
          name: r.name,
          defaultBranch: r.default_branch,
          private: r.private,
        })),
      };
    }),
  );
  return all.filter((i) => i.repos.length > 0);
}

/** Confirms the user can write to `owner/repo` through one of their installations; returns its id. */
export async function resolveInstallationForUser(
  userToken: string,
  owner: string,
  repo: string,
): Promise<{ installationId: number; defaultBranch: string }> {
  const installs = await listUserInstallations(userToken);
  for (const i of installs) {
    const r = i.repos.find(
      (x) =>
        x.owner.toLowerCase() === owner.toLowerCase() &&
        x.name.toLowerCase() === repo.toLowerCase(),
    );
    if (r) return { installationId: i.id, defaultBranch: r.defaultBranch };
  }
  throw badRequest(
    `Hotfix's GitHub App isn't installed on ${owner}/${repo}, or you can't push to it. Install the app on that repository first, and check that you have write access.`,
  );
}

// ── One-click setup (GitHub App manifest flow) ─────────────────────────────

/** The manifest GitHub uses to pre-fill "Create GitHub App". */
export function appManifest() {
  // App names are unique across GitHub, so add a short suffix. People can rename it on GitHub.
  const host = new URL(appUrl).hostname.replace(/[^a-z0-9-]/gi, "-").slice(0, 18);
  return {
    name: `Hotfix ${host} ${randomBytes(2).toString("hex")}`.slice(0, 34),
    url: appUrl,
    description: "Diagnoses production errors and opens proven fix PRs for you to review.",
    public: false,
    redirect_url: `${appUrl}/api/v1/github/manifest/callback`,
    callback_urls: [`${appUrl}/api/auth/callback/github`],
    setup_url: `${appUrl}/api/v1/github/setup`,
    setup_on_update: true,
    request_oauth_on_install: false,
    // No webhook: Hotfix doesn't need GitHub events, and GitHub rejects non-public hook URLs.
    // No `workflows` permission: GitHub itself refuses any change to .github/workflows.
    default_permissions: {
      contents: "write",
      pull_requests: "write",
      issues: "write",
      metadata: "read",
      emails: "read",
      // Read-only: Hotfix waits for your CI on its PR before offering Merge.
      checks: "read",
      statuses: "read",
    },
    default_events: [],
  };
}

export async function createAppFromManifest(code: string): Promise<GithubAppCredentials> {
  if (await getGithubApp()) throw badRequest("A GitHub App is already set up for this instance");
  const res = await fetch(
    `https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,
    {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "hotfix-oss" },
    },
  );
  if (!res.ok)
    throw new HttpError(
      502,
      "github_error",
      `GitHub didn't accept the setup code (${res.status}). Try again.`,
    );
  const d = (await res.json()) as {
    id: number;
    slug: string;
    name: string;
    html_url: string;
    owner: { login: string } | null;
    client_id: string;
    client_secret: string;
    pem: string;
    webhook_secret: string | null;
  };
  await prisma.githubApp.create({
    data: {
      id: "default",
      appId: d.id,
      slug: d.slug,
      name: d.name,
      htmlUrl: d.html_url,
      ownerLogin: d.owner?.login ?? "",
      clientId: d.client_id,
      clientSecretEnc: encrypt(d.client_secret),
      privateKeyEnc: encrypt(d.pem),
      webhookSecretEnc: d.webhook_secret ? encrypt(d.webhook_secret) : null,
    },
  });
  cached = undefined;
  const app = await getGithubApp();
  if (!app) throw new Error("GitHub App was not saved");
  return app;
}
