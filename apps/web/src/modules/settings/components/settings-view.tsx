"use client";

import { SignOutIcon, TrashIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AnalyticsOptOut } from "@/components/analytics";
import { HeaderTabs, PageBody, PageHeader } from "@/components/shell/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api-client";
import { HOSTED } from "@/lib/hosted";
import { replaceUrl } from "@/lib/shallow-url";
import { useDeleteAccount, useLogout, useMe } from "@/modules/auth/hooks/use-auth";
import { ChannelsSettings } from "./channels-settings";
import { GithubSettings } from "./github-settings";
import { LlmSettings } from "./llm-settings";
import { SandboxSettings } from "./sandbox-settings";
import { SettingsCard } from "./settings-card";

function AccountSettings() {
  const me = useMe();
  const logout = useLogout();
  return (
    <SettingsCard title="Account" description="Your profile on this IncidentLens instance.">
      <dl className="grid max-w-lg grid-cols-[120px_1fr] gap-y-3 text-sm">
        <dt className="text-xs text-faint">Name</dt>
        <dd>{me.data?.name}</dd>
        <dt className="text-xs text-faint">Email</dt>
        <dd>{me.data?.email}</dd>
        <dt className="text-xs text-faint">Workspace</dt>
        <dd>{me.data?.workspaceName}</dd>
        {HOSTED && (
          <>
            <dt className="text-xs text-faint">Plan</dt>
            <dd>
              <Link href="/billing" className="text-mint hover:underline">
                Billing and invoices
              </Link>
            </dd>
          </>
        )}
      </dl>
      <div className="mt-6 max-w-lg">
        <AnalyticsOptOut />
      </div>
      <Button variant="outline" className="mt-6" onClick={() => logout.mutate()}>
        <SignOutIcon /> Sign out
      </Button>
    </SettingsCard>
  );
}

function DeleteAccount() {
  const del = useDeleteAccount();
  const [typed, setTyped] = useState("");
  return (
    <SettingsCard
      title="Delete account"
      description={`Removes your account. A workspace only you belong to is deleted with everything in it: projects, incidents, fixes, keys and channels${HOSTED ? ", and its subscription is cancelled" : ""}. Shared workspaces stay with their other members. Pull requests on GitHub are left alone.`}
    >
      <AlertDialog onOpenChange={() => setTyped("")}>
        <AlertDialogTrigger asChild>
          <Button variant="destructive">
            <TrashIcon /> Delete account
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This can't be undone. Type <span className="font-mono">delete</span> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            aria-label="Type delete to confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
          {del.isError && (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage(del.error)}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={typed.trim() !== "delete" || del.isPending}
              onClick={() => del.mutate()}
            >
              {del.isPending && <Spinner />} Delete account
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

export function SettingsView() {
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab = raw === "github" || raw === "notifications" || raw === "account" ? raw : "ai";

  return (
    <>
      <PageHeader
        narrow
        title="Settings"
        description="Keys, integrations and where IncidentLens should reach you."
      >
        <HeaderTabs
          value={tab}
          onChange={(t) => replaceUrl(`/settings?tab=${t}`)}
          tabs={[
            { key: "ai", label: "AI provider" },
            { key: "github", label: "GitHub & sandbox" },
            { key: "notifications", label: "Notifications" },
            { key: "account", label: "Account" },
          ]}
        />
      </PageHeader>
      <PageBody narrow>
        <div className="grid gap-6">
          {tab === "ai" && <LlmSettings />}
          {tab === "github" && (
            <>
              <GithubSettings />
              <SandboxSettings />
            </>
          )}
          {tab === "notifications" && <ChannelsSettings />}
          {tab === "account" && (
            <>
              <AccountSettings />
              <DeleteAccount />
            </>
          )}
        </div>
      </PageBody>
    </>
  );
}
