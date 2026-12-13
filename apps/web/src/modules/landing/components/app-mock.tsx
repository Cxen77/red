import {
  ArrowCounterClockwiseIcon,
  CaretRightIcon,
  DotsThreeVerticalIcon,
  GitPullRequestIcon,
  MagnifyingGlassIcon,
  RobotIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { STORY } from "../story";
import { Progress, VerificationPanel } from "./product-ui";
import { Dot, type State } from "./ui";

/*
 * The product's screens rebuilt in code for the landing page, with the product's own sizes and
 * colors. They are pictures, not UI: not selectable, not focusable, described once for screen
 * readers.
 */

function QuietPill({ state, children }: { state: State; children: React.ReactNode }) {
  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11.5px] font-medium whitespace-nowrap text-[#ededed]/85 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04)]">
      <Dot state={state} />
      {children}
    </span>
  );
}

function GhostButton({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#161618] px-2.5 text-[12.5px] font-medium shadow-[0_0_0_1px_rgb(255_255_255/0.07),inset_0_1px_0_rgb(255_255_255/0.04)] [&_svg]:size-3.5">
      {children}
    </span>
  );
}

const ACTIVITY = [
  {
    title: "Recovery confirmed",
    body: `No new errors in the ${STORY.watchMin} min after release ${STORY.releaseSha} went live, across ${STORY.requests} requests to ${STORY.route}`,
    live: true,
  },
  {
    title: "Fix deployed",
    body: `Release ${STORY.releaseSha} contains the fix; watching for ${STORY.watchMin} min`,
  },
  {
    title: "PR merged",
    body: `Merged PR #${STORY.pr}. Recovery unconfirmed until a release with it runs clean.`,
  },
];

