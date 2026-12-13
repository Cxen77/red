import { HOSTED_LIMITS, HOSTED_PRICES } from "@hotfix/shared";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { SELF_HOST_URL } from "@/modules/marketing/constants";
import { StartLink } from "./start-link";
import { ButtonLink, Container } from "./ui";

const HOSTED_PLAN = [
  `Diagnoses, reproductions and fix PRs on up to ${HOSTED_LIMITS.projects} projects`,
  `Up to ${HOSTED_LIMITS.channels} alert channels on Slack, Discord, PagerDuty, webhooks and Telegram, with at most ${HOSTED_LIMITS.telegramChannels} on Telegram`,
  `${HOSTED_LIMITS.incidentsPerDay} new incidents and ${HOSTED_LIMITS.releasesPerDay} releases a day; repeats of known errors always count`,
  "Your own model and E2B keys, billed to you by those providers",
  "Access starts as soon as the payment goes through",
  "Cancel any time and keep access until the end of the month you paid for",
];

const SELF_HOSTED = [
  "The same software, Apache 2.0 licensed",
  "Runs on your server with Docker Compose",
  "No limits on projects, channels or incidents",
  "Your model key, or a local model with Ollama",
  "Only an anonymous daily count, which you can turn off",
];

function Plan({
  name,
  blurb,
  price,
  terms,
  items,
  cta,
  featured,
}: {
  name: string;
  blurb: string;
  price: string;
  terms: string;
  items: string[];
  cta: React.ReactNode;
  featured?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-xl p-6 md:p-7",
        featured
          ? "border border-[#f97316]/50 bg-[var(--l-surface)] shadow-[inset_0_1px_0_rgb(255_255_255/0.04),0_0_0_4px_rgb(249_115_22/0.04)]"
          : "border border-transparent max-md:border-[var(--l-line)]",
      )}
    >
      <h2 className="text-[18px] font-medium tracking-[-0.01em]">{name}</h2>
      <p className="mt-1.5 text-[14px] text-[var(--l-dim)]">{blurb}</p>
      <p className="mt-7 flex items-baseline gap-2">
        <span className="text-[48px] leading-none font-[450] tracking-[-0.04em] tabular-nums">
          {price}
        </span>
        <span className="font-mono text-[13px] text-[var(--l-dim)]">/month</span>
      </p>
      <p className="mt-3 font-mono text-[12px] text-[var(--l-dim)]">{terms}</p>
      <ul className="mt-8 flex flex-1 flex-col gap-3">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3 text-[14px] leading-6">
            <ArrowRightIcon
              aria-hidden
              weight="bold"
              className={cn(
                "mt-1.5 size-3 shrink-0",
                featured ? "text-[#f97316]" : "text-[var(--l-dim)]",
              )}
            />
            <span className="text-[#cfcfcf]">{item}</span>
          </li>
        ))}
      </ul>
      <div className="mt-9">{cta}</div>
    </div>
  );
}

/** The /pricing page. Hosted builds only: a self-hosted instance has nothing to sell. */
export function Pricing() {
  return (
    <section className="pt-20 pb-24 max-sm:pt-14 max-sm:pb-20">
      <Container>
        <div className="max-w-[720px]">
          <h1 className="text-[40px] leading-[1.05] font-[450] tracking-[-0.035em] text-balance md:text-[60px]">
            One flat price, <span className="text-[var(--l-dim)]">not a bill per fix.</span>
          </h1>
          <p className="mt-5 max-w-[560px] text-[15px] leading-6 text-pretty text-[var(--l-dim)] md:text-[16px] md:leading-[26px]">
            ${HOSTED_PRICES.monthly} a month per workspace for the hosted service, with your own
            model and sandbox keys. Or run the same software on your own server for free.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <StartLink
              cta="login:pricing_hero"
              signedInHref="/billing"
              signedInLabel={
                <>
                  Go to billing <ArrowRightIcon aria-hidden weight="bold" className="size-3.5" />
                </>
              }
            >
              Get started <ArrowRightIcon aria-hidden weight="bold" className="size-3.5" />
            </StartLink>
            <ButtonLink href={SELF_HOST_URL} variant="secondary" cta="self_host_docs:pricing_hero">
              Self-host it <ArrowRightIcon aria-hidden weight="bold" className="size-3.5" />
            </ButtonLink>
          </div>
        </div>

        <div className="mt-16 grid gap-6 md:grid-cols-2 md:gap-8">
          <Plan
            featured
            name="IncidentLens Cloud"
            blurb="Hosted at incidentlens.dev, for teams that don't want to run a server."
            price={`$${HOSTED_PRICES.monthly}`}
            terms="Per workspace, plus tax at checkout. No free trial."
            items={HOSTED_PLAN}
            cta={
              <StartLink
                cta="login:pricing"
                className="w-full"
                signedInHref="/billing"
                signedInLabel={
                  <>
                    Go to billing <ArrowRightIcon aria-hidden weight="bold" className="size-3.5" />
                  </>
                }
              >
                Get started <ArrowRightIcon aria-hidden weight="bold" className="size-3.5" />
              </StartLink>
            }
          />
          <Plan
            name="Self-hosted"
            blurb="On your own server, for teams that want everything in-house."
            price="$0"
            terms="Free forever. You pay for your server, tokens and sandbox."
            items={SELF_HOSTED}
            cta={
              <ButtonLink
                href={SELF_HOST_URL}
                variant="secondary"
                className="w-full"
                cta="self_host_docs:pricing"
              >
                Read the quick start{" "}
                <ArrowRightIcon aria-hidden weight="bold" className="size-3.5" />
              </ButtonLink>
            }
          />
        </div>
      </Container>
    </section>
  );
}
