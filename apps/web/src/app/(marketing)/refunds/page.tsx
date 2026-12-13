import type { Metadata } from "next";
import { REFUNDS } from "@/modules/legal/content";
import { LegalPage } from "@/modules/legal/legal-page";

export const metadata: Metadata = { title: "Refund and cancellation policy" };

export default function Page() {
  return <LegalPage doc={REFUNDS} />;
}
