/**
 * Hosts that Slack and Discord webhook URLs may point at. Hotfix posts incident details to these
 * URLs from the server, so anything else could aim those requests at internal services.
 */
function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Slack incoming webhooks and interaction response_urls. */
export function isSlackHookUrl(url: string): boolean {
  const u = parse(url);
  return !!u && u.protocol === "https:" && u.hostname === "hooks.slack.com" && !u.port;
}

const DISCORD_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
]);

export function isDiscordWebhookUrl(url: string): boolean {
  const u = parse(url);
  return (
    !!u &&
    u.protocol === "https:" &&
    DISCORD_HOSTS.has(u.hostname) &&
    !u.port &&
    u.pathname.startsWith("/api/webhooks/")
  );
}
