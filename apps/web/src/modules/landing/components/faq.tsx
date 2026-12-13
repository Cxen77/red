"use client";

import { HOSTED_PRICES } from "@hotfix/shared";
import { PlusIcon } from "@phosphor-icons/react";
import { Accordion } from "radix-ui";
import { HOSTED } from "@/lib/hosted";
import { GITHUB_URL } from "@/modules/marketing/constants";
import { Container, SectionHead } from "./ui";

const FAQS = [
  {
    q: "Does it push to main?",
    a: "Never directly. IncidentLens opens a PR on a hotfix/* branch. Your CI and branch protection apply; you approve the merge.",
  },
  {
    q: "What if it can't prove the fix?",
    a: `It opens no PR. The regression test has to fail 3/3 on the commit production ran with the production error, then pass 3/3 with the patch, in ${HOSTED ? "your E2B sandbox" : "E2B or a local Docker sandbox"}. If it can't, you get one message: what broke, what it checked, why it stopped and what to check next.`,
  },
  {
    q: "What if CI fails?",
    a: "IncidentLens reads the failing checks and pushes one corrected patch. If CI fails again, it stops and hands the incident to a person with the failure attached.",
  },
  HOSTED
    ? {
        q: "Where does my code go?",
        a: "This server reads the files the stack trace points at and sends them to the model you configured, and the repository at the right commit goes to your E2B sandbox for the tests. The incident, the diagnosis, the patch and the lines of code it cites are stored. The repository isn't. Self-host IncidentLens to keep everything on your own machines.",
      }
    : {
        q: "Where does my code go?",
        a: "To the model you configured (Claude, GPT, OpenRouter or a local Ollama model) and, if you set one up, your sandbox: E2B, or a local Docker container. IncidentLens runs on your server. The only thing it sends us is a daily anonymous count (version, platform, how many incidents and fixes), and one setting turns that off.",
      },
  {
    q: "Which languages and sources work?",
    a: "Node, Next.js, Bun, Python and Go stack traces, plus any Sentry SDK. Errors arrive through Vercel log drains, Sentry webhooks, the CLI, piped Docker logs or plain HTTP JSON, and a 500 with nothing logged still counts.",
  },
  HOSTED
    ? {
        q: "What does it cost?",
        a: `Here, $${HOSTED_PRICES.monthly} a month per workspace, billed monthly. You bring your own model and E2B keys, so those providers bill you for tokens and sandbox time. Repeated errors are grouped, so a noisy bug is diagnosed once. Cancel any time and keep access until the end of the month you paid for. Running IncidentLens on your own server is free: it's Apache 2.0 licensed.`,
      }
    : {
        q: "What does it cost to run?",
        a: "IncidentLens is free and Apache 2.0 licensed. You pay for your own server, sandbox time if you use E2B, and the model tokens each diagnosis uses. Repeated errors are grouped, so a noisy bug is diagnosed once.",
      },
];

export function Faq() {
  return (
    <section id="faq" className="l-rule py-24 max-sm:py-20">
      <Container className="grid gap-10 min-[960px]:grid-cols-12 min-[960px]:gap-6">
        <div className="min-[960px]:col-span-5">
          <SectionHead
            title="Questions before you install"
            body={
              <>
                Anything else,{" "}
                <a
                  href={`${GITHUB_URL}/issues`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--l-text)] underline decoration-white/25 underline-offset-4 hover:decoration-white/60"
                >
                  open an issue on GitHub
                </a>
              </>
            }
          />
        </div>
        <Accordion.Root
          type="single"
          collapsible
          defaultValue={FAQS[0]?.q}
          className="border-t border-[var(--l-line)] min-[960px]:col-span-7"
        >
          {FAQS.map((f) => (
            <Accordion.Item key={f.q} value={f.q} className="border-b border-[var(--l-line)]">
              <Accordion.Header>
                <Accordion.Trigger className="group flex min-h-14 w-full cursor-pointer items-center justify-between gap-6 py-4 text-left text-[15px] font-[450] outline-none focus-visible:text-white">
                  {f.q}
                  <PlusIcon
                    aria-hidden
                    className="size-4 shrink-0 text-[var(--l-dim)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-data-[state=open]:rotate-45"
                  />
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Content className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
                <p className="max-w-[60ch] pb-5 text-[14px] leading-[22px] text-pretty text-[var(--l-dim)]">
                  {f.a}
                </p>
              </Accordion.Content>
            </Accordion.Item>
          ))}
        </Accordion.Root>
      </Container>
    </section>
  );
}
