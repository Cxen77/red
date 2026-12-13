import type { Metadata } from "next";
import { Suspense } from "react";
import { BillingView } from "@/modules/billing/components/billing-view";

// Client-rendered after hydration (per-user data behind auth), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Billing" };

export default function BillingPage() {
  return (
    <Suspense>
      <BillingView />
    </Suspense>
  );
}
