import type { Metadata } from "next";
import { TERMS } from "@/modules/legal/content";
import { LegalPage } from "@/modules/legal/legal-page";

export const metadata: Metadata = { title: "Terms of service" };

export default function Page() {
  return <LegalPage doc={TERMS} />;
}
