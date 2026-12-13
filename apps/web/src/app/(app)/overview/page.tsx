import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewView } from "@/modules/overview/components/overview-view";

// Client-rendered after hydration (per-user data behind auth), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage() {
  return (
    <Suspense>
      <OverviewView />
    </Suspense>
  );
}
