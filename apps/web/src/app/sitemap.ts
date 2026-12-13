import type { MetadataRoute } from "next";
import { HOSTED } from "@/lib/hosted";
import { href, PAGES } from "@/modules/docs/nav";

const SITE = "https://incidentlens.dev";

/** The hosted site's public pages. A self-hosted instance lists none (see robots.ts). */
export default function sitemap(): MetadataRoute.Sitemap {
  if (!HOSTED) return [];
  const pages = [
    "/",
    "/pricing",
    "/privacy",
    "/terms",
    "/refunds",
    ...PAGES.map((p) => href(p.slug)),
  ];
  return pages.map((path) => ({ url: `${SITE}${path === "/" ? "" : path}` }));
}
