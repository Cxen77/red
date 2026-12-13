import { HighlightedLine, languageFor } from "@/lib/highlight";
import { cn } from "@/lib/utils";

/**
 * A small read-only code window: one surface, a quiet header, highlighted lines.
 * Lines that start with "+" / "-" render as a diff when `diff` is set.
 */
export function CodeSnippet({
  code,
  path,
  startLine,
  diff = false,
  header,
  className,
}: {
  code: string;
  /** Used to pick the highlighter language. */
  path?: string;
  /** First line number; omit to hide the gutter. */
  startLine?: number;
  diff?: boolean;
  header?: React.ReactNode;
  className?: string;
}) {
  const lang = languageFor(path ?? "");
  const lines = code.replace(/\n+$/, "").split("\n");
  // Strip the common indent so a snippet from deep inside a function doesn't float right.
  const body = diff ? lines.map((l) => l.slice(1)) : lines;
  const indent = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)?.[0].length ?? 0),
  );
  const gutter = startLine != null ? String(startLine + lines.length - 1).length : 0;

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg bg-card shadow-[0_0_0_1px_rgb(255_255_255/0.06)]",
        className,
      )}
    >
      {header && (
        <div className="flex h-8 items-center gap-2 border-b border-white/[0.05] px-3 font-mono text-[11.5px] text-faint">
          {header}
        </div>
      )}
      <pre className="scrollbar-thin overflow-x-auto py-2 font-mono text-[12px] leading-[1.7]">
        {lines.map((line, i) => {
          const mark = diff ? line[0] : "";
          const kind = mark === "+" ? "add" : mark === "-" ? "del" : "ctx";
          const text = (diff ? line.slice(1) : line).slice(Number.isFinite(indent) ? indent : 0);
          return (
            <div
              key={i}
              className={cn(
                "flex min-w-max pr-4",
                kind === "add" && "bg-mint/[0.07]",
                kind === "del" && "bg-destructive/[0.07]",
              )}
            >
              {startLine != null && (
                <span
                  className="shrink-0 pr-4 pl-3 text-right text-faint/70 tabular-nums select-none"
                  style={{ width: `calc(${gutter}ch + 1.75rem)` }}
                >
                  {startLine + i}
                </span>
              )}
              {diff && (
                <span
                  className={cn(
                    "w-6 shrink-0 text-center select-none",
                    kind === "add" ? "text-mint" : kind === "del" ? "text-destructive" : "",
                  )}
                >
                  {kind === "ctx" ? "" : mark}
                </span>
              )}
              <span className={cn(startLine == null && !diff && "pl-3")}>
                {text ? <HighlightedLine text={text} lang={lang} /> : " "}
              </span>
            </div>
          );
        })}
      </pre>
    </div>
  );
}
