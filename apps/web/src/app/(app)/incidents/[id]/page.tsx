import type { Metadata } from "next";
import { Suspense } from "react";
import { IncidentDetailView } from "@/modules/incidents/components/incident-detail-view";

// Client-rendered after hydration (per-user data behind auth), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Incident" };

export default function IncidentPage() {
  return (
    <Suspense>
      <IncidentDetailView />
    </Suspense>
  );
}
