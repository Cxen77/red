import { cn } from "@/lib/utils";
import { CopyButton } from "./copy-button";

/** Terminal-ish code block with a header bar and copy button. */
export function CodeBlock({
  code,
  title,
  language,
  className,
  copy = true,
  wrap = false,
}: {
  code: string;
  title?: string;
  language?: string;
  className?: string;
  copy?: boolean;
  wrap?: boolean;
}) {
  return (
    <div
      className={cn(
        "group/code rounded-lg bg-surface shadow-[0_0_0_1px_rgb(255_255_255/0.05)]",
        className,
      )}
    >
      {(title || copy) && (
        <div className="flex h-9 items-center justify-between border-b border-border pl-3 pr-1">
          <span className="text-xs text-faint">{title ?? language ?? ""}</span>
          {copy && (
            <CopyButton value={code} size="icon-xs" label={`Copy ${title ?? language ?? "code"}`} />
          )}
        </div>
      )}
      <pre
        className={cn(
          "scrollbar-thin overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed text-foreground/90",
          wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
        )}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
