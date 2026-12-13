import type { Incident } from "@hotfix/db";
import { OUTBOUND_TIMEOUT_MS } from "../../../lib/outbound";
import type { NotifyKind } from "../../jobs/queue";
import type { NotificationMessage } from "../message";

export interface PagerDutyConfig {
  /** Events API v2 integration key of a PagerDuty service. */
  routingKey: string;
}

const SEVERITY = { critical: "critical", high: "error", medium: "warning", low: "info" } as const;

/** Which PagerDuty action a Hotfix event maps to; null = don't send. */
export function pagerDutyAction(kind: NotifyKind): "trigger" | "resolve" | null {
  if (kind === "verified" || kind === "resolved") return "resolve";
  if (kind === "test" || kind === "merged") return null;
  // new, regressed, recurred, diagnosed, pr_opened, failed: (re)trigger with the latest details.
  return "trigger";
}

export function renderPagerDuty(
  config: PagerDutyConfig,
  kind: NotifyKind,
  msg: NotificationMessage,
  incident: Pick<Incident, "id" | "severity" | "environment"> | null,
) {
  const action = kind === "test" ? "trigger" : pagerDutyAction(kind);
  if (!action) return null;
  return {
    routing_key: config.routingKey,
    event_action: action,
    // One PagerDuty incident per Hotfix incident: later events update or resolve it.
    dedup_key: incident ? `hotfix-${incident.id}` : `hotfix-test-${Date.now()}`,
    ...(action === "trigger"
      ? {
          payload: {
            summary: `${msg.heading}: ${msg.title}`.slice(0, 1024),
            source: msg.subtitle.slice(0, 255) || "hotfix",
            severity: incident ? SEVERITY[incident.severity] : "info",
            component: incident?.environment ?? undefined,
            custom_details: Object.fromEntries(msg.sections.map((s) => [s.label, s.text])),
          },
          links: [
            { href: msg.incidentUrl, text: "Open in Hotfix" },
            ...(msg.prUrl ? [{ href: msg.prUrl, text: "Fix pull request" }] : []),
          ],
        }
      : {}),
  };
}

export async function sendPagerDuty(body: object): Promise<void> {
  const res = await fetch("https://events.pagerduty.com/v2/enqueue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`PagerDuty returned ${res.status}: ${text.slice(0, 200)}`);
  }
}
