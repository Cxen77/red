"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Switch } from "@/components/ui/switch";
import {
  ANALYTICS_ENABLED,
  analyticsOptedOut,
  identify,
  setAnalyticsOptOut,
  startAnalytics,
  track,
} from "@/lib/analytics";
import { noteLanding, reportAttribution } from "@/lib/attribution";
import { useMe } from "@/modules/auth/hooks/use-auth";

/**
 * Starts hosted-only analytics, and records clicks on elements marked
 * data-cta="target:location" (the sign-up, self-host and GitHub buttons). Renders nothing.
 */
export function AnalyticsStart() {
  const pathname = usePathname();
  // Again on each route change: analytics waits until the visitor leaves an action link.
  useEffect(() => {
    if (ANALYTICS_ENABLED && pathname) startAnalytics();
  }, [pathname]);
  // A new account lands on billing (hosted) or onboarding with where it came from in the address
  // (see attribution.ts and useGithubSignIn).
  // After hydration, which rewrites the address once.
  useEffect(() => {
    if (!ANALYTICS_ENABLED || (pathname !== "/billing" && pathname !== "/onboarding")) return;
    const timer = setTimeout(() => void reportAttribution(), 0);
    return () => clearTimeout(timer);
  }, [pathname]);
  useEffect(() => {
    if (!ANALYTICS_ENABLED) return;
    noteLanding();
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-cta]");
      const [target, location] = (el?.getAttribute("data-cta") ?? "").split(":");
      if (target && location) track("cta_clicked", { target, location });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  return null;
}

/** Inside the signed-in app: ties events to the account id. Renders nothing. */
export function AnalyticsIdentity() {
  const me = useMe();
  const id = me.data?.id;
  useEffect(() => {
    if (id) identify(id);
  }, [id]);
  return null;
}

/** The opt-out switch on the privacy page and in Settings. Hidden where there's no analytics. */
export function AnalyticsOptOut() {
  const id = useId();
  const [optedOut, setOptedOut] = useState<boolean | null>(null);
  useEffect(() => {
    if (ANALYTICS_ENABLED) void analyticsOptedOut().then(setOptedOut);
  }, []);
  if (!ANALYTICS_ENABLED || optedOut === null) return null;
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg p-4 shadow-[0_0_0_1px_var(--color-border)]">
      <label htmlFor={id} className="t-13 text-muted-foreground">
        Usage analytics in this browser. Turn it off to stop this browser sending page views and
        clicks.
      </label>
      <Switch
        id={id}
        checked={!optedOut}
        onCheckedChange={(on) => {
          setOptedOut(!on);
          void setAnalyticsOptOut(!on);
        }}
        aria-label="Usage analytics"
      />
    </div>
  );
}
