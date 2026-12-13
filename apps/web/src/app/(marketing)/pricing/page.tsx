import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HOSTED } from "@/lib/hosted";
import { Footer } from "@/modules/landing/components/footer";
import { Nav } from "@/modules/landing/components/nav";
import { Pricing } from "@/modules/landing/components/pricing";

export const metadata: Metadata = { title: "Pricing" };

/** Hosted builds only, like the legal pages: a self-hosted instance sells nothing. */
export default function Page() {
  if (!HOSTED) notFound();
  return (
    <div className="landing min-h-screen">
      <Nav base="/" />
      <main>
        <Pricing />
      </main>
      <Footer base="/" bare />
    </div>
  );
}
