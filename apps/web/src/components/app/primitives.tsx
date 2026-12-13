import { cn } from "@/lib/utils";

/* ── Card ───────────────────────────────────────────────────────────────── */

/** Raised surface on the app canvas: hairline ring instead of a heavy border. */
export function Card({ className, children, ...props }: React.ComponentProps<"section">) {
  return (
    <section className={cn("surface-card flex min-w-0 flex-col", className)} {...props}>
      {children}
    </section>
  );
}

export function CardHeader({
  icon,
  title,
  description,
  actions,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        // The text's ink sits just above its box's center, so the icon is lifted to match it.
        "flex items-center gap-3 px-5 pt-4 pb-4",
        className,
      )}
    >
      {icon}
      {/* Title and a smaller description together exactly as tall as the 32px tile (17 + 1 + 14),
          so both lines sit inside the tile's top and bottom edges. */}
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <h3 className="t-14 truncate leading-[17px] font-medium text-foreground">{title}</h3>
        {description ? (
          <p className="truncate text-[12.5px] leading-[14px] tracking-[-0.005em] text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}

/* ── Section heading (flat sections on the page canvas) ─────────────────── */

/** Title row for a section that sits directly on the page: quiet icon, hairline below. */
export function SectionHeading({
  icon,
  title,
  meta,
  actions,
  quiet,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  /** Muted text right after the title, e.g. "PR #4". */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  /** A small label instead of a heading with a rule: for dense pages where content leads. */
  quiet?: boolean;
  className?: string;
}) {
  if (quiet)
    return (
      <header
        className={cn(
          "flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1",
          className,
        )}
      >
        <h2 className="flex min-w-0 items-center gap-2 text-[15px] font-semibold tracking-[-0.01em] text-foreground">
          <span className="truncate">{title}</span>
          {meta ? (
            <span className="t-12 shrink-0 font-normal text-muted-foreground">{meta}</span>
          ) : null}
        </h2>
        {actions ? <div className="flex flex-wrap items-center gap-1">{actions}</div> : null}
      </header>
    );
  return (
    <header
      className={cn(
        "flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border/70 pb-3",
        className,
      )}
    >
      <h2 className="t-16 flex min-w-0 items-center gap-2 font-semibold text-foreground">
        {icon ? (
          <span aria-hidden className="flex text-faint [&_svg]:size-4">
            {icon}
          </span>
        ) : null}
        <span className="truncate">{title}</span>
        {meta ? (
          <span className="t-13 shrink-0 font-normal text-muted-foreground">{meta}</span>
        ) : null}
      </h2>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}

/* ── Notice (inline banner) ─────────────────────────────────────────────── */

const NOTICE = {
  neutral: [
    "bg-white/[0.03] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]",
    "text-muted-foreground",
  ],
  warning: ["bg-white/[0.03] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]", "text-warning"],
  danger: [
    "bg-destructive/[0.06] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--destructive)_16%,transparent)]",
    "text-destructive",
  ],
} as const;

/** One banner style for every "heads up" in the app: icon, one line of what and why, one action. */
export function Notice({
  tone = "neutral",
  icon,
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof NOTICE;
  icon: React.ReactNode;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "neutral" ? undefined : "status"}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-4 py-3",
        NOTICE[tone][0],
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        {/* A box one text line tall, so the icon centers on the first line when the text wraps. */}
        <span
          aria-hidden
          className={cn("flex h-[18px] shrink-0 items-center [&_svg]:size-4", NOTICE[tone][1])}
        >
          {icon}
        </span>
        <p className="t-13 min-w-0 flex-1 leading-[18px] text-pretty text-muted-foreground">
          {title ? <span className="font-medium text-foreground">{title}</span> : null}
          {title && children ? " " : null}
          {children}
        </p>
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

/* ── Icon tile ──────────────────────────────────────────────────────────── */

export type Tone = "neutral" | "mint" | "red" | "amber" | "blue" | "violet";

/* One neutral tile everywhere; the tone only tints the glyph. A row of differently
   colored tiles reads as decoration and competes with the status colors that matter. */
const TILE: Record<Tone, string> = {
  neutral: "text-[#b9b9c0]",
  mint: "bg-mint/10 text-mint shadow-[inset_0_0_0_1px_rgb(249_115_22/0.14)]",
  red: "bg-destructive/10 text-destructive shadow-[inset_0_0_0_1px_rgb(255_107_110/0.14)]",
  amber: "bg-warning/10 text-warning shadow-[inset_0_0_0_1px_rgb(242_180_80/0.14)]",
  blue: "bg-info/10 text-info shadow-[inset_0_0_0_1px_rgb(106_168_248/0.14)]",
  violet: "bg-[#a78bfa]/10 text-[#b9a3ff] shadow-[inset_0_0_0_1px_rgb(167_139_250/0.14)]",
};

/** Small tinted square that carries a section's icon. */
export function IconTile({
  tone = "neutral",
  size = "md",
  children,
  className,
}: {
  tone?: Tone;
  size?: "sm" | "md";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center bg-white/[0.05] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.05)]",
        size === "md"
          ? "size-8 rounded-[9px] [&_svg]:size-[18px]"
          : "size-[18px] rounded-[5px] [&_svg]:size-3",
        TILE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ── Tag ────────────────────────────────────────────────────────────────── */

const TAG: Record<Tone, string> = {
  neutral: "bg-white/[0.06] text-muted-foreground",
  mint: "bg-mint/10 text-mint",
  red: "bg-destructive/10 text-destructive",
  amber: "bg-warning/10 text-warning",
  blue: "bg-info/10 text-info",
  violet: "bg-[#a78bfa]/10 text-[#b9a3ff]",
};

/** Soft tinted label. Color is never the only signal: always pair it with text. */
export function Tag({
  tone = "neutral",
  icon,
  children,
  className,
}: {
  tone?: Tone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium whitespace-nowrap [&_svg]:size-3",
        TAG[tone],
        className,
      )}
    >
      {icon}
      <span className="cap-trim">{children}</span>
    </span>
  );
}

/* ── Stat tile ──────────────────────────────────────────────────────────── */

export function StatTile({
  icon,
  label,
  value,
  hint,
  className,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 p-4", className)}>
      <span className="flex items-center gap-2">
        {icon}
        <span className="t-13 truncate text-muted-foreground">{label}</span>
      </span>
      <span className="t-28 font-medium text-foreground">{value}</span>
      {hint ? <span className="t-12 truncate text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/* ── Empty state ────────────────────────────────────────────────────────── */

export function EmptyState({
  icon,
  title,
  hint,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <span className="mb-1 flex size-9 items-center justify-center rounded-[10px] bg-white/[0.05] text-faint [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <p className="t-14 font-medium text-foreground">{title}</p>
      {hint ? <p className="t-12 max-w-[300px] text-pretty text-muted-foreground">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/* ── Section label (sidebar groups, small headings) ─────────────────────── */

export function Eyebrow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("t-12 px-2 font-medium text-faint", className)}>{children}</div>;
}

/* ── Stat well ──────────────────────────────────────────────────────────── */

/* A stat label's icon: the plain glyph in its color. A filled square behind a 12px glyph turns it into a blob on dark. */
const CHIP: Record<Tone, string> = {
  neutral: "text-muted-foreground",
  mint: "text-mint",
  red: "text-destructive",
  amber: "text-warning",
  blue: "text-info",
  violet: "text-[#b9a3ff]",
};

export function Chip({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-[15px] shrink-0 -translate-y-px items-center justify-center [&_svg]:size-[15px]",
        CHIP[tone],
      )}
    >
      {children}
    </span>
  );
}

/**
 * A number in a well: the label sits on the card, the value sits one depth lower, low in a
 * roomy panel. Two depths and empty space above the number do the work, not more chrome.
 */
export function StatWell({
  icon,
  tone = "neutral",
  label,
  value,
  delta,
  className,
}: {
  icon?: React.ReactNode;
  tone?: Tone;
  label: React.ReactNode;
  value: React.ReactNode;
  delta?: React.ReactNode;
  className?: string;
}) {
  return (
    // One frame everywhere it appears: label on the frame, the number in a well 4px inside it,
    // radii concentric (14 = 10 + 4).
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-[14px] bg-card p-1 pt-0 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.055)]",
        className,
      )}
    >
      <div className="t-13 flex h-10 min-w-0 items-center gap-2 px-3.5 text-muted-foreground">
        {icon ? <Chip tone={tone}>{icon}</Chip> : null}
        <span className="truncate">{label}</span>
      </div>
      <div className="surface-well flex min-w-0 items-end justify-between gap-2 px-3.5 pt-5 pb-3.5">
        <span className="truncate text-[36px] leading-[36px] font-medium tracking-[-0.035em] text-foreground tabular-nums">
          {value}
        </span>
        {delta ? <span className="mb-[2px] flex shrink-0">{delta}</span> : null}
      </div>
    </div>
  );
}
