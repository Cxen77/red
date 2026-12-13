import { describe, expect, test } from "bun:test";
import { isPermanent } from "../src/lib/errors";
import { assertPublicUrl, isPrivateAddress, publicOnlyFetch } from "../src/lib/public-url";

const resolveTo =
  (...ips: string[]) =>
  async () =>
    ips;

describe("isPrivateAddress", () => {
  test.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::a00:1",
    "2002:a00:1::",
    "::ffff:0:127.0.0.1",
    "::ffff:0:a9fe:a9fe",
    "64:ff9b:1::808:808",
    "fec0::1",
    "2001::1",
    "2001:2::1",
    "2001:10::1",
    "2001:20::1",
    "2001:db8::1",
    "100::1",
    "192.88.99.1",
    "not-an-ip",
  ])("%s is private", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  test.each([
    "8.8.8.8",
    "1.1.1.1",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "2a00:1450:4001::200e",
  ])("%s is public", (ip) => expect(isPrivateAddress(ip)).toBe(false));
});

describe("assertPublicUrl", () => {
  const blocked = async (url: string, resolve = resolveTo("8.8.8.8")) => {
    const err = await assertPublicUrl(url, resolve).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(isPermanent(err)).toBe(true);
    return err.message as string;
  };

  test("accepts https on a public address", async () => {
    const url = await assertPublicUrl("https://api.example.com/v1", resolveTo("8.8.8.8"));
    expect(url.hostname).toBe("api.example.com");
  });

  test("rejects http, credentials and junk", async () => {
    expect(await blocked("http://api.example.com/v1")).toContain("https");
    expect(await blocked("https://user:pw@api.example.com/")).toContain("credentials");
    expect(await blocked("nope")).toContain("valid URL");
  });

  test("rejects private literals and names that resolve to private addresses", async () => {
    expect(await blocked("https://127.0.0.1/")).toContain("public");
    expect(await blocked("https://[::1]/")).toContain("public");
    expect(await blocked("https://localhost/")).toContain("public");
    expect(await blocked("https://metadata.google.internal/")).toContain("public");
    expect(await blocked("https://localhost./")).toContain("public");
    expect(await blocked("https://metadata.google.internal./")).toContain("public");
    expect(await blocked("https://[::ffff:0:127.0.0.1]/v1")).toContain("public");
    expect(await blocked("https://evil.test/", resolveTo("8.8.8.8", "10.0.0.1"))).toContain(
      "public",
    );
  });

  test("names that don't resolve are rejected", async () => {
    const fail = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await blocked("https://nope.invalid/", fail)).toContain("resolve");
  });
});

describe("publicOnlyFetch", () => {
  test("blocks before any request is made and reports it", async () => {
    const seen: string[] = [];
    const f = publicOnlyFetch(resolveTo("10.0.0.1"), (e) => seen.push(e.message));
    const err = await f("https://internal.example.com/v1/chat").catch((e) => e);
    expect(err.name).toBe("BlockedUrlError");
    expect(isPermanent(err)).toBe(true);
    expect(seen).toEqual(["The URL must point at a public address"]);
  });
});

describe("hosted mode", () => {
  test("generic webhooks and model base URLs can't reach private addresses", async () => {
    const { env } = await import("../src/config/env");
    const { sendWebhook } = await import("../src/modules/notifications/senders/webhook");
    const { createLlmClient, LlmError } = await import("../src/modules/llm");
    env.HOSTED = true;
    try {
      const msg = { buttons: [] } as never;
      const err = await sendWebhook({ url: "https://127.0.0.1:9/hook" }, msg, {}).catch((e) => e);
      expect(err.name).toBe("BlockedUrlError");
      expect(isPermanent(err)).toBe(true);

      const llm = createLlmClient({
        provider: "openai_compatible",
        model: "m",
        apiKey: null,
        baseUrl: "http://localhost:11434/v1",
      } as never);
      const llmErr = await llm.ping().catch((e) => e);
      expect(llmErr).toBeInstanceOf(LlmError);
      expect(llmErr.retryable).toBe(false);
    } finally {
      env.HOSTED = false;
    }
  });
});
