import { expect, test } from "bun:test";
import { cleanTag, readLanding, takeAttribution } from "../src/lib/attribution";

const site = "https://incidentlens.dev";

test("keeps the three campaign tags and the referring domain, nothing else", () => {
  const url = new URL(
    `${site}/?utm_source=Newsletter&utm_medium=email&utm_campaign=Launch Week!&utm_term=secret&gclid=abc`,
  );
  expect(readLanding(url, "https://www.example.com/some/path?q=private")).toEqual({
    source: "newsletter",
    medium: "email",
    campaign: "launch-week",
    referrer: "example.com",
  });
});

test("ignores its own site, empty and non-web referrers", () => {
  const url = new URL(`${site}/pricing`);
  expect(readLanding(url, `${site}/docs`)).toEqual({});
  expect(readLanding(url, "")).toEqual({});
  expect(readLanding(url, "android-app://com.example")).toEqual({});
});

test("cleans tags to short plain words", () => {
  expect(cleanTag("  Hello <World>  ")).toBe("hello-world");
  expect(cleanTag("x".repeat(80))).toHaveLength(40);
  expect(cleanTag("%%%")).toBeUndefined();
  expect(cleanTag(null)).toBeUndefined();
});

test("takes the hf_ parameters off the address and leaves the rest", () => {
  const url = new URL(`${site}/onboarding?hf_source=reddit&hf_referrer=Example.com&step=2`);
  expect(takeAttribution(url)).toEqual({ source: "reddit", referrer: "example.com" });
  expect(url.search).toBe("?step=2");
  expect(takeAttribution(new URL(`${site}/onboarding`))).toBeNull();
});
