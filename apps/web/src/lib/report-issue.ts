import { HOSTED } from "@/lib/hosted";
import { GITHUB_URL } from "@/modules/marketing/constants";

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "unknown";

/**
 * Keeps only route words, so IDs, tokens and names never reach a public issue:
 * "/incidents/cm1x2y3?tab=fix" becomes "/incidents/[id]".
 */
export function safeRoute(pathname: string): string {
  const parts = pathname
    .split("/")
    .filter(Boolean)
    .map((p) => (/^[a-z][a-z-]{0,29}$/.test(p) ? p : "[id]"));
  return `/${parts.join("/")}`;
}

/**
 * A prefilled GitHub issue for a bug in IncidentLens itself. `context` takes only safe facts such as
 * an HTTP status, an error code or an incident stage: never messages, keys, names or repos.
 */
export function reportIssueUrl(context: string[] = []): string {
  const route = typeof window === "undefined" ? "" : safeRoute(window.location.pathname);
  const params = new URLSearchParams({
    template: "bug_report.yml",
    deployment: HOSTED ? "Hosted (incidentlens.dev)" : "Self-hosted",
    version: APP_VERSION,
    context: [route && `Page: ${route}`, ...context].filter(Boolean).join("\n"),
  });
  return `${GITHUB_URL}/issues/new?${params}`;
}

export function openIssue(context: string[] = []) {
  window.open(reportIssueUrl(context), "_blank", "noopener,noreferrer");
}

/** Next.js tags server errors with a numeric digest the operator can find in the logs. */
export function digestOf(error: unknown): string[] {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && /^[\w-]{1,64}$/.test(digest)
    ? [`Error digest: ${digest}`]
    : [];
}