/** The incident page for the illustrative incident, in its recovered state. */
export function IncidentPageMock({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label={`The IncidentLens incident page for ${STORY.id}, "${STORY.title}": recovered, fixed by PR #${STORY.pr}, with the regression test failing 3 of 3 on the production commit and passing 3 of 3 with the fix`}
      className={cn(
        "pointer-events-none overflow-hidden rounded-xl bg-[#0f0f10] text-left select-none",
        className,
      )}
    >
      <div aria-hidden className="contents">
        <div className="flex h-12 items-center gap-3 border-b border-white/[0.06] px-5">
          <SidebarSimpleIcon className="size-4 text-[#6d6d75]" />
          <span className="h-4 w-px bg-white/[0.08]" />
          <span className="text-[13px] text-[#a0a0a7]">Incidents</span>
          <CaretRightIcon className="size-3 text-[#6d6d75]" />
          <span className="text-[13px] font-medium">{STORY.id}</span>
          <span className="ml-auto hidden h-8 w-[240px] items-center gap-2 rounded-lg bg-white/[0.04] px-3 text-[12.5px] text-[#6d6d75] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.05)] sm:flex">
            <MagnifyingGlassIcon className="size-3.5" /> Search incidents…
            <span className="ml-auto text-[11px]">⌘K</span>
          </span>
        </div>
        <div className="grid gap-5 p-5 md:grid-cols-[minmax(0,1fr)_260px] md:p-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="mono text-[12px] text-[#a0a0a7]">{STORY.id}</span>
              <QuietPill state="grey">Was critical</QuietPill>
              <span className="ml-auto hidden items-center gap-1.5 sm:flex">
                <GhostButton>
                  <RobotIcon /> Hand off
                </GhostButton>
                <GhostButton>
                  <ArrowCounterClockwiseIcon /> Reopen
                </GhostButton>
                <DotsThreeVerticalIcon className="size-4 text-[#6d6d75]" />
              </span>
            </div>
            <h3 className="mt-3 text-[22px] leading-tight font-semibold tracking-[-0.02em]">
              {STORY.title}
            </h3>
            <p className="mono mt-2 truncate text-[12.5px] text-[#a0a0a7]">{STORY.error}</p>

            <div className="mt-5 rounded-xl border border-white/[0.08] bg-white/[0.03] shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]">
              <div className="px-5 py-4">
                <p className="flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.015em]">
                  <Dot state="mint" className="size-2" /> Recovered
                </p>
                <p className="mt-1.5 pl-[18px] text-[13px] text-[#a0a0a7]">
                  Fixed by PR #{STORY.pr}, live in {STORY.releaseSha}. Confirmed 2 days ago.
                </p>
              </div>
              <dl className="grid grid-cols-3 border-t border-white/[0.06] sm:divide-x sm:divide-white/[0.04]">
                {[
                  ["Errors on the new release", "0"],
                  ["Requests checked", STORY.requests],
                  ["Watched", `${STORY.watchMin} min`],
                ].map(([k, v]) => (
                  <div key={k} className="px-5 py-3">
                    <dt className="text-[12px] text-[#a0a0a7]">{k}</dt>
                    <dd className="mt-1 text-[20px] tracking-[-0.02em] tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="border-t border-white/[0.06] px-5 py-3">
                <Progress reached={4} done />
              </div>
            </div>

            <div className="mt-6 border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-semibold tracking-[-0.01em]">Root cause</p>
                <span className="text-[12px] text-[#a0a0a7]">97% confidence · logic</span>
              </div>
              <p className="mt-3 text-[14px] leading-[22px]">
                Checkout returns 500 when the cart is empty, which also breaks the 'clear cart'
                flow.
              </p>
              <p className="mt-1.5 text-[13px] text-[#a0a0a7]">
                <span className="mono text-[#ededed]/85">calcTotal()</span> calls{" "}
                <span className="mono text-[#ededed]/85">reduce</span> without an initial value; for
                an empty array that throws.
              </p>
            </div>

            <div className="mt-6 border-t border-white/[0.06] pt-5">
              <p className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em]">
                Fix{" "}
                <span className="mono text-[12px] font-normal text-[#a0a0a7]">PR #{STORY.pr}</span>
              </p>
              <p className="mt-3 text-[14px]">
                Pass 0 as the initial value so an empty cart totals to zero.
              </p>
              <VerificationPanel className="mt-4" />
            </div>
          </div>

          <aside className="hidden flex-col gap-3 md:flex">
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
              <p className="text-[12.5px] text-[#a0a0a7]">Details</p>
              <dl className="mt-3 flex flex-col gap-2.5 text-[12.5px]">
                {[
                  ["Project", "acme-shop"],
                  ["Environment", "production"],
                  ["Events", String(STORY.events)],
                  ["Last seen", "2 days ago"],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <dt className="text-[#a0a0a7]">{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
              <p className="text-[12.5px] text-[#a0a0a7]">Activity</p>
              <ol className="mt-3 flex flex-col gap-3.5">
                {ACTIVITY.map((a) => (
                  <li key={a.title} className="flex gap-2.5">
                    <span
                      className={cn(
                        "mt-[5px] size-1.5 shrink-0 rounded-full",
                        a.live ? "bg-[#ededed]" : "bg-[#6d6d75]",
                      )}
                    />
                    <div className="min-w-0">
                      <p className="flex justify-between text-[12.5px] font-medium">
                        {a.title} <span className="font-normal text-[#6d6d75]">2d</span>
                      </p>
                      <p className="mt-0.5 line-clamp-3 text-[12px] leading-[17px] text-[#a0a0a7]">
                        {a.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

const ROWS: {
  title: string;
  id: string;
  culprit: string;
  sev: State;
  stage: string;
  stageState: State;
  pr?: number;
  events: string;
  seen: string;
}[] = [
  {
    title: STORY.title,
    id: STORY.id,
    culprit: "calcTotal (src/lib/cart.ts:7)",
    sev: "grey",
    stage: "Recovered",
    stageState: "mint",
    pr: STORY.pr,
    events: String(STORY.events),
    seen: "2 days ago",
  },
  {
    title: "Duplicate email blocks signup",
    id: "HF-005",
    culprit: "signup (src/app/api/signup/route.ts:18)",
    sev: "amber",
    stage: "Analyzing",
    stageState: "amber",
    events: "7",
    seen: "6 hours ago",
  },
  {
    title: "Redis connection refused in production",
    id: "HF-004",
    culprit: "TCPConnectWrap.afterConnect",
    sev: "red",
    stage: "Diagnosed",
    stageState: "blue",
    events: "1.3K",
    seen: "6 hours ago",
  },
  {
    title: "Dashboard crashes for logged-out visitors",
    id: "IL-001",
    culprit: "getUser (src/lib/auth.ts:6)",
    sev: "red",
    stage: "PR open",
    stageState: "blue",
    pr: 142,
    events: "214",
    seen: "6 hours ago",
  },
  {
    title: "Stripe webhook crashes without line items",
    id: "IL-003",
    culprit: "handleWebhook (src/lib/billing.ts:7)",
    sev: "red",
    stage: "Patch ready",
    stageState: "blue",
    events: "12",
    seen: "7 hours ago",
  },
];

/** The incidents list, with the illustrative incident on top. */
export function IncidentTableMock({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label={`The IncidentLens incidents list: ${STORY.id} "${STORY.title}" recovered with PR #${STORY.pr} and ${STORY.events} events, and four other incidents at different stages`}
      className={cn(
        "pointer-events-none flex flex-col gap-0.5 rounded-xl bg-[#111112] p-1.5 select-none",
        className,
      )}
    >
      <div aria-hidden className="contents">
        <div className="grid grid-cols-[minmax(0,1fr)_88px_64px_64px_88px] gap-x-4 items-center rounded-lg bg-white/[0.03] px-4 py-2 text-[12px] text-[#a0a0a7] max-sm:grid-cols-[minmax(0,1fr)_110px]">
          <span className="pl-4">Incident</span>
          <span>Stage</span>
          <span className="max-sm:hidden">PR</span>
          <span className="text-right max-sm:hidden">Events</span>
          <span className="text-right max-sm:hidden">Last seen</span>
        </div>
        {ROWS.map((r, i) => (
          <div
            key={r.id}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_88px_64px_64px_88px] gap-x-4 items-center rounded-lg px-4 py-3 max-sm:grid-cols-[minmax(0,1fr)_110px]",
              i === 0 && "bg-white/[0.035] shadow-[inset_0_0_0_1px_rgb(249_115_22/0.18)]",
            )}
          >
            <span className="flex min-w-0 items-start gap-3 overflow-hidden">
              <Dot state={r.sev} className="mt-[7px]" />
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-medium">{r.title}</span>
                <span className="mt-0.5 block max-w-[280px] truncate text-[12px] leading-[18px] text-[#858585]">
                  <span className="mono text-[#a0a0a7]">{r.id}</span> · acme-shop · production ·{" "}
                  {r.culprit}
                </span>
              </span>
            </span>
            <span>
              <QuietPill state={r.stageState}>{r.stage}</QuietPill>
            </span>
            <span className="flex items-center gap-1 text-[12.5px] text-[#a0a0a7] max-sm:hidden">
              {r.pr ? (
                <>
                  <GitPullRequestIcon className="size-3.5" />#{r.pr}
                </>
              ) : (
                <span className="text-[#6d6d75]">None</span>
              )}
            </span>
            <span className="text-right text-[13px] tabular-nums max-sm:hidden">{r.events}</span>
            <span className="text-right text-[12.5px] text-[#a0a0a7] max-sm:hidden">{r.seen}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
