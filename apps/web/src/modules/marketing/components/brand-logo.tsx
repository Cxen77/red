import { cn } from "@/lib/utils";
import { BRAND_LOGOS, type BrandName } from "../brand-logos.gen";

export type { BrandName };

/** Official, full-colour brand mark (from @iconify-json/logos). */
export function BrandLogo({
  name,
  className,
  title,
}: {
  name: BrandName;
  className?: string;
  title?: string;
}) {
  const l = BRAND_LOGOS[name];
  return (
    <svg
      viewBox={`0 0 ${l.w} ${l.h}`}
      className={cn("size-8", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      // trusted, build-time generated markup from the logos package
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static generated SVG
      dangerouslySetInnerHTML={{ __html: l.body }}
    />
  );
}

/** Same mark as an SVG fragment, for placing inside another SVG (e.g. a voxel face). */
export function brandFragment(name: BrandName, x: number, y: number, size: number) {
  const l = BRAND_LOGOS[name];
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox={`0 0 ${l.w} ${l.h}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static generated SVG
      dangerouslySetInnerHTML={{ __html: l.body }}
    />
  );
}
