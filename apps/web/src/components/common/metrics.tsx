"use client";

import { ArrowDownRightIcon, ArrowUpRightIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/* ── Delta pill ─────────────────────────────────────────────────────────── */

/** ▲ 12% / ▼ 4% compared with the previous period, colored by whether the change is good. */
export function DeltaPill({
  value,
  previous,
  lowerIsBetter = false,
  className,
}: {
  value: number | null;
  previous: number | null;
  lowerIsBetter?: boolean;
  className?: string;
}) {
  // Always a percentage. With no earlier number to compare to (none, or zero) there is no
  // honest percentage, so there is no pill: the number stands on its own.
  if (value == null || previous == null || previous === 0) return null;
  const change = (value - previous) / previous;
  const up = change > 0;
  const flat = Math.abs(change) < 0.005;
  const good = flat ? null : up !== lowerIsBetter;
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-0.5 rounded-md px-1.5 text-[12px] font-medium tabular-nums",
        good === null &&
          "bg-white/[0.06] text-muted-foreground shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]",
        good === true && "bg-mint/10 text-mint shadow-[inset_0_0_0_1px_rgb(249_115_22/0.12)]",
        good === false &&
          "bg-destructive/10 text-destructive shadow-[inset_0_0_0_1px_rgb(255_107_110/0.12)]",
        className,
      )}
    >
      {!flat &&
        (up ? (
          <ArrowUpRightIcon className="size-3" weight="bold" />
        ) : (
          <ArrowDownRightIcon className="size-3" weight="bold" />
        ))}
      <span className="cap-trim">
        {flat ? "0%" : `${Math.min(999, Math.round(Math.abs(change) * 100))}%`}
      </span>
    </span>
  );
}

/* ── Striped progress bar ───────────────────────────────────────────────── */

export function StripedBar({
  value,
  color,
  className,
}: {
  value: number;
  color: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    // The fill spans the track and is revealed with clip-path, so a new value animates without
    // relaying out the bar on every frame.
    <div className={cn("relative h-2.5 overflow-hidden rounded-full bg-white/[0.05]", className)}>
      <div
        className="absolute inset-0 rounded-full transition-[clip-path] duration-500 ease-(--ease-out)"
        style={{
          clipPath: `inset(0 ${100 - pct}% 0 0 round 9999px)`,
          backgroundColor: color,
          backgroundImage:
            "repeating-linear-gradient(115deg, rgb(0 0 0 / 0.28) 0 2px, transparent 2px 6px)",
        }}
      />
    </div>
  );
}

/* ── Ring ───────────────────────────────────────────────────────────────── */

export function Ring({
  value,
  size = 22,
  color = "var(--mint)",
}: {
  value: number | null;
  size?: number;
  color?: string;
}) {
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="-rotate-90"
      aria-hidden
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth="3"
        style={{ stroke: "var(--muted)" }}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth="3"
        strokeDasharray={`${v * c} ${c}`}
        style={{ stroke: color, transition: "stroke-dasharray 0.5s var(--ease-out)" }}
      />
    </svg>
  );
}

/* ── Stacked-squares chart ──────────────────────────────────────────────── */

export interface PixelSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

const CELL = 8;
const GAP = 3;
const BUCKET_GAP = 10;

/**
 * Dot-matrix chart: each time bucket is a block of small squares filled from the
 * bottom (series[0] first). Blocks widen to fill the space, so 7 days look as dense as 24 hours.
 */
export function PixelChart({
  series,
  labels,
  rows = 14,
  className,
}: {
  series: PixelSeries[];
  labels: string[];
  rows?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // Measure before the first paint, so the chart never shows up empty and then pops in.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const buckets = labels.length;
  const perBucket = width ? (width - BUCKET_GAP * (buckets - 1)) / buckets : 0;
  const fitCols = Math.max(1, Math.floor((perBucket + GAP) / (CELL + GAP)));
  const totals = labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const max = Math.max(1, ...totals);
  // Only as wide as needed for the busiest bucket to reach the top row.
  const subCols = Math.min(fitCols, Math.max(2, Math.ceil(max / rows)));
  const capacity = subCols * rows;
  const unit = Math.max(1, Math.ceil(max / capacity));
  const blockWidth = subCols * CELL + (subCols - 1) * GAP;
  const labelEvery = buckets > 16 ? Math.ceil(buckets / 8) : buckets > 10 ? 2 : 1;

  return (
    <div
      ref={ref}
      className={cn("w-full", className)}
      // Reserve the chart's final height (grid + date row) so nothing below it jumps.
      style={{ minHeight: rows * CELL + (rows - 1) * GAP + 12 + 15 }}
    >
      {width > 0 && (
        <>
          <div className="flex items-end justify-between" style={{ gap: BUCKET_GAP }}>
            {labels.map((label, b) => {
              const colors: string[] = [];
              for (const s of series) {
                const n = Math.ceil((s.values[b] ?? 0) / unit);
                for (let k = 0; k < n && colors.length < capacity; k++) colors.push(s.color);
              }
              const title = `${label}: ${series.map((s) => `${s.values[b] ?? 0} ${s.label.toLowerCase()}`).join(", ")}`;
              return (
                <div
                  key={`${label}-${b}`}
                  title={title}
                  className="group grid"
                  style={{
                    width: blockWidth,
                    gridTemplateColumns: `repeat(${subCols}, ${CELL}px)`,
                    gap: GAP,
                    // Fill from the bottom-left upwards.
                    transform: "scaleY(-1)",
                  }}
                >
                  {Array.from({ length: capacity }, (_, k) => (
                    <span
                      key={k}
                      className={cn(
                        "block transition-colors",
                        !colors[k] && "bg-muted/45 group-hover:bg-muted",
                      )}
                      style={{
                        width: CELL,
                        height: CELL,
                        ...(colors[k] ? { backgroundColor: colors[k] } : {}),
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex justify-between" style={{ gap: BUCKET_GAP }}>
            {labels.map((label, i) => (
              <span
                key={`${label}-${i}`}
                className="flex justify-center overflow-visible font-mono text-[10.5px] whitespace-nowrap text-faint"
                style={{ width: blockWidth }}
              >
                {/* Labels may be wider than a narrow bucket; only every Nth is shown. */}
                {i % labelEvery === 0 ? label : ""}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
