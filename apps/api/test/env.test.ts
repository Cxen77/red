import { describe, expect, test } from "bun:test";
import { parseEnv, parseTrustProxy } from "../src/config/env";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  ENCRYPTION_KEY: "k".repeat(32),
  SESSION_SECRET: "s".repeat(32),
};

const hosted = {
  ...base,
  HOSTED: "true",
  NODE_ENV: "production",
  APP_URL: "https://hotfix.example.com",
  TRUST_PROXY: "1",
  ALLOW_SIGNUP: "true",
  SANDBOX_RUNNER: "e2b",
  GITHUB_APP_ID: "123",
  GITHUB_APP_SLUG: "hotfix-test",
  GITHUB_CLIENT_ID: "Iv1.abc",
  GITHUB_CLIENT_SECRET: "secret",
  GITHUB_APP_PRIVATE_KEY: "-----BEGIN RSA PRIVATE KEY-----",
};

function issues(vars: Record<string, string | undefined>): string[] {
  const r = parseEnv(vars);
  return r.ok ? [] : r.issues;
}

describe("parseEnv", () => {
  test("self-hosted defaults: hosted off, port 4000", () => {
    const r = parseEnv(base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.env.HOSTED).toBe(false);
      expect(r.env.API_PORT).toBe(4000);
    }
  });

  test("the .env.example placeholder secrets are refused", () => {
    const found = issues({
      ...base,
      ENCRYPTION_KEY: "change-me-to-a-long-random-string-change-me-please",
      SESSION_SECRET: "change-me-too-another-long-random-string-please",
    });
    expect(found).toHaveLength(2);
    expect(found[0]).toContain("still the example value");
  });

  test("API_PORT wins, PORT is the fallback", () => {
    const a = parseEnv({ ...base, PORT: "10000" });
    expect(a.ok && a.env.API_PORT).toBe(10000);
    const b = parseEnv({ ...base, PORT: "10000", API_PORT: "4100" });
    expect(b.ok && b.env.API_PORT).toBe(4100);
    const c = parseEnv({ ...base, PORT: "", API_PORT: "" });
    expect(c.ok && c.env.API_PORT).toBe(4000);
  });

  test("a complete hosted config passes", () => {
    const r = parseEnv(hosted);
    expect(r.ok && r.env.HOSTED).toBe(true);
  });

  test("hosted mode rejects the Docker sandbox", () => {
    expect(issues({ ...hosted, SANDBOX_RUNNER: "docker" }).join()).toContain("SANDBOX_RUNNER");
  });

  test("hosted mode needs every GitHub App variable", () => {
    expect(issues({ ...hosted, GITHUB_APP_PRIVATE_KEY: undefined }).join()).toContain(
      "GITHUB_APP_*",
    );
    expect(issues({ ...hosted, GITHUB_CLIENT_SECRET: "" }).join()).toContain("GITHUB_APP_*");
  });

  test("hosted mode needs https, a trusted proxy and open sign-up", () => {
    expect(issues({ ...hosted, APP_URL: "http://hotfix.example.com" }).join()).toContain("APP_URL");
    expect(issues({ ...hosted, TRUST_PROXY: "false" }).join()).toContain("TRUST_PROXY");
    expect(issues({ ...hosted, TRUST_PROXY: undefined }).join()).toContain("TRUST_PROXY");
    expect(issues({ ...hosted, ALLOW_SIGNUP: "false" }).join()).toContain("ALLOW_SIGNUP");
  });

  test("hosted mode needs production and a hop count for TRUST_PROXY", () => {
    expect(issues({ ...hosted, NODE_ENV: undefined }).join()).toContain("NODE_ENV");
    for (const v of ["true", "0", "00", "-0", "-1", "garbage"])
      expect(issues({ ...hosted, TRUST_PROXY: v }).join()).toContain("TRUST_PROXY");
    expect(issues({ ...hosted, TRUST_PROXY: "2" })).toEqual([]);
  });

  test("hosted mode rejects a localhost APP_URL and blank GitHub values", () => {
    expect(issues({ ...hosted, APP_URL: "https://localhost:3000" }).join()).toContain("APP_URL");
    expect(issues({ ...hosted, APP_URL: "HTTPS://hotfix.example.com" })).toEqual([]);
    expect(issues({ ...hosted, GITHUB_APP_SLUG: "   " }).join()).toContain("GITHUB_APP_*");
  });

  test("parseTrustProxy", () => {
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("0")).toBe(false);
    expect(parseTrustProxy("-1")).toBe(false);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy(" 1 ")).toBe(1);
    expect(parseTrustProxy("loopback, 10.0.0.0/8")).toBe("loopback, 10.0.0.0/8");
  });

  test("Polar variables come as a set, and only with hosted mode", () => {
    const polar = {
      POLAR_ACCESS_TOKEN: "polar_oat_x",
      POLAR_WEBHOOK_SECRET: "whsec_x",
      POLAR_PRODUCT_ID: "prod_m",
    };
    expect(issues({ ...hosted, ...polar })).toEqual([]);
    expect(issues({ ...hosted, ...polar, POLAR_PRODUCT_ID: "" }).join()).toContain("POLAR_*");
    expect(issues({ ...base, ...polar }).join()).toContain("HOSTED=true");
  });

  test("the same gaps are fine when not hosted", () => {
    expect(parseEnv({ ...hosted, HOSTED: "false", SANDBOX_RUNNER: "docker" }).ok).toBe(true);
  });
});
