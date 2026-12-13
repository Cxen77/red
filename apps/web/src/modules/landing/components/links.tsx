"use client";

import { useEffect, useRef, useState } from "react";

type Side = "left" | "right" | "top" | "bottom";
export type Link = { from: string; to: string; out?: Side; in?: Side };

function anchor(r: DOMRect, root: DOMRect, side: Side) {
  const x = r.left - root.left;
  const y = r.top - root.top;
  if (side === "left") return [x, y + r.height / 2] as const;
  if (side === "right") return [x + r.width, y + r.height / 2] as const;
  if (side === "top") return [x + r.width / 2, y] as const;
  return [x + r.width / 2, y + r.height] as const;
}

/** An orthogonal path with rounded elbows, turning once halfway along the main axis. */
function path(
  [x1, y1]: readonly [number, number],
  [x2, y2]: readonly [number, number],
  v: boolean,
) {
  if (!v) {
    const mx = (x1 + x2) / 2;
    const dy = y2 - y1;
    if (Math.abs(dy) < 1) return `M${x1} ${y1}H${x2}`;
    const s = Math.sign(dy);
    const r = Math.min(12, Math.abs(dy) / 2, Math.abs(mx - x1));
    return `M${x1} ${y1}H${mx - r}Q${mx} ${y1} ${mx} ${y1 + s * r}V${y2 - s * r}Q${mx} ${y2} ${mx + r} ${y2}H${x2}`;
  }
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  if (Math.abs(dx) < 1) return `M${x1} ${y1}V${y2}`;
  const s = Math.sign(dx);
  const r = Math.min(12, Math.abs(dx) / 2, Math.abs(my - y1));
  return `M${x1} ${y1}V${my - r}Q${x1} ${my} ${x1 + s * r} ${my}H${x2 - s * r}Q${x2} ${my} ${x2} ${my + r}V${y2}`;
}

/**
 * Hairline connectors between elements marked `data-node="name"` inside the parent, measured
 * on resize so they always meet the edges they belong to. A faint light travels each line,
 * except under reduced motion. Hidden below `min` px of viewport width, where blocks stack.
 */
export function Links({ links, min = 960 }: { links: Link[]; min?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    const svg = ref.current;
    const root = svg?.parentElement;
    if (!svg || !root) return;
    setMoving(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const measure = () => {
      if (window.innerWidth < min) return setPaths([]);
      const box = root.getBoundingClientRect();
      const find = (n: string) => root.querySelector(`[data-node="${n}"]`);
      setPaths(
        links.flatMap((l) => {
          const a = find(l.from);
          const b = find(l.to);
          if (!a || !b) return [];
          const out = l.out ?? "right";
          const v = out === "top" || out === "bottom";
          return [
            path(
              anchor(a.getBoundingClientRect(), box, out),
              anchor(b.getBoundingClientRect(), box, l.in ?? (v ? "top" : "left")),
              v,
            ),
          ];
        }),
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [links, min]);

  return (
    <svg
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      {paths.map((d, i) => (
        <g key={d}>
          <path d={d} fill="none" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1" />
          {moving && (
            <circle r="1.5" fill="#f97316" opacity="0.9">
              <animateMotion dur="3.6s" begin={`${i * 0.7}s`} repeatCount="indefinite" path={d} />
            </circle>
          )}
        </g>
      ))}
    </svg>
  );
}
