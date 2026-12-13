import type { MetadataRoute } from "next";
import { HOSTED } from "@/lib/hosted";

const SITE = "https://incidentlens.dev";

/**
 * The hosted site lets search engines in, except for the app, action links and the API. A
 * self-hosted instance is someone's private tool: it asks to stay out of search entirely.
 */
export default function robots(): MetadataRoute.Robots {
  if (!HOSTED) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/a/",
        "/api/",
        "/overview",
        "/incidents",
        "/projects",
        "/settings",
        "/billing",
        "/onboarding",
      ],
    },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
