"use client";

import { ArrowSquareOutIcon, GithubLogoIcon, LockSimpleIcon } from "@phosphor-icons/react";
import { Notice } from "@/components/app/primitives";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ApiError, errorMessage } from "@/lib/api-client";
import { useGithubSignIn } from "@/modules/auth/hooks/use-auth";
import { useGithubInstallations, useSettings } from "../hooks/use-settings";
import { SettingsCard } from "./settings-card";

export function GithubSettings() {
  const { data } = useSettings();
  const installs = useGithubInstallations();
  const reconnect = useGithubSignIn("/settings?tab=github");
  const app = data?.github.app;
  const list = installs.data?.installations ?? [];
  const repoCount = list.reduce((n, i) => n + i.repos.length, 0);
  // GitHub sign-in expired: the installation list is unknown, so reconnecting is the one next step.
  const needsReauth =
    installs.isError &&
    installs.error instanceof ApiError &&
    installs.error.code === "github_reauth";

  return (
    <SettingsCard
      title="GitHub"
      description="IncidentLens's GitHub App reads the files in a stack trace and opens pull requests, only on the repositories you install it on. Tokens are short-lived and scoped to those repos."
      badge={
        needsReauth
          ? "Sign-in expired"
          : repoCount
            ? `${repoCount} repo${repoCount === 1 ? "" : "s"}`
            : app
              ? "Not installed"
              : "Not set up"
      }
      ok={repoCount > 0}
      warn={needsReauth}
    >
      <div className="grid gap-4">
        {installs.isPending ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Loading your installations…
          </div>
        ) : installs.isError ? (
          installs.error instanceof ApiError && installs.error.code === "github_reauth" ? (
            <Notice
              icon={<GithubLogoIcon />}
              title="Reconnect GitHub"
              action={
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => reconnect.mutate()}
                  disabled={reconnect.isPending}
                >
                  {reconnect.isPending && <Spinner />} Reconnect
                </Button>
              }
            >
              to see which repositories IncidentLens can reach. Your projects keep working meanwhile.
            </Notice>
          ) : (
            <p className="t-13 text-warning">{errorMessage(installs.error)}</p>
          )
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            The app isn't installed on any repository you can push to yet.
          </p>
        ) : (
          <ul className="grid gap-2">
            {list.map((i) => (
              <li
                key={i.id}
                className="rounded-lg bg-white/[0.03] p-3 shadow-[0_0_0_1px_rgb(255_255_255/0.05)]"
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  {i.avatarUrl ? (
                    // biome-ignore lint/performance/noImgElement: tiny remote avatar
                    <img src={i.avatarUrl} alt="" className="size-5 rounded" />
                  ) : (
                    <GithubLogoIcon />
                  )}
                  {i.account}
                  <span className="text-xs font-normal text-faint">
                    {i.repos.length} repo{i.repos.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {i.repos.map((r) => (
                    <span
                      key={`${r.owner}/${r.name}`}
                      className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5 font-mono text-xs"
                    >
                      {r.private && <LockSimpleIcon className="size-3 text-faint" />}
                      {r.name}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {app && !needsReauth && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant={list.length ? "outline" : "default"}>
              <a href={app.installUrl}>
                <GithubLogoIcon />{" "}
                {list.length ? "Add or remove repositories" : "Install on repositories"}
              </a>
            </Button>
            <Button asChild variant="ghost">
              <a href={app.htmlUrl} target="_blank" rel="noreferrer">
                App settings <ArrowSquareOutIcon aria-hidden />
              </a>
            </Button>
          </div>
        )}
        <p className="t-12 text-muted-foreground">
          IncidentLens only pushes to hotfix/* branches. It has no permission to change GitHub Actions
          workflows, so GitHub itself rejects any edit to them.
        </p>
      </div>
    </SettingsCard>
  );
}
