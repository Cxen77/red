import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * The IncidentLens mark: a pixel lens/crosshair aperture drawn in three orange
 * shades with stepped corners. `d` = dark rim, `m` = orange ring, `p` = bright core.
 */
export const MARK = [
  "..mmmmmm..",
  ".dmm..mmd.",
  "dmm....mmd",
  "dm..pp..md",
  "dm.pppp.md",
  "dm.pppp.md",
  "dm..pp..md",
  "dmm....mmd",
  ".dmm..mmd.",
  "..mmmmmm..",
] as const;

export const MARK_COLORS: Record<string, string> = {
  d: "#c2410c",
  m: "#f97316",
  p: "#fed7aa",
};

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 10 10"
      className={cn("size-6", className)}
      aria-hidden
      shapeRendering="crispEdges"
    >
      {MARK.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            <rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={MARK_COLORS[c]} />
          ),
        ),
      )}
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("flex items-center gap-2 text-[17px] font-medium tracking-tight", className)}
    >
      <LogoMark />
      <span>IncidentLens</span>
    </Link>
  );
}
