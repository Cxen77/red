import {
  BracketsCurlyIcon,
  CheckCircleIcon,
  CheckIcon,
  GitMergeIcon,
  GitPullRequestIcon,
} from "@phosphor-icons/react/dist/ssr";
import { InlineArrow } from "@/components/common/inline-arrow";
import { LogoMark } from "@/components/common/logo";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/modules/marketing/components/brand-logo";
import { STEPS, STORY } from "../story";
import { type Link, Links } from "./links";
import { Container, PANEL, SectionHead } from "./ui";

/* The first errors as the log drain delivers them. */
const LOG = ["03:12:08", "03:12:11", "03:12:12", "03:12:19", "03:12:26", "03:12:31"];

const DETAIL: Record<(typeof STEPS)[number]["key"], string> = {
  caught: `${STORY.events} errors`,
  grouped: "1 incident",
  diagnosed: "logic · 97%",
  reproduced: "fails 3/3",
  pr: `#${STORY.pr} · CI passed`,
  merged: "from Telegram",
  recovered: `${STORY.watchMin} min clean`,
};

const LINKS: Link[] = [
  { from: "log", to: "run" },
  { from: "sources", to: "run" },
  { from: "run", to: "pr" },
  { from: "run", to: "recovered" },
];

function CardTitle({ children, at }: { children: React.ReactNode; at?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="text-[14px] font-[450] tracking-[-0.01em]">{children}</p>
      {at && <span className="mono text-[12px] text-[#969696] tabular-nums">{at}</span>}
    </div>
  );
}

function ErrorLog() {
  return (
    <div data-node="log" className={cn(PANEL, "p-5")}>
      <CardTitle at={STEPS[0].at}>Errors from Vercel</CardTitle>
      <ul
        className="mono mt-4 flex flex-col gap-1.5 text-[12px] leading-[20px]"
        style={{ maskImage: "linear-gradient(to bottom, black 45%, transparent)" }}
      >
        {LOG.map((t) => (
          <li key={t} className="flex gap-3 whitespace-nowrap">
            <span className="text-[var(--l-faint)] tabular-nums">{t}</span>
            <span className="text-[#ff8f91]">500</span>
            <span className="truncate text-[var(--l-dim)]">POST {STORY.route}</span>
          </li>
        ))}
      </ul>
      <p className="mono mt-1 truncate text-[12px] text-[#d4d4d4]">TypeError · ×{STORY.events}</p>
    </div>
  );
}

function Sources() {
  const items = [
    { name: "Vercel", logo: "vercel" as const },
    { name: "Sentry", logo: "sentry" as const },
    { name: "HTTP", logo: null },
  ];
  return (
    <div data-node="sources" className={cn(PANEL, "p-5")}>
      <CardTitle>Watching</CardTitle>
      <div className="mt-4 flex flex-wrap gap-2">
        {items.map((s) => (
          <span
            key={s.name}
            className="inline-flex h-8 items-center gap-2 rounded-md bg-white/[0.04] px-2.5 text-[13px]"
          >
            {s.logo ? (
              <BrandLogo name={s.logo} className="size-3.5 brightness-0 invert-[0.85]" />
            ) : (
              <BracketsCurlyIcon aria-hidden className="size-3.5 text-[#d9d9d9]" />
            )}
            {s.name}
            <span className="size-1.5 rounded-full bg-[#f97316]" />
          </span>
        ))}
      </div>
    </div>
  );
}

