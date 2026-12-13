import { CheckIcon, InfoIcon, LinkSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { HighlightedLine } from "@/lib/highlight";
import { cn } from "@/lib/utils";
import { CopyCode } from "./copy-code";

/** A section heading that links to itself, picked up by "On this page". */
export function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} data-toc="2" className="flex items-center gap-2">
      <a href={`#${id}`} className="docs-bare peer">
        {children}
      </a>
      <LinkSimpleIcon
        aria-hidden
        className="size-4 shrink-0 text-[#a1a1a1] opacity-0 transition-opacity duration-150 peer-hover:opacity-100"
      />
    </h2>
  );
}

export function H3({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h3 id={id} data-toc="3" className="flex items-center gap-2">
      <a href={`#${id}`} className="docs-bare peer">
        {children}
      </a>
      <LinkSimpleIcon
        aria-hidden
        className="size-4 shrink-0 text-[#a1a1a1] opacity-0 transition-opacity duration-150 peer-hover:opacity-100"
      />
    </h3>
  );
}

/** A link inside docs text: in-app paths stay in the app, the rest open in a new tab. */
export function A({ href, children }: { href: string; children: React.ReactNode }) {
  if (href.startsWith("/") || href.startsWith("#")) return <Link href={href}>{children}</Link>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** A "Good to know" note, set apart from the text around it. */
export function Note({
  children,
  title = "Good to know",
}: {
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <div className="my-5 flex items-start gap-3 rounded-lg bg-card px-4 py-3 text-[14px] leading-[1.55] shadow-[0_0_0_1px_rgb(255_255_255/0.06)] [&_p]:m-0 [&_p+p]:mt-2">
      <InfoIcon aria-hidden className="mt-[3px] size-4 shrink-0 text-faint" />
      <div>
        <strong>{title}:</strong> {children}
      </div>
    </div>
  );
}

type Lang = "bash" | "text" | "env" | "json" | "js";

/**
 * JSON and JavaScript go through the product's highlighter. Commands, .env files and text stay
 * plain, as the product shows commands, with only shell comments dimmed.
 */
const HIGHLIGHT: Record<Lang, string | null> = {
  bash: null,
  env: null,
  json: "ts",
  js: "ts",
  text: null,
};

function Plain({ line, comments }: { line: string; comments: boolean }) {
  const at = comments ? line.search(/(^|\s)#/) : -1;
  if (at < 0) return <span className="text-foreground/90">{line}</span>;
  return (
    <>
      <span className="text-foreground/90">{line.slice(0, at)}</span>
      <span className="text-faint">{line.slice(at)}</span>
    </>
  );
}

/**
 * A code window drawn like the incident page draws one: a card surface with a faint ring, a
 * quiet mono header with the file or "terminal" and a copy button, then highlighted lines.
 */
export function Code({
  children,
  lang = "bash",
  title,
}: {
  children: string;
  lang?: Lang;
  title?: string;
}) {
  const code = children.replace(/^\n/, "").replace(/\n\s*$/, "");
  const highlight = HIGHLIGHT[lang];
  const fallback = { bash: "terminal", text: "text", env: ".env", json: "json", js: "javascript" }[
    lang
  ];
  return (
    <div className="not-prose my-5 overflow-hidden rounded-lg bg-card shadow-[0_0_0_1px_rgb(255_255_255/0.06)]">
      <div className="flex h-8 items-center gap-2 border-b border-white/[0.05] pr-1 pl-3 font-mono text-[11.5px] text-faint">
        <span className="truncate">{title ?? fallback}</span>
        <CopyCode value={code} className="ml-auto" />
      </div>
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable code block must be reachable by keyboard
        tabIndex={0}
        className="docs-scroll overflow-x-auto py-2.5 font-mono text-[12.5px] leading-[1.7] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/60"
      >
        {code.split("\n").map((line, k) => (
          <div key={k} className="min-w-max px-3.5">
            {!line ? (
              " "
            ) : highlight ? (
              <HighlightedLine text={line} lang={highlight} />
            ) : (
              <Plain line={line} comments={lang === "bash" || lang === "env"} />
            )}
          </div>
        ))}
      </pre>
    </div>
  );
}

/** A wide table scrolls on its own instead of widening the page. */
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("docs-scroll relative overflow-x-auto", className)}>
      <table>{children}</table>
    </div>
  );
}

/**
 * The stages an incident moves through, drawn as the incident page draws its progress: small
 * check circles joined by hairlines, done stages quiet, a confirmed recovery in mint.
 */
export function Pipeline({ stages, caption }: { stages: string[]; caption?: string }) {
  return (
    <figure className="my-6 overflow-hidden rounded-lg bg-card shadow-[0_0_0_1px_rgb(255_255_255/0.06)]">
      <ol className="m-0! flex list-none! flex-wrap items-center gap-x-1 gap-y-2.5 px-4! py-3.5!">
        {stages.map((label, i) => {
          const last = i === stages.length - 1;
          return (
            <li
              key={label}
              className="m-0! flex flex-auto items-center gap-1.5 p-0! last:flex-none"
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded-full",
                  last ? "bg-mint/15 text-mint" : "text-muted-foreground",
                )}
              >
                <CheckIcon className="size-3" weight="bold" />
              </span>
              <span
                className={cn(
                  "text-[12px] leading-4 whitespace-nowrap",
                  last ? "font-medium text-mint" : "text-muted-foreground",
                )}
              >
                {label}
              </span>
              {!last && <span aria-hidden className="mx-1.5 h-px min-w-3 flex-1 bg-white/[0.08]" />}
            </li>
          );
        })}
      </ol>
      {caption && (
        <figcaption className="border-t border-white/[0.05] px-4 py-3 text-[13px] leading-5 text-muted-foreground">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

/** Links to the next pages to read, as a grid of cards. */
export function Cards({ items }: { items: { href: string; title: string; body: string }[] }) {
  return (
    <div className="my-6 grid gap-3 sm:grid-cols-2">
      {items.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          className="docs-bare group flex flex-col gap-1 rounded-lg bg-card px-4 py-3.5 no-underline shadow-[0_0_0_1px_rgb(255_255_255/0.06)] transition-[background-color,box-shadow] duration-150 hover:bg-[#1b1b1e] hover:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]"
        >
          <span className="text-[14.5px] font-medium text-foreground">{c.title}</span>
          <span className="text-[13.5px] leading-[1.5] text-muted-foreground">{c.body}</span>
        </Link>
      ))}
    </div>
  );
}
