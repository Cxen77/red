"use client";

import { type BillingDTO, HOSTED_LIMITS, HOSTED_PRICES } from "@hotfix/shared";
import { ArrowRightIcon, CheckIcon, CreditCardIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api-client";
import { SELF_HOST_URL } from "@/modules/marketing/constants";
import { SettingsCard } from "@/modules/settings/components/settings-card";
import { useBilling, useCheckout, usePortal } from "../hooks/use-billing";

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";
/** How long to wait for Polar's webhook after checkout before offering the plan again. */
const CONFIRM_MS = 90_000;

/** True for the first CONFIRM_MS after `start` turns true. */
function useConfirming(start: boolean): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!start) return;
    const t = setTimeout(() => setDone(true), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [start]);
  return start && !done;
}

const date = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

const STATUS_TEXT: Record<string, string> = {
  past_due: "The last payment failed, so access is paused. Update your card to restore it.",
  unpaid: "The last payment failed, so the subscription ended.",
  paused: "Paused.",
  canceled: "Ended.",
  incomplete: "The first payment hasn't gone through yet.",
  incomplete_expired: "The first payment didn't go through.",
};

const INCLUDED = [
  `Diagnoses, reproductions and fix PRs on up to ${HOSTED_LIMITS.projects} projects`,
  "Telegram, Slack, Discord, PagerDuty and webhook alerts",
  "Your own model and E2B keys, billed to you by those providers",
  "Cancel any time and keep access until the end of the month you paid for",
];

function Plans({ billing }: { billing: BillingDTO }) {
  const checkout = useCheckout();
  return (
    <SettingsCard
      title="Subscribe"
      description="One subscription covers your workspace. Your keys stay yours: model tokens and sandbox time are billed by those providers."
    >
      <div className="grid gap-3 rounded-lg p-4 shadow-[0_0_0_1px_var(--color-mint)] sm:max-w-sm">
        <div>
          <div className="text-sm text-muted-foreground">Monthly</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            ${billing.prices.monthly}
            <span className="text-sm font-normal text-muted-foreground"> / month</span>
          </div>
          <div className="t-12 mt-1 text-faint">Plus any tax shown at checkout</div>
        </div>
        <Button disabled={!billing.isOwner || checkout.isPending} onClick={() => checkout.mutate()}>
          {checkout.isPending ? <Spinner /> : <CreditCardIcon />} Subscribe
        </Button>
      </div>
      <ul className="t-13 mt-5 grid gap-1.5 text-muted-foreground">
        {INCLUDED.map((line) => (
          <li key={line} className="flex items-start gap-2">
            <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-mint" /> {line}
          </li>
        ))}
      </ul>
      {!billing.isOwner && (
        <p className="t-13 mt-4 text-warning">Only the workspace owner can subscribe.</p>
      )}
      {checkout.isError && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{errorMessage(checkout.error)}</AlertDescription>
        </Alert>
      )}
      <Leave />
    </SettingsCard>
  );
}

function Leave() {
  return (
    <p className="t-13 mt-5 text-muted-foreground">
      Rather not pay?{" "}
      <a
        href={SELF_HOST_URL}
        data-cta="self_host_docs:billing"
        className="text-mint hover:underline"
      >
        Run IncidentLens on your own server
      </a>{" "}
      for free. It's open source. To leave instead,{" "}
      <Link href="/settings?tab=account" className="text-mint hover:underline">
        sign out or delete your account
      </Link>
      .
    </p>
  );
}

