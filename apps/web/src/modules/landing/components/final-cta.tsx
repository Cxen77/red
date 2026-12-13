import { HOSTED_PRICES } from "@hotfix/shared";
import { HOSTED } from "@/lib/hosted";
import { DOCS_URL, SELF_HOST_URL } from "@/modules/marketing/constants";
import { StartLink } from "./start-link";
import { ButtonLink, Container } from "./ui";

export function FinalCta() {
  return (
    <section className="l-rule overflow-hidden py-24 md:py-32">
      {/* The hero's light, turned over: the section's top edge is lit in its middle, and a faint
          haze falls from it onto the last ask. A bright line, a blurred core on it, then the haze. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0">
        <div
          className="absolute top-0 left-1/2 h-[420px] w-[140%] max-w-[1600px] -translate-x-1/2 max-sm:h-[260px]"
          style={{
            background:
              "radial-gradient(50% 60% at 50% 0%, rgb(249 115 22 / 0.07), transparent 72%), radial-gradient(34% 34% at 50% 0%, rgb(249 115 22 / 0.1), transparent 75%), radial-gradient(16% 16% at 50% 0%, rgb(251 146 60 / 0.12), transparent 80%)",
          }}
        />
        <div className="absolute top-0 left-1/2 h-px w-[min(72%,830px)] -translate-x-1/2 bg-[linear-gradient(90deg,transparent,rgb(253_186_116/0.9)_50%,transparent)]" />
        <div className="absolute top-0 left-1/2 h-8 w-[min(46%,530px)] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(50%_50%_at_50%_50%,rgb(249_115_22/0.32),transparent)] blur-md" />
      </div>
      <Container className="relative text-center">
        <h2 className="text-[36px] leading-[1.08] font-[450] tracking-[-0.03em] md:text-[56px] md:leading-[60px]">
          Put IncidentLens on call
        </h2>
        <p className="mx-auto mt-4 max-w-[30ch] text-[15px] leading-6 text-balance text-[var(--l-dim)] md:max-w-none md:text-[16px] md:leading-[26px]">
          {HOSTED
            ? `$${HOSTED_PRICES.monthly} a month per workspace here with your own keys, or free on your own server`
            : "Apache 2.0 licensed. Runs on your server with your model key"}
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <StartLink cta="login:final" />
          <ButtonLink
            href={HOSTED ? SELF_HOST_URL : DOCS_URL}
            variant="secondary"
            cta="self_host_docs:final"
          >
            {HOSTED ? "Self-host it" : "Read the docs"}
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
