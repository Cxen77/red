"use client";

import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** The code block's copy button: the icon turns into a check for a moment, then back. */
export function CopyCode({ value, className }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: leave the icon as it was, the code is still selectable.
    }
  }
  const icon =
    "absolute inset-0 m-auto size-3.5 transition-[opacity,scale,filter] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]";
  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Copy code"
      className={cn(
        "relative flex size-6 shrink-0 items-center justify-center rounded-md text-faint transition-[background-color,color,scale] duration-150 hover:bg-white/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:outline-white active:scale-[0.97]",
        className,
      )}
    >
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
      <CopyIcon
        aria-hidden
        className={cn(icon, copied ? "scale-75 opacity-0 blur-[2px]" : "scale-100 opacity-100")}
      />
      <CheckIcon
        aria-hidden
        className={cn(
          icon,
          "text-[#f97316]",
          copied ? "scale-100 opacity-100" : "scale-75 opacity-0 blur-[2px]",
        )}
      />
    </button>
  );
}
