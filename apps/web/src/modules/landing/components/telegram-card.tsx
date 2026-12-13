import { LogoMark } from "@/components/common/logo";
import { cn } from "@/lib/utils";
import { STEPS, STORY } from "../story";

const at = (k: string) => STEPS.find((s) => s.key === k)!.at.slice(0, 5);

const EASE = "ease-[cubic-bezier(0.23,1,0.32,1)]";

/** The bot's avatar beside a bubble. It fades rather than jumps as the newest bubble changes. */
function Avatar({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full bg-[#161616] ring-1 ring-white/10 transition-opacity duration-200",
        on ? "opacity-100" : "opacity-0",
      )}
    >
      <LogoMark className="size-3" />
    </span>
  );
}

/** One bot bubble, drawn the way Telegram draws it: the tail corner by the avatar, time inside. */
export function Bubble({
  children,
  time,
  avatar,
  name,
}: {
  children: React.ReactNode;
  time?: string;
  avatar?: boolean;
  name?: boolean;
}) {
  return (
    <div className="flex items-end gap-2.5">
      <Avatar on={!!avatar} />
      <div
        className={cn(
          "min-w-0 rounded-2xl bg-[#1c1c1c] px-3.5 pt-2.5 pb-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] transition-[border-radius] duration-200",
          avatar && "rounded-bl-[6px]",
        )}
      >
        {name && <p className="mb-1 text-[13px] font-medium text-[#fb923c]">IncidentLens</p>}
        {children}
        {time && <p className="mono mt-1 text-right text-[10.5px] text-[var(--l-faint)]">{time}</p>}
      </div>
    </div>
  );
}

/** Three dots while the bot is writing. */
function Typing() {
  return (
    <Bubble avatar>
      <span className="flex h-[19px] items-center gap-1 pb-1">
        {[0, 160, 320].map((d) => (
          <span
            key={d}
            className="size-1.5 animate-pulse rounded-full bg-[#8a8a8a]"
            style={{ animationDelay: `${d}ms`, animationDuration: "900ms" }}
          />
        ))}
      </span>
    </Bubble>
  );
}

/**
 * A place in the chat for one message. Its space is always kept, so nothing below it moves:
 * the message fades up into it, and the typing dots sit in it while the bot writes.
 */
function Slot({
  show,
  typing,
  children,
  className,
}: {
  show: boolean;
  typing?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <div
        className={cn(
          "transition-[opacity,translate]",
          EASE,
          show ? "translate-y-0 opacity-100 duration-300" : "translate-y-1 opacity-0 duration-150",
        )}
      >
        {children}
      </div>
      <div
        aria-hidden
        className={cn(
          "absolute top-0 left-0 transition-opacity duration-150",
          typing ? "opacity-100" : "opacity-0",
        )}
      >
        <Typing />
      </div>
    </div>
  );
}

/** Stages of the chat, in the order they happen. The last one is the chat at rest. */
export const CHAT = {
  press: 1,
  merged: 2,
  typing: 3,
  watching: 4,
  typing2: 5,
  recovered: 6,
} as const;

/**
 * The bot's chat: the verified fix, Merge tapped, then IncidentLens saying it is watching and, later,
 * that the route recovered. `stage` replays it; at rest (CHAT.recovered) the whole chat shows.
 */
export function MergeChat({ stage, className }: { stage: number; className?: string }) {
  const merged = stage >= CHAT.merged;
  return (
    <div className={cn("flex flex-col", className)}>
      <Bubble time={at("pr")} name avatar={stage < CHAT.typing}>
        <p className="text-[13.5px] leading-5 font-medium">{STORY.id} · Verified fix ready</p>
        <p className="mt-1 text-[13px] leading-[19px] text-pretty text-[#bdbdbd]">{STORY.cause}</p>
        <p className="mono mt-2 text-[11.5px] text-[var(--l-dim)]">
          PR #{STORY.pr} · <span className="text-[#fb923c]">+1</span>{" "}
          <span className="text-[#ff8f91]">−1</span> · CI passed
        </p>
      </Bubble>
      <div className="mt-1.5 ml-[38px] grid grid-cols-2 gap-1">
        <span
          className={cn(
            "relative h-9 overflow-hidden rounded-lg text-[13px] font-medium transition-transform duration-150",
            EASE,
            stage === CHAT.press && "scale-[0.97]",
          )}
        >
          {/* Two faces, crossfaded with a little blur so they read as one button changing. */}
          <span
            className={cn(
              "absolute inset-0 flex items-center justify-center bg-[#ededed] text-[#0a0a0a] transition-[opacity,filter] duration-200",
              merged ? "opacity-0 blur-[2px]" : "opacity-100 blur-0",
            )}
          >
            Merge
          </span>
          <span
            className={cn(
              "absolute inset-0 flex items-center justify-center bg-[#173a2c] text-[#fb923c] transition-[opacity,filter] duration-200",
              merged ? "opacity-100 blur-0" : "opacity-0 blur-[2px]",
            )}
          >
            ✓ Merged
          </span>
        </span>
        <span className="flex h-9 items-center justify-center rounded-lg bg-white/[0.07] text-[13px] text-[#d4d4d4]">
          Dismiss
        </span>
      </div>
      <Slot show={stage >= CHAT.watching} typing={stage === CHAT.typing} className="mt-3">
        <Bubble time={at("merged")} avatar={stage === CHAT.watching}>
          <p className="text-[13px] leading-[19px] text-[#d4d4d4]">
            Merged #{STORY.pr}. Watching {STORY.route} once it ships.
          </p>
        </Bubble>
      </Slot>
      <Slot show={stage >= CHAT.recovered} typing={stage === CHAT.typing2} className="mt-1.5">
        <Bubble time={at("recovered")} avatar={stage >= CHAT.recovered}>
          <p className="text-[13px] leading-[19px] text-[#d4d4d4]">
            <span className="text-[#fb923c]">Recovered.</span> No errors for {STORY.watchMin} min on{" "}
            {STORY.releaseSha}.
          </p>
        </Bubble>
      </Slot>
    </div>
  );
}
