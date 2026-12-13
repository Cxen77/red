"use client";

import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { IconSwap } from "@/components/common/icon-swap";
import { cn } from "@/lib/utils";

/** A copyable shell command with a small label above it. */
export function CommandChip({
  command,
  label,
  quiet,
  className,
}: {
  command: string;
  label?: string;
  /** A plain line of mono text with a copy button, for under the hero's buttons. */
  quiet?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(command).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  if (quiet)
    return (
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy command: ${command}`}
        className={cn(
          "group mono flex items-center gap-2.5 text-[13px] text-[var(--l-dim)] transition-colors duration-150 hover:text-[var(--l-text)]",
          className,
        )}
      >
        <span className="text-[var(--l-faint)]">$</span>
        {command}
        <IconSwap
          on={copied}
          from={<CopyIcon className="size-3.5" />}
          to={<CheckIcon className="size-3.5 text-[#f97316]" weight="bold" />}
        />
        <span aria-live="polite" className="text-[11px] text-[#f97316]">
          {copied ? "Copied" : ""}
        </span>
      </button>
    );
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {label && <span className="mono text-[12px] text-[var(--l-dim)]">{label}</span>}
      <button
        type="button"
        onClick={copy}
        className="l-press group flex h-9 max-w-full items-center gap-3 rounded-md border border-[var(--l-line)] bg-[var(--l-surface)] pr-3 pl-4 text-left transition-[border-color,background-color,scale] duration-150 hover:border-[var(--l-line-strong)]"
        aria-label={`Copy command: ${command}`}
      >
        <span className="mono text-[13px] text-[var(--l-faint)]">$</span>
        <span className="mono min-w-0 truncate text-[13px] text-[var(--l-text)]">{command}</span>
        <span className="ml-auto flex items-center gap-1.5 pl-2 text-[var(--l-dim)] group-hover:text-[var(--l-text)]">
          <span aria-live="polite" className="mono text-[11px]">
            {copied ? "Copied" : ""}
          </span>
          <IconSwap
            on={copied}
            from={<CopyIcon className="size-4" />}
            to={<CheckIcon className="size-4 text-[#f97316]" weight="bold" />}
          />
        </span>
      </button>
    </div>
  );
}
