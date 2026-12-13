import Link from "next/link";
import { cn } from "@/lib/utils";

export function Container({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-16", className)}>
      {children}
    </div>
  );
}

/** The mono label above a heading, or beside a panel. */
export function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("mono text-[12px] leading-4 text-[var(--l-dim)]", className)}>{children}</p>
  );
}

export function SectionHead({
  title,
  body,
  className,
  center,
}: {
  title: React.ReactNode;
  body?: React.ReactNode;
  className?: string;
  center?: boolean;
}) {
  return (
    <div className={cn("flex flex-col", center && "mx-auto items-center text-center", className)}>
      <h2 className="max-w-[22ch] text-[32px] leading-[1.1] font-[450] tracking-[-0.025em] text-balance md:text-[40px]">
        {title}
      </h2>
      {body && (
        <p className="mt-3 max-w-[524px] text-[15px] leading-6 text-pretty text-[var(--l-dim)]">
          {body}
        </p>
      )}
    </div>
  );
}

const BTN =
  "l-press inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md px-3.5 text-[13.5px] font-medium whitespace-nowrap transition-[background-color,color,border-color,scale] duration-150";
export const BUTTON = {
  primary: `${BTN} bg-[#ededed] text-[#0a0a0a] hover:bg-white`,
  secondary: `${BTN} border border-[var(--l-line-strong)] text-[var(--l-text)] hover:bg-white/[0.04]`,
};

export function ButtonLink({
  href,
  variant = "primary",
  children,
  className,
  cta,
}: {
  href: string;
  variant?: keyof typeof BUTTON;
  children: React.ReactNode;
  className?: string;
  /** "target:location" for the hosted cta_clicked event, e.g. "login:hero". */
  cta?: string;
}) {
  const external = href.startsWith("http");
  return (
    <Link
      href={href}
      data-cta={cta}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      className={cn(BUTTON[variant], className)}
    >
      {children}
    </Link>
  );
}

export type State = "mint" | "red" | "amber" | "blue" | "grey";
export const DOT: Record<State, string> = {
  mint: "bg-[#f97316]",
  red: "bg-[#ff6b6e]",
  amber: "bg-[#f2b450]",
  blue: "bg-[#6aa8f8]",
  grey: "bg-[#6b6b6b]",
};

export function Dot({ state, className }: { state: State; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-1.5 shrink-0 rounded-full", DOT[state], className)}
    />
  );
}

/** A neutral pill with a state dot, as in the product. */
export function Pill({ state, children }: { state: State; children: React.ReactNode }) {
  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11.5px] font-medium whitespace-nowrap text-[#ededed]/85 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04)]">
      <Dot state={state} />
      {children}
    </span>
  );
}

/** A product window: hairline edge, a top highlight, a quiet title bar. No plate, no glow. */
export function Window({
  title,
  meta,
  children,
  className,
}: {
  title?: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e0e0e] shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]",
        className,
      )}
    >
      <div className="flex h-10 items-center gap-3 border-b border-white/[0.06] px-4">
        <span aria-hidden className="flex shrink-0 gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-2 rounded-full border border-white/[0.16]" />
          ))}
        </span>
        {title && (
          <span className="mono min-w-0 truncate text-[12px] text-[var(--l-dim)]">{title}</span>
        )}
        {meta && (
          <span className="mono ml-auto shrink-0 text-[11.5px] text-[var(--l-faint)]">{meta}</span>
        )}
      </div>
      {children}
    </div>
  );
}

/** A card in a diagram: the same edge and highlight as a window, without the title bar. */
export const PANEL =
  "rounded-xl border border-white/[0.08] bg-[#0e0e0e] shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]";

/** A value set inside a sentence, the way an event log quotes what it saw. */
export function Chip({
  children,
  mono,
  className,
}: {
  children: React.ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-white/[0.03] px-2 text-[13px] whitespace-nowrap text-[#e4e4e4]",
        mono && "mono text-[12px]",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A status chip: tinted fill, no border, as the product marks a stage. */
export const STATUS: Record<"red" | "amber" | "blue" | "mint" | "grey", string> = {
  grey: "bg-white/[0.06] text-[#bdbdbd]",
  red: "bg-[#ff6b6e]/[0.12] text-[#ff8f91]",
  amber: "bg-[#f2b450]/[0.12] text-[#f5c477]",
  blue: "bg-[#6aa8f8]/[0.12] text-[#94c0fa]",
  mint: "bg-[#f97316]/[0.12] text-[#fb923c]",
};
export function Status({
  tone,
  children,
}: {
  tone: keyof typeof STATUS;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium whitespace-nowrap transition-colors duration-300",
        STATUS[tone],
      )}
    >
      {children}
    </span>
  );
}

/**
 * A feature card: an illustration on top, cut off by the card's lower edge the way a product
 * screenshot is cropped, then a title and a line of copy.
 */
export function BentoCard({
  title,
  body,
  art,
  label,
  className,
  onHover,
  onLeave,
}: {
  title: string;
  body: string;
  art: React.ReactNode;
  label?: string;
  className?: string;
  /** Called when a mouse comes over the card, to play its illustration. */
  onHover?: () => void;
  /** Called when the mouse leaves, to put the illustration back at rest. */
  onLeave?: () => void;
}) {
  return (
    <div
      onPointerEnter={onHover && ((e) => e.pointerType === "mouse" && onHover())}
      onPointerLeave={onLeave && ((e) => e.pointerType === "mouse" && onLeave())}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c0c0c] shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]"
    >
      <div
        role="img"
        aria-label={label}
        className={cn(
          "pointer-events-none relative overflow-hidden select-none [mask-image:linear-gradient(to_bottom,#000_calc(100%-40px),transparent)]",
          className,
        )}
      >
        <div className="absolute inset-x-5 top-5 -bottom-px sm:inset-x-8 sm:top-8">{art}</div>
      </div>
      <div className="px-5 pt-5 pb-7 sm:px-8 sm:pb-8">
        <p className="text-[17px] leading-6 font-[450] tracking-[-0.01em]">{title}</p>
        <p className="mt-2 max-w-[440px] text-[14.5px] leading-[23px] text-pretty text-[var(--l-dim)]">
          {body}
        </p>
      </div>
    </div>
  );
}
