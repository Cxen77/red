import { notFound } from "next/navigation";
import { HOSTED } from "@/lib/hosted";
import { Footer } from "@/modules/landing/components/footer";
import { Nav } from "@/modules/landing/components/nav";
import { Container } from "@/modules/landing/components/ui";
import type { LegalDoc } from "./content";

/** Terms, privacy and refunds. Only the hosted instance has them; self-hosters write their own. */
export function LegalPage({ doc, after }: { doc: LegalDoc; after?: React.ReactNode }) {
  if (!HOSTED) notFound();
  return (
    <div className="landing min-h-screen">
      <Nav base="/" />
      <main>
        <Container className="max-w-[760px] py-20 md:py-28">
          <h1 className="text-[36px] leading-[1.1] font-[450] tracking-[-0.03em] md:text-[48px]">
            {doc.title}
          </h1>
          <p className="mt-3 text-[14px] text-[var(--l-dim)]">Last updated {doc.updated}</p>
          <p className="mt-8 text-[16px] leading-7 text-[var(--l-dim)]">{doc.intro}</p>
          {doc.sections.map((s) => (
            <section key={s.heading} className="mt-10">
              <h2 className="text-[20px] font-medium tracking-[-0.01em]">{s.heading}</h2>
              {s.body.map((p) => (
                <p key={p.slice(0, 40)} className="mt-3 text-[15px] leading-7 text-[var(--l-dim)]">
                  {p}
                </p>
              ))}
            </section>
          ))}
          {after && <div className="mt-6">{after}</div>}
        </Container>
      </main>
      <Footer base="/" bare />
    </div>
  );
}
