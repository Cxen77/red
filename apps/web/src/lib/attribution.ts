"use client";

import { ANALYTICS_ENABLED, analyticsOptedOut } from "@/lib/analytics";
import { api } from "@/lib/api-client";

/**
 * Where a new account came from, for the hosted instance: the utm_source, utm_medium and
 * utm_campaign of the page the visitor first opened, and the referring site's domain. Held in
 * page memory only. Sign-in carries it through GitHub in the new-account return address, and
 * the page a new account lands on (billing when hosted) hands it to the server once. Nothing else from the URL is kept.
 */
export type Attribution = {
  source?: string;
  medium?: string;
  campaign?: string;
  referrer?: string;
};

const KEYS = ["source", "medium", "campaign", "referrer"] as const;
const PREFIX = "hf_";
let landing: Attribution | null = null;

/** Lowercase letters, digits, . _ and -, at most 40 characters. */
export function cleanTag(value: string | null | undefined): string | undefined {
  const tag = value
    ?.toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return tag || undefined;
}

export function readLanding(url: URL, referrer: string): Attribution {
  let from: string | undefined;
  try {
    const ref = new URL(referrer);
    if (ref.origin !== url.origin && /^https?:$/.test(ref.protocol))
      from = ref.hostname.replace(/^www\./, "");
  } catch {}
  const found: Attribution = {
    source: cleanTag(url.searchParams.get("utm_source")),
    medium: cleanTag(url.searchParams.get("utm_medium")),
    campaign: cleanTag(url.searchParams.get("utm_campaign")),
    referrer: cleanTag(from),
  };
  for (const k of KEYS) if (!found[k]) delete found[k];
  return found;
}

/** Notes the first page of this visit. Later pages don't change it. */
export function noteLanding() {
  if (!ANALYTICS_ENABLED || landing) return;
  landing = readLanding(new URL(window.location.href), document.referrer);
}

/** `path` with the visit's attribution added as hf_ parameters, for the new-account return. */
export function withAttribution(path: string, from: Attribution | null = landing): string {
  if (!ANALYTICS_ENABLED || !from) return path;
  const url = new URL(path, "http://x");
  for (const k of KEYS) if (from[k]) url.searchParams.set(`${PREFIX}${k}`, from[k]!);
  return `${url.pathname}${url.search}`;
}

/** Takes the hf_ parameters off the address bar, returning what they said. */
export function takeAttribution(url: URL): Attribution | null {
  const found: Attribution = {};
  for (const k of KEYS) {
    const v = cleanTag(url.searchParams.get(`${PREFIX}${k}`));
    if (v) found[k] = v;
    url.searchParams.delete(`${PREFIX}${k}`);
  }
  return Object.keys(found).length ? found : null;
}

/** Where a new account lands: sends the attribution once, unless this browser opted out. */
export async function reportAttribution() {
  const url = new URL(window.location.href);
  const found = takeAttribution(url);
  if (!found) return;
  history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  if (!ANALYTICS_ENABLED || (await analyticsOptedOut()) === true) return;
  await api.post("/auth/attribution", found).catch(() => {});
}
