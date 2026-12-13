import { expect, test } from "bun:test";
import { CAMPAIGN_PARAMS, scrubEvent } from "../src/lib/analytics";

const origin = "https://incidentlens.dev";
const token = "eyJhbGciOiJIUzI1NiJ9.c2VjcmV0LXRva2Vu.sig";

test("scrubs every URL, path and referrer, including the person properties", () => {
  const event = scrubEvent(
    {
      properties: {
        $current_url: `${origin}/incidents/cm4abc123?tab=fix`,
        $pathname: "/incidents/cm4abc123",
        $referrer: "https://mail.example.com/inbox/12345?q=hotfix",
        $referring_domain: "mail.example.com",
        $session_entry_url: `${origin}/a/${token}`,
        $session_entry_pathname: `/a/${token}`,
        $session_entry_referrer: "$direct",
        $prev_pageview_pathname: "/projects/cm4xyz789/settings",
        $browser: "Firefox",
        ph_keyword: "my secret search",
        $session_entry_ph_keyword: "my secret search",
        $session_entry_utm_source: "newsletter",
        $session_entry_gclid: "abc123gclid",
      },
      $set_once: {
        $initial_current_url: `${origin}/a/${token}`,
        $initial_pathname: `/a/${token}`,
        $initial_referrer: "https://slack.com/archives/C123/p456",
        utm_campaign: "launch",
        fbclid: "xyzfbclid",
      },
      $set: { $current_url: `${origin}/a/${token}` },
    },
    origin,
  );
  const sent = JSON.stringify(event);
  expect(sent).not.toContain(token);
  expect(sent).not.toContain("cm4abc123");
  expect(sent).not.toContain("cm4xyz789");
  expect(sent).not.toContain("inbox");
  expect(sent).not.toContain("archives");
  for (const leak of ["secret search", "newsletter", "gclid", "launch", "fbclid"])
    expect(sent).not.toContain(leak);
  expect(event.properties.$current_url).toBe(`${origin}/incidents/[id]`);
  expect(event.properties.$session_entry_pathname).toBe("/a/[id]");
  expect(event.properties.$referrer).toBe("https://mail.example.com");
  expect(event.properties.$session_entry_referrer).toBe("$direct");
  expect(event.properties.$referring_domain).toBe("mail.example.com");
  expect(event.properties.$browser).toBe("Firefox");
  expect(event.$set_once.$initial_current_url).toBe(`${origin}/a/[id]`);
});

test("drops every campaign and click id PostHog can lift from a URL", () => {
  const props: Record<string, unknown> = { $session_id: "s", $window_id: "w", $lib: "web" };
  const once: Record<string, unknown> = {};
  for (const key of CAMPAIGN_PARAMS) {
    props[key] = "leak";
    props[`$session_entry_${key}`] = "leak";
    once[key] = "leak";
    once[`$initial_${key}`] = "leak";
  }
  const event = scrubEvent({ properties: props, $set_once: once }, origin);
  expect(JSON.stringify(event)).not.toContain("leak");
  expect(event.properties).toEqual({ $session_id: "s", $window_id: "w", $lib: "web" });
});
