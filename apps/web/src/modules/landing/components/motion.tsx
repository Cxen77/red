"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * A sequence an illustration plays on demand. `steps[i]` is how long step i lasts before the
 * next. At rest it shows the finished state, which is also what the server renders.
 *
 * `play` starts it after a short pause, so a pointer just passing over the card does nothing.
 * `stop` cancels it and returns to rest at once; the parts it drives fade with transitions, so
 * that reads as a quick settle, not a snap. Reduced motion never plays.
 */
export function usePlay(steps: readonly number[]) {
  const [step, setStep] = useState(steps.length);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const key = steps.join(",");
  useEffect(() => () => clearTimeout(timer.current), []);
  const play = useCallback(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const durations = key.split(",").map(Number);
    clearTimeout(timer.current);
    const run = (s: number) => {
      setStep(s);
      if (s < durations.length) timer.current = setTimeout(() => run(s + 1), durations[s]);
    };
    timer.current = setTimeout(() => run(0), 140);
  }, [key]);
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    setStep(key.split(",").length);
  }, [key]);
  return [step, play, stop] as const;
}

/** A spinner drawn as a quarter arc, for a step still running. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-white/15 border-t-[#d4d4d4]",
        className,
      )}
    />
  );
}

/** A live dot with a soft ping, as products mark what is being watched right now. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("relative inline-flex size-1.5 shrink-0", className)}>
      <span className="absolute inset-0 animate-ping rounded-full bg-[#f97316] opacity-60 motion-reduce:hidden" />
      <span className="relative size-1.5 rounded-full bg-[#f97316]" />
    </span>
  );
}

/**
 * Crossfades between versions of one piece of text or a chip, with a little blur so the change
 * reads as one thing turning into another. Every version stays in the same grid cell, so the
 * slot is as wide as the widest and nothing around it shifts.
 */
export function Swap({
  value,
  items,
  className,
}: {
  value: string;
  items: Record<string, React.ReactNode>;
  className?: string;
}) {
  return (
    <span className={cn("inline-grid", className)}>
      {Object.entries(items).map(([k, node]) => (
        <span
          key={k}
          aria-hidden={k !== value || undefined}
          className={cn(
            "col-start-1 row-start-1 transition-[opacity,filter] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
            k === value ? "opacity-100 blur-0" : "opacity-0 blur-[2px]",
          )}
        >
          {node}
        </span>
      ))}
    </span>
  );
}
