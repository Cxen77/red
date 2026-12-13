import { CheckIcon, GitPullRequestIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { STORY } from "../story";
import { Dot, type State } from "./ui";

/* Pieces of the real product UI, rebuilt with its tokens for the illustrative incident. */

const STAGES = ["Diagnosed", "Reproduced", "PR & CI", "Merged", "Recovered"] as const;

/** The product's five-stage progress row. `reached` stages are done; `next` waits on a person. */
export function Progress({
  reached,
  next,
  done,
}: {
  reached: number;
  next?: number;
  done?: boolean;
}) {
  return (
    <ol aria-label="Progress" className="flex flex-wrap items-center gap-x-1 gap-y-2">
      {STAGES.map((s, i) => {
        const complete = done && i === STAGES.length - 1;
        const isDone = i <= reached;
        const isNext = next === i;
        const label = isNext && s === "Merged" ? "Awaiting merge" : s;
        return (
          <li key={s} className="flex flex-auto items-center gap-1.5 last:flex-none">
            <span
              aria-hidden
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-full",
                complete
                  ? "bg-[#f97316]/15 text-[#f97316]"
                  : isDone
                    ? "text-[var(--l-dim)]"
                    : isNext
                      ? "ring-1 ring-[#6aa8f8]/80 ring-inset"
                      : "ring-1 ring-white/[0.14] ring-inset",
              )}
            >
              {(isDone || complete) && <CheckIcon className="size-3" weight="bold" />}
            </span>
            <span
              className={cn(
                "text-[12.5px] whitespace-nowrap",
                complete
                  ? "font-medium text-[#f97316]"
                  : isNext
                    ? "font-medium text-[var(--l-text)]"
                    : isDone
                      ? "text-[var(--l-dim)]"
                      : "text-[var(--l-faint)]",
              )}
            >
              {label}
            </span>
            {i < STAGES.length - 1 && (
              <span aria-hidden className="mx-1.5 h-px min-w-3 flex-1 bg-white/[0.08]" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function VerifyRow({
  label,
  hint,
  value,
  note,
  noteTone = "dim",
}: {
  label: string;
  hint?: string;
  value: string;
  note?: string;
  noteTone?: "dim" | "amber";
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <span className="text-[13px] text-[var(--l-dim)]">
        {label}
        {hint && <span className="mono ml-1.5 text-[11.5px] text-[var(--l-faint)]">{hint}</span>}
      </span>
      <span className="mono shrink-0 text-right text-[12.5px]">
        <span className="font-medium text-[var(--l-text)]">{value}</span>
        {note && (
          <span className={noteTone === "amber" ? "text-[#f2b450]" : "text-[var(--l-dim)]"}>
            {" · "}
            {note}
          </span>
        )}
      </span>
    </div>
  );
}

export function VerificationPanel({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.015]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5">
        <span className="text-[13px] font-medium">Verification</span>
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--l-dim)]">
          <Dot state="mint" /> Reproduced and fixed
        </span>
      </div>
      <div className="divide-y divide-white/[0.04]">
        <VerifyRow
          label="Before the fix"
          hint={STORY.prodSha}
          value="3/3 failed"
          note="production error"
        />
        <VerifyRow label="With the fix" value="3/3 passed" />
        <VerifyRow label="CI" value="passed" note={STORY.checks} />
      </div>
    </div>
  );
}

export function Diff({ className }: { className?: string }) {
  return (
    <div
      className={cn("overflow-hidden rounded-lg border border-white/[0.07] bg-black/30", className)}
    >
      <div className="mono flex items-center justify-between border-b border-white/[0.06] px-4 py-2 text-[12px] text-[var(--l-dim)]">
        <span>{STORY.file}</span>
        <span>
          <span className="text-[#f97316]">+1</span> <span className="text-[#ff6b6e]">−1</span>
        </span>
      </div>
      <pre className="mono overflow-x-auto py-2 text-[12.5px] leading-6">
        <code>
          <span className="block bg-[#ff6b6e]/[0.07] px-4 text-[#ffb3b4]">
            <span className="mr-3 select-none text-[#ff6b6e]">−</span>
            {STORY.diff.minus}
          </span>
          <span className="block bg-[#f97316]/[0.07] px-4 text-[#fed7aa]">
            <span className="mr-3 select-none text-[#f97316]">+</span>
            {STORY.diff.plus}
          </span>
        </code>
      </pre>
    </div>
  );
}

/** The incident page's status card in its "Verified fix, ready to merge" state. */
export function HeroIncidentCard() {
  return (
    <div className="l-card overflow-hidden text-left">
      <div className="flex items-center gap-2 border-b border-[var(--l-line)] px-5 py-3">
        <span className="mono text-[12px] text-[var(--l-dim)]">{STORY.id}</span>
        <Pill2 state="red">Critical</Pill2>
        <span className="mono ml-auto text-[11px] text-[var(--l-faint)]">
          Illustrative incident
        </span>
      </div>
      <div className="px-5 pt-5">
        <h3 className="text-[19px] leading-tight font-semibold tracking-[-0.015em]">
          {STORY.title}
        </h3>
        <p className="mono mt-1.5 truncate text-[12px] text-[var(--l-dim)]">{STORY.error}</p>
      </div>
      <div className="mx-5 mt-5 rounded-xl border border-white/[0.08] bg-white/[0.03] shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]">
        <div className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-2.5 text-[16px] font-semibold tracking-[-0.015em]">
              <Dot state="blue" className="size-2" /> Verified fix, ready to merge
            </p>
            <p className="mt-1.5 max-w-[42ch] pl-[18px] text-[13px] leading-[19px] text-pretty text-[var(--l-dim)]">
              The regression test failed on {STORY.prodSha} with the production error and passes
              with the patch. CI passed.
            </p>
          </div>
          <span className="inline-flex h-7 shrink-0 cursor-default items-center gap-1.5 self-start rounded-md bg-[#ededed] px-2.5 text-[12.5px] font-medium text-[#0a0a0a]">
            <GitPullRequestIcon aria-hidden className="size-3.5" /> Merge PR #{STORY.pr}
            <span className="sr-only">(example)</span>
          </span>
        </div>
        <div className="border-t border-white/[0.06] px-4 py-3">
          <Progress reached={2} next={3} />
        </div>
      </div>
      <div className="p-5">
        <VerificationPanel />
      </div>
    </div>
  );
}

function Pill2({ state, children }: { state: State; children: React.ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11px] font-medium text-[#ededed]/85">
      <Dot state={state} />
      {children}
    </span>
  );
}
