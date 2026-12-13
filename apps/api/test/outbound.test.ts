import { afterAll, describe, expect, test } from "bun:test";
import { OutboundError, postJson } from "../src/lib/outbound";

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/fail") return new Response("internal secret: db=10.0.0.5", { status: 500 });
    if (path === "/redirect") return Response.redirect("http://169.254.169.254/", 302);
    if (path === "/slow") return new Promise((r) => setTimeout(() => r(new Response("ok")), 500));
    return Response.json({ ok: true });
  },
});
afterAll(() => server.stop(true));
const url = (p: string) => `http://localhost:${server.port}${p}`;

describe("postJson", () => {
  test("posts and resolves on success", async () => {
    await expect(postJson(url("/ok"), { a: 1 }, { label: "Hook" })).resolves.toBeUndefined();
  });

  test("errors show only the status, never the remote body", async () => {
    const err = await postJson(url("/fail"), {}, { label: "Hook" }).catch((e) => e);
    expect(err).toBeInstanceOf(OutboundError);
    expect(err.message).toBe("Hook responded 500");
  });

  test("redirects are refused", async () => {
    const err = await postJson(url("/redirect"), {}, { label: "Hook" }).catch((e) => e);
    expect(err.message).toBe("Hook could not be reached");
  });

  test("slow endpoints time out", async () => {
    const err = await postJson(url("/slow"), {}, { label: "Hook", timeoutMs: 50 }).catch((e) => e);
    expect(err.message).toBe("Hook did not answer in time");
  });
});
