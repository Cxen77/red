"use client";

import type { PostHog } from "posthog-js";
import { HOSTED } from "@/lib/hosted";
import { safeRoute } from "@/lib/report-issue";

/**
 * Product analytics for the hosted instance only. A self-hosted build has no NEXT_PUBLIC_HOSTED,
 * so the checks below fold to constants at build time and neither posthog-js nor a key is
 * bundled: a self-hosted dashboard sends no analytics from the browser.
 *
 * What it records: page views (route words only, see `scrub`) and the few named events passed to
 * `track`. No autocapture, replay, heatmaps, surveys or flags. State lives in page memory, so
 * there are no analytics cookies or storage; only the opt-out switch's setting is saved, in
 * localStorage.
 */
// Spelled out instead of using HOSTED so the bundler sees a constant and drops posthog-js
// and the key from self-hosted builds.
const KEY =
  process.env.NEXT_PUBLIC_HOSTED === "true" ? (process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "") : "";
const HOST =
  process.env.NEXT_PUBLIC_HOSTED === "true"
    ? process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com"
    : "";
export const ANALYTICS_ENABLED = HOSTED && KEY.length > 0;

let client: Promise<PostHog | null> | null = null;

/** Rewrites URLs to route words, so IDs and the signed tokens in /a/<token> never leave. */
function scrubUrl(value: unknown, origin: string): unknown {
  if (typeof value !== "string" || !value) return value;
  // PostHog's markers such as "$direct" (no referrer) aren't URLs.
  if (!/^(https?:\/\/|\/)/i.test(value)) return value;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return url.origin;
    return `${url.origin}${safeRoute(url.pathname)}`;
  } catch {
    return undefined;
  }
}

/** One-click action links carry a signed token in the path. */
function onActionLink() {
  return window.location.pathname.startsWith("/a/");
}

// posthog-js copies the page URL and referrer into several properties: the current ones, the
// session's entry ones, and the first-seen ones it sets on the person. Every key that holds a
// URL or path is rewritten, wherever it sits on the event.
const URL_KEY = /(url|pathname|referrer)$/i;

function scrubAll(props: Record<string, unknown> | undefined, origin: string) {
  if (!props) return;
  for (const key of Object.keys(props)) {
    if (!URL_KEY.test(key)) continue;
    props[key] = /pathname$/i.test(key)
      ? safeRoute(String(props[key]))
      : scrubUrl(props[key], origin);
  }
}

type Scrubbable = {
  properties?: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
};

// posthog-js also lifts search words from search-engine referrers and campaign or click ids from
// the entry URL, whatever save_referrer and save_campaign_params say. None of it is wanted.
// The same list as CAMPAIGN_PARAMS in @posthog/browser-common, plus search words.
export const CAMPAIGN_PARAMS = [
  "ph_keyword",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gad_source",
  "mc_cid",
  "gclid",
  "gclsrc",
  "dclid",
  "gbraid",
  "wbraid",
  "fbclid",
  "msclkid",
  "twclid",
  "li_fat_id",
  "igshid",
  "ttclid",
  "rdt_cid",
  "epik",
  "qclid",
  "sccid",
  "sscid",
  "oppref",
  "bfcid",
  "irclid",
  "_kx",
];
// Bare, or with a prefix such as $session_entry_ or $initial_. Catches other utm_ and click ids too.
const CAMPAIGN_KEY = new RegExp(`(^|_)(${CAMPAIGN_PARAMS.join("|")}|utm_[a-z_]+|[a-z]*clid)$`, "i");

function dropCampaign(props: Record<string, unknown> | undefined) {
  if (!props) return;
  for (const key of Object.keys(props)) if (CAMPAIGN_KEY.test(key)) delete props[key];
}

/** Rewrites every URL, path and referrer on an outgoing event and drops campaign data, in place. */
export function scrubEvent<T extends Scrubbable>(event: T, origin: string): T {
  for (const props of [event.properties, event.$set, event.$set_once]) {
    scrubAll(props, origin);
    dropCampaign(props);
  }
  return event;
}

function load(): Promise<PostHog | null> {
  if (process.env.NEXT_PUBLIC_HOSTED !== "true") return Promise.resolve(null);
  if (!ANALYTICS_ENABLED || typeof window === "undefined") return Promise.resolve(null);
  // Never start on an action link: posthog-js would remember its URL as the session's entry
  // page. Starting later, from another page, is fine.
  if (!client && onActionLink()) return Promise.resolve(null);
  client ??= import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.init(KEY, {
        api_host: HOST,
        ui_host: "https://eu.posthog.com",
        defaults: "2026-08-30",
        persistence: "memory",
        opt_out_capturing_persistence_type: "localStorage",
        person_profiles: "identified_only",
        capture_pageview: "history_change",
        capture_pageleave: false,
        autocapture: false,
        rageclick: false,
        capture_dead_clicks: false,
        capture_heatmaps: false,
        capture_performance: false,
        capture_exceptions: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_conversations: true,
        disable_web_experiments: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        save_referrer: false,
        save_campaign_params: false,
        disable_capture_url_hashes: true,
        before_send: (event) => {
          if (!event) return null;
          if (onActionLink()) return null;
          return scrubEvent(event, window.location.origin);
        },
      });
      return posthog;
    })
    .catch(() => null);
  return client;
}

/** Starts analytics on the first page load. A no-op outside the hosted build. */
export function startAnalytics() {
  void load();
}

/** A named product event. Properties must be plain facts, never code, messages, keys or names. */
export function track(event: string, properties?: Record<string, string | number | boolean>) {
  void load().then((ph) => ph?.capture(event, properties));
}

/** Ties this page's events to the signed-in account id (no email, name or avatar). */
export function identify(userId: string) {
  void load().then((ph) => {
    if (ph && ph.get_distinct_id() !== userId) ph.identify(userId);
  });
}

/** On sign-out and account deletion. Keeps an opt-out, which `reset` would otherwise clear. */
export function resetAnalytics() {
  void load().then((ph) => {
    if (!ph) return;
    const optedOut = ph.has_opted_out_capturing();
    ph.reset();
    if (optedOut) ph.opt_out_capturing();
  });
}

/** Null when analytics isn't running in this browser, so there's nothing to switch. */
export async function analyticsOptedOut(): Promise<boolean | null> {
  const ph = await load();
  return ph ? ph.has_opted_out_capturing() : null;
}

export async function setAnalyticsOptOut(optOut: boolean) {
  const ph = await load();
  if (!ph) return;
  if (optOut) ph.opt_out_capturing();
  else ph.opt_in_capturing({ captureEventName: null });
}
