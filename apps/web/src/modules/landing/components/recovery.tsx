"use client";

import { TelegramLogoIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { STEPS, STORY } from "../story";
import { LiveDot, Swap, usePlay } from "./motion";
import { MergeChat } from "./telegram-card";
import { BentoCard, Container, SectionHead, type STATUS, Status, Window } from "./ui";

const at = (k: string) => STEPS.find((s) => s.key === k)!.at.slice(0, 5);

/* Errors per five minutes on the route from 05:00; the release lands in bin 21. */
const RED = [2, 3, 4, 3, 5, 4, 3, 4, 6, 5, 7, 6, 8, 7, 9, 8, 6, 7, 8, 6, 5, 4];
/* Requests per five minutes in matrix cells, 05:00 to 07:50: traffic keeps climbing all morning. */
const TRAFFIC = [
  4, 4, 5, 4, 5, 5, 4, 5, 5, 6, 5, 6, 6, 5, 6, 6, 5, 6, 6, 5, 5, 5, 5, 5, 6, 5, 6, 6, 7, 6, 6, 7, 6,
  7,
];
const CLEAN = 12; // five-minute bins in the error-free hour
const BINS = RED.length + CLEAN;
const RELEASE = 21.6; // 06:48, in bins
const MERGE = 20.2; // 06:41
const ROWS = 7; // cells per column in the dot matrix
const GAP = 3; // px between cells
/* Where a bin starts across the matrix, gaps included, centred in the gap before it. */
const pct = (bin: number) => `calc((100% + ${GAP}px) * ${bin / BINS} - ${GAP / 2}px)`;

/*
 * The route watch's own steps on hover, each one landing with the row it explains: the merge,
 * the release, the clean five-minute bins lighting up one after another, then recovered.
 */
const S = { merged: 4, release: 7, recovered: 21 } as const;
const WATCH = [250, 350, 120, ...Array<number>(CLEAN - 1).fill(55), 180];
const watchAt = (w: number) =>
  w === 0 ? S.merged - 1 : w === 1 ? S.merged : w <= CLEAN + 2 ? S.release + w - 2 : S.recovered;

/* The chat's own steps, from the verified fix to "Recovered". */
const CHAT_PLAY = [450, 160, 600, 700, 700, 700];

function Watch({ s }: { s: number }) {
  const clean = Math.min(Math.max(s - S.release, 0), CLEAN);
  const released = s >= S.release;
  const recovered = s >= S.recovered;
  const rows: {
    on: boolean;
    at: string;
    tone: keyof typeof STATUS;
    status: string;
    detail: string;
  }[] = [
    {
      on: s >= S.merged,
      at: at("merged"),
      tone: "blue",
      status: "Merged",
      detail: `PR #${STORY.pr} from Telegram`,
    },
    {
      on: released,
      at: "06:48",
      tone: "blue",
      status: "Released",
      detail: `${STORY.releaseSha} contains #${STORY.pr}`,
    },
    {
      on: recovered,
      at: at("recovered"),
      tone: "mint",
      status: "Recovered",
      detail: `${STORY.watchMin} min, no errors`,
    },
  ];
  return (
    <Window
      title={STORY.route}
      meta="route watch"
      className="h-full rounded-b-none border-b-0 bg-[#101010]"
    >
      <div className="px-5 pt-5 max-sm:px-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <Swap
              value={released ? "clean" : "failing"}
              className="text-[24px] leading-none font-[450] tracking-[-0.02em]"
              items={{
                failing: <span className="text-[#ff8f91]">5xx at {STORY.rateAfter}</span>,
                clean: "No errors",
              }}
            />
            <Swap
              value={recovered ? "recovered" : released ? "watching" : "failing"}
              className="mt-2 grid text-[12.5px] whitespace-nowrap text-[var(--l-dim)] tabular-nums"
              items={{
                failing: `${STORY.events} errors since ${at("caught")}`,
                watching: `${clean * 5} of ${STORY.watchMin} min on ${STORY.releaseSha}`,
                recovered: `${STORY.watchMin} min on ${STORY.releaseSha} · ${STORY.requests} requests`,
              }}
            />
          </div>
          <Swap
            value={recovered ? "recovered" : released ? "watching" : "failing"}
            className="shrink-0 justify-items-end"
            items={{
              failing: <Status tone="red">Failing</Status>,
              watching: (
                <Status tone="blue">
                  <LiveDot /> Watching
                </Status>
              ),
              recovered: <Status tone="mint">Recovered</Status>,
            }}
          />
        </div>
        <div
          aria-hidden
          className="mono relative mt-6 h-4 text-[12px] leading-4 whitespace-nowrap max-sm:text-[10.5px]"
        >
          <span className="absolute left-0 text-[var(--l-faint)] max-sm:hidden">
            Requests / 5 min
          </span>
          <span
            className={cn(
              "absolute -translate-x-full pr-1.5 text-[var(--l-dim)] transition-opacity duration-300",
              s >= S.merged ? "opacity-100" : "opacity-0",
            )}
            style={{ left: pct(MERGE) }}
          >
            Merged {at("merged")}
          </span>
          <span
            className={cn(
              "absolute pl-1.5 text-[#d4d4d4] transition-opacity duration-300",
              released ? "opacity-100" : "opacity-0",
            )}
            style={{ left: pct(RELEASE) }}
          >
            Released 06:48
          </span>
        </div>
        {/* A dot matrix, as the dashboard draws traffic: one column per five minutes. */}
        <div aria-hidden className="relative mt-2">
          <div
            className="grid gap-[3px]"
            style={{ gridTemplateColumns: `repeat(${BINS}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: BINS }, (_, i) => {
              const v = RED[i];
              // Before the release: successful requests, then the failed ones stacked on top.
              // After it: the same traffic, every request clean, lit as the watch reaches it.
              const total = TRAFFIC[i] ?? 0;
              const failed = v === undefined ? 0 : Math.max(1, Math.round(v / 3));
              const lit = v === undefined && i - RED.length < clean;
              return (
                <div key={i} className="flex flex-col-reverse gap-[3px]">
                  {Array.from({ length: ROWS }, (_, k) => (
                    <span
                      key={k}
                      className={cn(
                        "aspect-square rounded-[1.5px] transition-colors duration-150 ease-out",
                        k >= total
                          ? "bg-white/[0.04]"
                          : v === undefined
                            ? lit
                              ? "bg-[#f97316]/60"
                              : "bg-white/[0.04]"
                            : k >= total - failed
                              ? v >= 8
                                ? "bg-[#ff6b6e]"
                                : "bg-[#ff6b6e]/70"
                              : "bg-white/[0.16]",
                      )}
                      style={lit && k < total ? { transitionDelay: `${k * 18}ms` } : undefined}
                    />
                  ))}
                </div>
              );
            })}
          </div>
          <span
            className={cn(
              "absolute -top-1.5 -bottom-1 border-l border-dashed border-white/35 transition-opacity duration-300",
              s >= S.merged ? "opacity-100" : "opacity-0",
            )}
            style={{ left: pct(MERGE) }}
          />
          <span
            className={cn(
              "absolute -top-1.5 -bottom-1 w-px bg-white/70 transition-opacity duration-300",
              released ? "opacity-100" : "opacity-0",
            )}
            style={{ left: pct(RELEASE) }}
          />
        </div>
        <div className="mono relative mt-2 h-4 text-[12px] leading-4 text-[#969696] max-sm:text-[11px]">
          {(
            [
              ["05:00", 0],
              ["06:00", 12],
              ["07:00", 24],
            ] as const
          ).map(([t, bin]) => (
            <span
              key={t}
              className={cn("absolute", bin > 0 && "-translate-x-1/2")}
              style={{ left: pct(bin) }}
            >
              {t}
            </span>
          ))}
          <span className="absolute right-0 max-sm:hidden">07:50</span>
        </div>
      </div>
      <ul className="mt-5 border-t border-white/[0.06]">
        {/* Newest first, like a feed: each row pops into its place as its event happens. */}
        {[...rows].reverse().map((r) => (
          <li
            key={r.status}
            className={cn(
              "grid h-10 grid-cols-[48px_88px_minmax(0,1fr)] items-center gap-3 border-b border-white/[0.05] px-5 transition-[opacity,translate,scale] ease-[cubic-bezier(0.23,1,0.32,1)] last:border-b-0 max-sm:grid-cols-[40px_84px_minmax(0,1fr)] max-sm:px-4",
              r.on
                ? "translate-y-0 scale-100 opacity-100 duration-300"
                : "-translate-y-1 scale-[0.98] opacity-0 duration-150",
            )}
          >
            <span className="mono text-[12px] text-[#969696] tabular-nums">{r.at}</span>
            <span>
              <Status tone={r.tone}>{r.status}</Status>
            </span>
            <span className="truncate text-[13px] text-[#cfcfcf] max-sm:text-[12px]">
              {r.detail}
            </span>
          </li>
        ))}
      </ul>
    </Window>
  );
}

export function Recovery() {
  const [chat, playChat, stopChat] = usePlay(CHAT_PLAY);
  const [watch, playWatch, stopWatch] = usePlay(WATCH);
  return (
    <section id="recovery" className="l-rule py-24 max-sm:py-20">
      <Container>
        <SectionHead
          title="Merged isn't recovered"
          body="Your merge starts the last check. IncidentLens follows the fix into production and only closes the incident once the route stays clean"
        />
        <div className="mt-14 grid gap-4 min-[960px]:grid-cols-2">
          <BentoCard
            title="Merge from Telegram or Slack"
            body="The verified fix arrives with its proof. Tap Merge and IncidentLens merges the PR, then tells you when the route is clean."
            label={`Telegram: ${STORY.id}, a verified fix, is merged with one tap. IncidentLens replies that it is watching ${STORY.route}, then that it recovered.`}
            className="h-[450px] max-sm:h-[500px]"
            onHover={playChat}
            onLeave={stopChat}
            art={
              <Window
                title={
                  <span className="flex items-center gap-1.5">
                    <TelegramLogoIcon aria-hidden weight="fill" className="size-3.5" />
                    IncidentLens bot
                  </span>
                }
                meta="Telegram"
                className="h-full rounded-b-none border-b-0 bg-[#101010]"
              >
                <MergeChat stage={chat} className="p-5 max-sm:p-4" />
              </Window>
            }
          />
          <BentoCard
            title="Recovered means a clean hour"
            body="IncidentLens waits for the release that contains the fix, then watches the route. Only an hour without errors closes the incident."
            label={`Route watch for ${STORY.route}: errors until the merge at 06:41 and the release of ${STORY.releaseSha} at 06:48, then no errors for ${STORY.watchMin} minutes.`}
            className="h-[450px] max-sm:h-[450px]"
            onHover={playWatch}
            onLeave={stopWatch}
            art={<Watch s={watchAt(watch)} />}
          />
        </div>
      </Container>
    </section>
  );
}