function Current({ billing }: { billing: BillingDTO }) {
  const portal = usePortal();
  const end = billing.currentPeriodEnd ? date(billing.currentPeriodEnd) : null;
  // "active" without access: the period ended and no renewal has come through.
  const stale = billing.status === "active" && !billing.hasAccess;
  const line =
    billing.status !== "active"
      ? null
      : stale
        ? `The renewal hasn't come through yet, so access is paused. Check Manage billing${CONTACT ? ` or write to ${CONTACT}` : ""}.`
        : billing.cancelAtPeriodEnd
          ? end && `Cancelled. Access until ${end}.`
          : end && `Renews on ${end}.`;
  return (
    <SettingsCard
      title="IncidentLens monthly"
      description={[STATUS_TEXT[billing.status ?? ""], line].filter(Boolean).join(" ")}
      badge={billing.hasAccess ? "Active" : "Inactive"}
      ok={billing.hasAccess}
      warn={billing.status === "past_due" || stale}
    >
      <div className="flex flex-wrap gap-3">
        {billing.canManage && billing.isOwner && (
          <Button variant="outline" disabled={portal.isPending} onClick={() => portal.mutate()}>
            {portal.isPending ? <Spinner /> : <CreditCardIcon />} Manage billing
          </Button>
        )}
        {billing.hasAccess && (
          <Button asChild variant="ghost">
            <Link href="/onboarding">
              Set up IncidentLens <ArrowRightIcon />
            </Link>
          </Button>
        )}
      </div>
      {billing.canManage && billing.isOwner && (
        <p className="t-13 mt-4 text-muted-foreground">
          Update your card, download invoices or cancel in Manage billing.
        </p>
      )}
    </SettingsCard>
  );
}

export function BillingView() {
  const params = useSearchParams();
  const returning = params.get("checkout") === "done";
  const billing = useBilling(returning);
  const b = billing.data;
  const waiting = returning && !!b && !b.hasAccess;
  // While the payment webhook is on its way, hide the plans so nobody pays twice.
  const confirming = useConfirming(waiting);

  return (
    <>
      <PageHeader narrow title="Billing" description="Your plan on this IncidentLens instance." />
      <PageBody narrow>
        <div className="grid gap-6">
          {billing.isPending ? (
            <Skeleton className="h-48" />
          ) : billing.isError ? (
            <p className="t-13 text-warning">{errorMessage(billing.error)}</p>
          ) : !b?.enabled && b?.hasAccess && !b?.status ? (
            <SettingsCard
              title="No billing here"
              description="This IncidentLens instance doesn't charge for anything. Everything is included."
            >
              <Button asChild variant="outline">
                <Link href="/overview">Back to IncidentLens</Link>
              </Button>
            </SettingsCard>
          ) : !b?.enabled ? (
            <SettingsCard
              title="Billing is unavailable right now"
              description={`${b?.hasAccess ? "Your subscription and this workspace keep working; billing just can't be managed here at the moment." : `Hosted IncidentLens costs $${b?.prices.monthly ?? HOSTED_PRICES.monthly} a month per workspace. Subscriptions can't be bought at the moment, so this workspace has no access yet.`}${CONTACT ? ` Questions? Write to ${CONTACT}.` : ""}`}
            >
              <Leave />
            </SettingsCard>
          ) : (
            <>
              {confirming && (
                <Alert>
                  <AlertDescription className="flex items-center gap-2">
                    <Spinner className="size-3" /> Confirming your payment. This takes a few
                    seconds.
                  </AlertDescription>
                </Alert>
              )}
              {waiting && !confirming && (
                <Alert>
                  <AlertDescription>
                    Your payment hasn't been confirmed yet. If you were charged, it shows up here
                    within a few minutes; don't pay again.
                    {CONTACT && ` If it doesn't, write to ${CONTACT}.`}
                  </AlertDescription>
                </Alert>
              )}
              {b.deleteAfter && (
                <Alert variant="destructive">
                  <AlertDescription>
                    {b.canSubscribe
                      ? `Your subscription ended. This workspace's projects, incidents and keys are deleted on ${date(b.deleteAfter)} unless you subscribe again.`
                      : `This workspace's projects, incidents and keys are deleted on ${date(b.deleteAfter)} unless the renewal goes through. Check Manage billing${CONTACT ? ` or write to ${CONTACT}` : ""}.`}
                  </AlertDescription>
                </Alert>
              )}
              {b.dataDeleted && (
                <Alert>
                  <AlertDescription>
                    Your subscription ended more than 30 days ago, so this workspace's projects,
                    incidents and keys were deleted. Subscribe to start again.
                  </AlertDescription>
                </Alert>
              )}
              {b.status && <Current billing={b} />}
              {!b.hasAccess && b.canSubscribe && !confirming && <Plans billing={b} />}
            </>
          )}
        </div>
      </PageBody>
    </>
  );
}
