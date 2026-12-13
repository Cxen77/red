import { isDiscordWebhookUrl } from "@hotfix/shared";
import { permanent } from "../../../lib/errors";
import { OutboundError, postJson } from "../../../lib/outbound";
import type { NotificationMessage } from "../message";

/** Discord webhook embed. Webhooks can't carry interactive buttons, so actions are markdown links. */
export function renderDiscord(msg: NotificationMessage) {
  const links = msg.buttons
    .filter((b) => b.url)
    .map((b) => `[${b.label}](${b.url})`)
    .join("  ·  ");
  return {
    username: "Hotfix",
    embeds: [
      {
        title: `${msg.emoji} ${msg.heading}`.slice(0, 256),
        url: msg.incidentUrl,
        description: `**${msg.title}**\n_${msg.subtitle}_${links ? `\n\n${links}` : ""}`.slice(
          0,
          4000,
        ),
        color: msg.color,
        fields: [
          ...msg.sections.slice(0, 5).map((s) => ({ name: s.label, value: s.text.slice(0, 1000) })),
          ...(msg.diff
            ? [
                {
                  name: "Change",
                  value: `\`\`\`diff\n${msg.diff.replace(/```/g, "ʼʼʼ").slice(0, 990)}\n\`\`\``,
                },
              ]
            : []),
        ],
        footer: msg.footer ? { text: msg.footer } : undefined,
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export async function sendDiscord(webhookUrl: string, msg: NotificationMessage): Promise<void> {
  // Channels saved before URLs were checked may point elsewhere.
  if (!isDiscordWebhookUrl(webhookUrl))
    throw permanent(
      new OutboundError("Discord webhook URLs must start with https://discord.com/api/webhooks/"),
    );
  await postJson(webhookUrl, renderDiscord(msg), { label: "Discord" });
}
