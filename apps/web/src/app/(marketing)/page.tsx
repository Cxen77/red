import { Catch } from "@/modules/landing/components/catch";
import { Faq } from "@/modules/landing/components/faq";
import { FinalCta } from "@/modules/landing/components/final-cta";
import { Footer } from "@/modules/landing/components/footer";
import { Hero } from "@/modules/landing/components/hero";
import { Integrations } from "@/modules/landing/components/integrations";
import { Nav } from "@/modules/landing/components/nav";
import { Pipeline } from "@/modules/landing/components/pipeline";
import { Proof } from "@/modules/landing/components/proof";
import { Recovery } from "@/modules/landing/components/recovery";

/** One illustrative incident, told from the first error at 03:12 to recovery by morning. */
export default function LandingPage() {
  return (
    <div className="landing min-h-screen">
      <Nav />
      <main>
        <Hero />
        <Pipeline />
        <Catch />
        <Proof />
        <Recovery />
        <Integrations />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
