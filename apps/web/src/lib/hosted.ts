/**
 * Built for the shared hosted instance (NEXT_PUBLIC_HOSTED=true at build time) rather than a
 * self-hosted one. Changes copy, adds the legal pages and pricing, and allows analytics when a
 * PostHog key is also set; the API enforces what hosted mode means.
 */
export const HOSTED = process.env.NEXT_PUBLIC_HOSTED === "true";
