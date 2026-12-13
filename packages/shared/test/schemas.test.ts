import { describe, expect, test } from "bun:test";
import { createChannelSchema } from "../src/schemas";
import { isDiscordWebhookUrl, isSlackHookUrl } from "../src/webhook-hosts";

describe("Slack app channel", () => {
  const slack = (allowedUserIds?: string[]) =>
    createChannelSchema.safeParse({
      type: "slack",
      name: "Slack",
      config: {
        botToken: "xoxb-123",
        signingSecret: "0123456789abcdef",
        channelId: "C0123ABCD",
        allowedUserIds,
      },
    });

  test("needs at least one person who can tap Merge", () => {
    expect(slack([]).error?.issues[0]?.message).toContain("at least one person");
    expect(slack(undefined).error?.issues[0]?.message).toContain("at least one person");
    expect(slack(["U0123ABCD"]).success).toBe(true);
  });

  test("a plain incoming webhook needs no approvers", () => {
    const r = createChannelSchema.safeParse({
      type: "slack",
      name: "Slack",
      config: { webhookUrl: "https://hooks.slack.com/services/T/B/x" },
    });
    expect(r.success).toBe(true);
  });
});

describe("webhook hosts", () => {
  test("Slack webhooks must be on hooks.slack.com over https", () => {
    expect(isSlackHookUrl("https://hooks.slack.com/services/T/B/x")).toBe(true);
    expect(isSlackHookUrl("http://hooks.slack.com/services/T/B/x")).toBe(false);
    expect(isSlackHookUrl("https://hooks.slack.com.evil.test/x")).toBe(false);
    expect(isSlackHookUrl("https://hooks.slack.com:8443/x")).toBe(false);
    expect(isSlackHookUrl("https://169.254.169.254/latest")).toBe(false);
    expect(isSlackHookUrl("not a url")).toBe(false);
  });

  test("Discord webhooks must be on a Discord host under /api/webhooks/", () => {
    expect(isDiscordWebhookUrl("https://discord.com/api/webhooks/1/abc")).toBe(true);
    expect(isDiscordWebhookUrl("https://discordapp.com/api/webhooks/1/abc")).toBe(true);
    expect(isDiscordWebhookUrl("https://discord.com/other")).toBe(false);
    expect(isDiscordWebhookUrl("https://localhost/api/webhooks/1/abc")).toBe(false);
  });

  test("channel schemas reject other hosts", () => {
    const r = (type: "slack" | "discord", webhookUrl: string) =>
      createChannelSchema.safeParse({ type, name: "x", config: { webhookUrl } }).success;
    expect(r("slack", "http://10.0.0.5/hook")).toBe(false);
    expect(r("discord", "https://hooks.slack.com/services/T/B/x")).toBe(false);
    expect(r("discord", "https://discord.com/api/webhooks/1/abc")).toBe(true);
  });
});
