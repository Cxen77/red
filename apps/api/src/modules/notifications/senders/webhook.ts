import { isHosted } from "../../../config/env";
import { hmac } from "../../../lib/crypto";
import { postJson } from "../../../lib/outbound";
import { publicOnlyFetch } from "../../../lib/public-url";
import type { NotificationMessage } from "../message";

/** Generic JSON webhook. Signed with `X-Hotfix-Signature: sha256=<hex>` when a secret is set. */
export async function sendWebhook(
  config: { url: string; secret?: string },
  msg: NotificationMessage,
  extra: Record<string, unknown>,
): Promise<void> {
  const body = JSON.stringify({
    event: `incident.${msg.kind}`,
    title: msg.title,
    heading: msg.heading,
    subtitle: msg.subtitle,
    sections: msg.sections,
    footer: msg.footer,
    diff: msg.diff,
    links: { incident: msg.incidentUrl, pr: msg.prUrl, actions: msg.buttons.filter((b) => b.url) },
    ...extra,
    sentAt: new Date().toISOString(),
  });
  await postJson(config.url, body, {
    label: "Webhook",
    fetchImpl: isHosted() ? publicOnlyFetch() : undefined,
    headers: {
      "user-agent": "hotfix-webhook/1",
      ...(config.secret ? { "x-hotfix-signature": `sha256=${hmac(body, config.secret)}` } : {}),
    },
  });
}
