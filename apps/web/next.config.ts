import type { NextConfig } from "next";
import pkg from "./package.json";

// Where the Next server forwards /api/* (the Express API). Baked in at build time for `output: standalone`.
// Hosts like Render hand out "host:port" without a scheme; assume http on the private network.
const rawApiUrl = process.env.API_INTERNAL_URL?.trim() || "http://localhost:4000";
const apiUrl = (/^https?:\/\//i.test(rawApiUrl) ? rawApiUrl : `http://${rawApiUrl}`).replace(
  /\/+$/,
  "",
);
const devTunnelHost = process.env.NEXT_DEV_TUNNEL_HOST;
// The hosted instance's terms, privacy and refund pages name an address people can write to.
if (process.env.NEXT_PUBLIC_HOSTED === "true" && !process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim())
  throw new Error("NEXT_PUBLIC_HOSTED=true needs NEXT_PUBLIC_CONTACT_EMAIL for the legal pages");

const nextConfig: NextConfig = {
  // Shown in "Report on GitHub" links so bug reports say which build they came from.
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
  allowedDevOrigins: devTunnelHost ? [devTunnelHost] : [],
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",
  transpilePackages: ["@hotfix/shared"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // Browsers ignore this over plain HTTP. Without includeSubDomains, so an instance on a
          // company's apex domain doesn't force HTTPS on every other host under it.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          {
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self' https://github.com",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      // Better Auth lives at the same path on the API, so OAuth callback URLs match.
      { source: "/api/auth/:path*", destination: `${apiUrl}/api/auth/:path*` },
      { source: "/api/:path*", destination: `${apiUrl}/:path*` },
    ];
  },
};

export default nextConfig;
