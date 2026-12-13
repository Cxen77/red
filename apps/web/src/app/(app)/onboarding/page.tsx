import type { Metadata } from "next";
import { OnboardingView } from "@/modules/overview/components/onboarding-view";

// Client-rendered after hydration (per-user data behind auth), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Get started" };

export default function OnboardingPage() {
  return <OnboardingView />;
}
