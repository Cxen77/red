"use client";

import { cn } from "@/lib/utils";
import { STORY } from "../story";
import { Spinner, Swap, usePlay } from "./motion";
import { BentoCard, Container, SectionHead, Status, Window } from "./ui";

/* One run of the regression test: three runs, each spinning then finishing, then the verdict. */
const RUN = [500, 650, 300, 550, 300, 550] as const;
const DONE = RUN.length; // the verdict

type Side = {
  tone: "red" | "mint";
  verdict: string;
  target: string;
  title: string;
  body: string;
};

const SIDES: Side[] = [
  {
    tone: "red",
    verdict: "Failing",
    target: STORY.prodSha,
    title: "Fails on production's commit",
    body: "The regression test runs three times on the commit production ran. It has to fail every time, with the error production saw.",
  },
  {
    tone: "mint",
    verdict: "Passing",
    target: `hotfix/${STORY.id.toLowerCase()}`,
    title: "Passes with the patch",
    body: "The same test passes 3/3 with the patch. IncidentLens opens a PR, then waits for your CI before asking you to merge.",
  },
];

/**
 * Where one side's run is: 0 started, then each run spins and finishes, DONE the verdict.
 * Every stage reads as a real state of the runner, so the card makes sense whenever it is seen.
 */
function RunWindow({ side, at }: { side: Side; at: number }) {
  const red = side.tone === "red";
  const finished = Math.min(3, Math.floor(at / 2));
  return (
    <Window
      title={STORY.testFile.split("/").pop()}
      meta={
        <Swap
          value={at < DONE ? "running" : "done"}
          className="justify-items-end"
          items={{
            running: (
              <Status tone="grey">
                <Spinner className="size-2.5" /> Running
              </Status>
            ),
            done: <Status tone={side.tone}>{side.verdict}</Status>,
          }}
        />
      }
      className="h-full rounded-b-none border-b-0 bg-[#101010]"
    >
      <div className="mono flex flex-col gap-1.5 p-5 text-[12.5px] leading-[22px] max-sm:p-4 max-sm:text-[12px]">
        {!red && (
          <div className="-mx-5 mb-2 flex flex-col max-sm:-mx-4">
            {(
              [
                ["−", STORY.diff.minus, "bg-[#ff6b6e]/[0.07] text-[#ff8f91]"],
                ["+", STORY.diff.plus, "bg-[#f97316]/[0.07] text-[#fb923c]"],
              ] as const
            ).map(([m, code, tone]) => (
              <span key={m} className={cn("flex gap-3 px-5 whitespace-pre max-sm:px-4", tone)}>
                <span className="shrink-0">{m}</span>
                {code}
              </span>
            ))}
          </div>
        )}
        <p className="whitespace-nowrap text-[#e4e4e4]">
          <span className="text-[var(--l-faint)]">$ </span>bun test --runs 3 @{side.target}
        </p>
        <div className="mt-2 flex flex-col gap-1">
          {[1, 2, 3].map((n) => {
            const start = n * 2 - 1; // 1, 3, 5: running; 2, 4, 6: finished
            const state = at === start ? "running" : at > start ? "done" : "queued";
            return (
              <p key={n} className="flex items-center gap-3 whitespace-nowrap">
                <span className="text-[var(--l-faint)]">run {n}/3</span>
                <Swap
                  value={state}
                  className="w-3 justify-items-center"
                  items={{
                    queued: (
                      <span className="mt-[6px] block size-2.5 rounded-full border border-dashed border-white/25" />
                    ),
                    running: <Spinner className="mt-[5px]" />,
                    done: red ? (
                      <span className="text-[#ff6b6e]">✗</span>
                    ) : (
                      <span className="text-[#f97316]">✓</span>
                    ),
                  }}
                />
                <Swap
                  value={state}
                  items={{
                    queued: <span className="text-[#6b6b6b]">queued</span>,
                    running: <span className="text-[#a1a1aa]">running</span>,
                    done: red ? (
                      <span className="flex gap-3">
                        <span className="text-[#d4d4d4]">TypeError</span>
                        <span className="text-[#a1a1aa]">at calcTotal (cart.ts:18)</span>
                      </span>
                    ) : (
                      <span className="flex gap-3">
                        <span className="text-[#d4d4d4]">empty cart totals to zero</span>
                        <span className="text-[#a1a1aa]">{[4, 3, 3][n - 1]}ms</span>
                      </span>
                    ),
                  }}
                />
              </p>
            );
          })}
        </div>
        <Swap
          value={at < DONE ? String(finished) : "verdict"}
          className="mt-3 whitespace-nowrap"
          items={{
            ...Object.fromEntries(
              [0, 1, 2].map((f) => [
                String(f),
                <span key={f} className="text-[#969696]">
                  {f}/3 runs finished
                </span>,
              ]),
            ),
            verdict: (
              <span className={red ? "text-[#ff8f91]" : "text-[#fb923c]"}>
                {red
                  ? "3/3 failed · production error matched"
                  : "3/3 passed · same regression test"}
              </span>
            ),
          }}
        />
        {red && (
          <p
            className={cn(
              "-mt-1 whitespace-nowrap text-[#8a8a8a] transition-opacity duration-200",
              at >= DONE ? "opacity-100" : "opacity-0",
            )}
          >
            {STORY.error}
          </p>
        )}
      </div>
    </Window>
  );
}

function RunCard({ side, label }: { side: Side; label: string }) {
  const [at, play, stop] = usePlay(RUN);
  return (
    <BentoCard
      title={side.title}
      body={side.body}
      label={label}
      onHover={play}
      onLeave={stop}
      className="h-[320px] max-sm:h-[300px]"
      art={<RunWindow side={side} at={at} />}
    />
  );
}

export function Proof() {
  return (
    <section id="proof" className="l-rule py-24 max-sm:py-20">
      <Container>
        <SectionHead
          className="max-w-[680px]"
          title={
            <>
              No proof,
              <br />
              no automatic PR
            </>
          }
          body="Checked against your repo, not guessed. If IncidentLens can't prove the fix, you get a handoff with what it checked, not a PR"
        />
        <div className="mt-14 grid gap-4 min-[960px]:grid-cols-2">
          {SIDES.map((s, i) => (
            <RunCard
              key={s.tone}
              side={s}
              label={
                i === 0
                  ? `The regression test fails 3 of 3 runs on ${STORY.prodSha} with the TypeError production saw.`
                  : `With the patch, the same test passes 3 of 3 runs on PR #${STORY.pr}.`
              }
            />
          ))}
        </div>
      </Container>
    </section>
  );
}