/** The incident as IncidentLens works it: every step, its time, and the one wait for a person. */
function Run() {
  return (
    <div data-node="run" className={cn(PANEL, "border-[#343434] bg-[#141414] p-5")}>
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]">
          <LogoMark className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[16px] leading-[22px] font-[450] tracking-[-0.01em]">
            {STORY.title}
          </p>
          <p className="mono mt-0.5 text-[12px] text-[#969696]">
            {STORY.id} · {STORY.route}
          </p>
        </div>
      </div>
      <ol className="mt-5 flex flex-col">
        {STEPS.map((s) => {
          const last = s.key === "recovered";
          return (
            <li key={s.key}>
              {s.key === "merged" && (
                <p className="mono flex items-center gap-2 py-1.5 pl-[3px] text-[12px] text-[#969696]">
                  <span className="h-3 border-l border-dashed border-white/20" />
                  <span className="pl-3">3h 16m waiting for you</span>
                </p>
              )}
              <div className="flex h-8 items-center gap-2.5 text-[13px]">
                <CheckCircleIcon
                  aria-hidden
                  weight="fill"
                  className={cn("size-4 shrink-0", last ? "text-[#f97316]" : "text-[#5c5c5c]")}
                />
                <span className={last ? "text-[#f97316]" : "text-[#e4e4e4]"}>{s.label}</span>
                <span className="truncate text-[#969696]">{DETAIL[s.key]}</span>
                <span className="mono ml-auto shrink-0 text-[12px] text-[#969696] tabular-nums">
                  {s.at}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full w-full rounded-full bg-[#f97316]/80" />
      </div>
      <p className="mt-2.5 text-[13px] text-[#969696]">7 of 7 steps · one of them yours</p>
    </div>
  );
}

function PullRequest() {
  return (
    <div data-node="pr" className={cn(PANEL, "p-5")}>
      <CardTitle at={STEPS[4].at}>A verified pull request</CardTitle>
      <div className="mt-4 flex items-start gap-2">
        <GitPullRequestIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-[#f97316]" />
        <p className="min-w-0 text-[13px] leading-5">fix(cart): give reduce() an initial value</p>
        <span className="ml-auto text-[13px] text-[var(--l-faint)]">#{STORY.pr}</span>
      </div>
      <p className="mono mt-1.5 pl-6 text-[12px] text-[#969696]">
        <span className="text-[#f97316]">+1</span> <span className="text-[#ff8f91]">−1</span> ·
        hotfix/{STORY.id.toLowerCase()} <InlineArrow /> main
      </p>
      <div className="mt-4 flex gap-4 border-y border-white/[0.06] py-3 text-[12.5px] text-[var(--l-dim)]">
        {["Reproduced", "Tests", "CI"].map((c) => (
          <span key={c} className="flex items-center gap-1.5">
            <CheckIcon aria-hidden weight="bold" className="size-3 text-[#f97316]" />
            {c}
          </span>
        ))}
      </div>
      <span className="mt-4 flex h-8 items-center justify-center gap-1.5 rounded-md bg-[#ededed] text-[13px] font-medium text-[#0a0a0a]">
        <GitMergeIcon aria-hidden weight="bold" className="size-3.5" />
        Merge
      </span>
    </div>
  );
}

/*
 * The route's requests per five minutes, drawn as the Recovery section's dot matrix: grey cells
 * for requests that worked, red for the ones that failed, then the twelve clean bins of the
 * hour after the release in mint.
 */
const LOAD = [3, 3, 3, 3, 4, 3, 4, 4, 3, 4, 4, 4, 3, 4, 4, 4, 3, 4, 4, 3, 4, 4, 4, 3, 4, 4, 4, 4];
const FAILED = [1, 1, 2, 1, 1, 2, 2, 1, 2, 2, 3, 2, 2, 3, 2, 2];
const DOT_ROWS = 4;
const DOT_GAP = 3; // px between cells
/* Where the release lands: centred in the gap before the first clean bin. */
const RELEASED_AT = `calc((100% + ${DOT_GAP}px) * ${FAILED.length / LOAD.length} - ${DOT_GAP / 2}px)`;

function Recovered() {
  return (
    <div data-node="recovered" className={cn(PANEL, "p-5")}>
      <CardTitle at={STEPS[6].at}>Recovered</CardTitle>
      <p className="mt-3 text-[26px] leading-none font-[450] tracking-[-0.03em]">No errors</p>
      <p className="mt-2 text-[13px] text-[#969696]">
        {STORY.watchMin} min on {STORY.releaseSha} · {STORY.requests} requests
      </p>
      <div aria-hidden className="relative mt-4">
        <div
          className="grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${LOAD.length}, minmax(0, 1fr))` }}
        >
          {LOAD.map((total, i) => {
            const failed = FAILED[i];
            return (
              <div key={i} className="flex flex-col-reverse gap-[3px]">
                {Array.from({ length: DOT_ROWS }, (_, k) => (
                  <span
                    key={k}
                    className={cn(
                      "aspect-square rounded-[1.5px]",
                      k >= total
                        ? "bg-white/[0.04]"
                        : failed === undefined
                          ? "bg-[#f97316]/60"
                          : k >= total - failed
                            ? failed >= 3
                              ? "bg-[#ff6b6e]"
                              : "bg-[#ff6b6e]/70"
                            : "bg-white/[0.16]",
                    )}
                  />
                ))}
              </div>
            );
          })}
        </div>
        <span
          className="absolute -top-1.5 -bottom-1 w-px bg-white/70"
          style={{ left: RELEASED_AT }}
        />
      </div>
    </div>
  );
}

export function Pipeline() {
  return (
    <section id="how-it-works" className="l-rule py-24 max-sm:py-16">
      <Container>
        <SectionHead
          title="From first error to recovered"
          body="Follow one verified fix from the first error at 3am to recovery by morning. You approve the merge"
        />
        <div className="mt-14">
          <div
            role="img"
            aria-label={`One incident in IncidentLens: ${STORY.events} errors from Vercel become ${STORY.id}, which is diagnosed, reproduced and fixed in a verified pull request, merged from Telegram and recovered after ${STORY.watchMin} error-free minutes.`}
            className="pointer-events-none relative grid items-center gap-0 select-none min-[960px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)] min-[960px]:gap-14"
          >
            <Links links={LINKS} />
            <div className="flex flex-col gap-4">
              <ErrorLog />
              <Sources />
            </div>
            <span aria-hidden className="mx-auto h-6 w-px bg-[#343434] min-[960px]:hidden" />
            <Run />
            <span aria-hidden className="mx-auto h-6 w-px bg-[#343434] min-[960px]:hidden" />
            <div className="flex flex-col gap-4">
              <PullRequest />
              <Recovered />
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
