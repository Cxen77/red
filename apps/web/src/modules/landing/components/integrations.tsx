import {
  BellIcon,
  BracketsCurlyIcon,
  PlugIcon,
  TelegramLogoIcon,
  TerminalWindowIcon,
  WebhooksLogoIcon,
} from "@phosphor-icons/react/dist/ssr";
import { HOSTED } from "@/lib/hosted";
import { BrandLogo, type BrandName } from "@/modules/marketing/components/brand-logo";
import { Container, SectionHead } from "./ui";

type Item = { name: string; logo?: BrandName; how: string };
const ROWS: { id: string; label: string; hint: string; items: Item[] }[] = [
  {
    id: "sources",
    label: "Sources",
    hint: "Errors in",
    items: [
      { name: "Vercel", logo: "vercel", how: "Log drain" },
      { name: "Sentry", logo: "sentry", how: "Webhook" },
      { name: "Docker", logo: "docker", how: "Piped logs" },
      { name: "CLI", how: "npx hotfix-cli" },
      { name: "HTTP", how: "POST JSON" },
    ],
  },
  {
    id: "models",
    label: "Models",
    hint: "Your key",
    items: [
      { name: "Claude", logo: "claude", how: "Your key" },
      { name: "GPT", logo: "openai", how: "Your key" },
      { name: "OpenRouter", logo: "openrouter", how: "Any model" },
      // A local model needs a self-hosted IncidentLens: the hosted one only calls public addresses.
      ...(HOSTED ? [] : [{ name: "Ollama", logo: "ollama", how: "Local" } as const]),
      { name: "OpenAI-compatible", how: "Base URL" },
    ],
  },
  {
    id: "delivery",
    label: "Delivery",
    hint: "Results out",
    items: [
      { name: "Telegram", how: "Merge button" },
      { name: "Slack", logo: "slack", how: "Merge button" },
      { name: "Discord", logo: "discord", how: "Signed links" },
      { name: "PagerDuty", how: "Opens and closes" },
      { name: "Webhook", how: "JSON" },
    ],
  },
];

/* Dark marks need flipping to read on black; the rest are toned down to grey. */
const _DARK = new Set<BrandName>(["vercel", "openai", "ollama", "github"]);

/** Sources and destinations without a brand mark get a plain line icon in the same grey. */
function PlainIcon({ name }: { name: string }) {
  const cls = "size-5 text-[#c7c7c7]";
  if (name === "CLI") return <TerminalWindowIcon aria-hidden className={cls} />;
  if (name === "HTTP") return <BracketsCurlyIcon aria-hidden className={cls} />;
  if (name === "OpenAI-compatible") return <PlugIcon aria-hidden className={cls} />;
  if (name === "Webhook") return <WebhooksLogoIcon aria-hidden className={cls} />;
  if (name === "Telegram") return <TelegramLogoIcon aria-hidden weight="fill" className={cls} />;
  return <BellIcon aria-hidden className={cls} />;
}

const FACTS = HOSTED
  ? [
      ["Here or on your server", "Use this instance, or run Docker Compose on your own."],
      ["Your keys", "Claude, GPT, OpenRouter or any OpenAI-compatible API, and your E2B sandbox."],
      [
        "Your repository isn't kept",
        "This server fetches the files your model and sandbox need. It keeps the diagnosis, the patch and the lines it cites. Apache 2.0 licensed.",
      ],
    ]
  : [
      ["Runs on your server", "Docker Compose or from source. Your database, your queue."],
      ["Your model key", "Claude, GPT, OpenRouter or a local Ollama model."],
      [
        "Code goes only where you send it",
        "Your model, and your sandbox when it runs the tests. We only get an anonymous daily count, which one setting turns off. Apache 2.0 licensed.",
      ],
    ];

export function Integrations() {
  return (
    <section id="integrations" className="l-rule py-24 max-sm:py-20">
      <Container>
        <SectionHead
          title={
            <>
              {HOSTED ? "Your model," : "Your server,"}
              <br />
              {HOSTED ? "your keys, your stack" : "your model, your stack"}
            </>
          }
          body="Connect your error sources. Choose your model. Get the result where you work"
        />
        <div className="mt-14 grid gap-4 min-[960px]:grid-cols-3">
          {ROWS.map((r) => (
            <div key={r.id}>
              <div
                id={r.id}
                data-spotlight
                className="flex h-full flex-col rounded-xl border border-[var(--l-line)] bg-[var(--l-surface)] p-6 transition-[opacity,border-color,box-shadow] duration-300 ease-out data-[spot=off]:opacity-40 data-[spot=on]:border-[#f97316]/45 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] data-[spot=on]:shadow-[inset_0_1px_0_rgb(255_255_255/0.04),0_0_0_4px_rgb(249_115_22/0.07)]"
              >
                <div className="flex items-baseline justify-between">
                  <p className="text-[16px] font-[450] tracking-[-0.01em]">{r.label}</p>
                  <p className="mono text-[12px] text-[var(--l-dim)]">{r.hint}</p>
                </div>
                <ul className="mt-5 flex flex-col divide-y divide-white/[0.05]">
                  {r.items.map((it) => (
                    <li key={it.name} className="flex h-11 items-center gap-3">
                      <span className="flex size-8 items-center justify-center">
                        {it.logo ? (
                          <BrandLogo name={it.logo} className="size-5 brightness-0 invert-[0.8]" />
                        ) : (
                          <PlainIcon name={it.name} />
                        )}
                      </span>
                      <span className="text-[14px]">{it.name}</span>
                      <span className="mono ml-auto text-[12px] text-[var(--l-faint)]">
                        {it.how}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-xl border border-[var(--l-line)] bg-[var(--l-line)] sm:grid-cols-3">
          {FACTS.map(([k, v]) => (
            <div key={k} className="bg-[var(--l-bg)] p-5">
              <dt className="text-[14px] font-medium">{k}</dt>
              <dd className="mt-1.5 text-[13px] leading-[19px] text-pretty text-[var(--l-dim)]">
                {v}
              </dd>
            </div>
          ))}
        </dl>
      </Container>
    </section>
  );
}
