import type { EventSource } from "@hotfix/shared";

export const SOURCE_COLORS: Record<EventSource, string> = {
  vercel: "#ececee",
  sentry: "#a78bfa",
  cli: "#f97316",
  docker: "#6aa8f8",
  http: "#f2b450",
};

export const SOURCE_LABELS: Record<EventSource, string> = {
  vercel: "Vercel",
  sentry: "Sentry",
  cli: "CLI",
  docker: "Docker",
  http: "HTTP",
};
