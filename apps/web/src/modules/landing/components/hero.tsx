import { GithubLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { HOSTED } from "@/lib/hosted";
import { GITHUB_URL } from "@/modules/marketing/constants";
import { IncidentPageMock } from "./app-mock";
import { StartLink } from "./start-link";
import { ButtonLink, Container } from "./ui";

export function Hero() {
  return (
    <section className="relative -mt-16 overflow-hidden pt-16">
      <Container className="relative pt-20 md:pt-[136px]">
        <div className="relative z-[1] max-w-[820px]">
          <h1 className="text-[42px] leading-[1.04] font-[450] tracking-[-0.03em] text-balance md:text-[56px] lg:text-[64px] lg:leading-[64px]">
            Production errors,
            <br className="hidden sm:block" />{" "}
            <span className="text-[#c5c5c5]">investigated &amp; fixed with proof</span>
          </h1>
          <p className="mt-4 max-w-[640px] text-[17px] leading-[28px] text-balance text-[var(--l-dim)] md:text-[18px]">
            {HOSTED
              ? "An evidence-verified AI on-call engineer, here or on your own server"
              : "An evidence-verified AI on-call engineer"}
            . Compresses noisy logs, correlates traces &amp; deploys, proves fixes with regression
            tests, and opens PRs for you to merge
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <StartLink cta="login:hero" />
            <ButtonLink
              href={GITHUB_URL}
              variant="secondary"
              className="bg-black/40 backdrop-blur"
              cta="github:hero"
            >
              <GithubLogoIcon className="size-4" /> Star on GitHub
            </ButtonLink>
          </div>
        </div>

        <div className="relative mt-10 mb-16">
          {/* Light rising from behind the window: a wide haze and a brighter core at the edge. */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1">
            <div
              className="absolute bottom-[-24px] left-1/2 h-[520px] w-[140%] -translate-x-1/2 max-sm:h-[300px]"
              style={{
                background:
                  "radial-gradient(50% 60% at 50% 100%, rgb(249 115 22 / 0.11), transparent 72%), radial-gradient(34% 34% at 50% 100%, rgb(249 115 22 / 0.16), transparent 75%), radial-gradient(16% 16% at 50% 100%, rgb(251 146 60 / 0.18), transparent 80%)",
              }}
            />
            <div className="absolute top-0 left-1/2 h-px w-[72%] -translate-x-1/2 bg-[linear-gradient(90deg,transparent,rgb(253_186_116/0.9)_50%,transparent)]" />
            <div className="absolute top-0 left-1/2 h-8 w-[46%] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(50%_50%_at_50%_50%,rgb(249_115_22/0.35),transparent)] blur-md" />
          </div>
          {/* Cut off and faded at the bottom. The 4px of room around the frame keeps that cut
              (and the mask) clear of the border, so the beam's corners aren't clipped. */}
          <div className="-mx-1 -mt-1 max-h-[644px] overflow-hidden px-1 pt-1 [mask-image:linear-gradient(to_bottom,#000_calc(100%-160px),transparent)]">
            <div
              className="relative rounded-[18px] border border-white/[0.1] bg-white/[0.03] p-1.5"
              style={{
                boxShadow:
                  "inset 0 1px 0 rgb(255 255 255 / 0.08), 0 50px 140px -30px rgb(249 115 22 / 0.18), 0 30px 60px -30px rgb(0 0 0 / 0.8)",
              }}
            >
              <IncidentPageMock />
              {/* Light travelling around the border, over the top and down both sides. */}
              <div
                aria-hidden
                className="l-beam pointer-events-none absolute -inset-px rounded-[18px]"
              />
            </div>
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-1 h-48 rounded-t-[18px] bg-[radial-gradient(60%_100%_at_50%_0%,rgb(249_115_22/0.09),transparent)] mix-blend-screen"
          />
        </div>
      </Container>
    </section>
  );
}
