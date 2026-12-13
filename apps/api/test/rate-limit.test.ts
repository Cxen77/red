import { describe, expect, test } from "bun:test";
import express from "express";
import { createLimiter, limitFailures } from "../src/middleware/rate-limit";

describe("createLimiter", () => {
  test("refuses past the limit and refills over time", () => {
    const l = createLimiter({ limit: 2, windowMs: 60_000 });
    expect(l.take("a", 0)).toBe(0);
    expect(l.take("a", 0)).toBe(0);
    expect(l.take("a", 0)).toBeGreaterThan(0);
    expect(l.take("a", 30_000)).toBe(0);
  });

  test("keeps at most maxKeys, dropping the least recently used", () => {
    const l = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3 });
    l.take("a", 0);
    l.take("b", 0);
    l.take("c", 0);
    l.take("a", 1); // a is now the most recent
    l.take("d", 2); // evicts b
    expect(l.size()).toBe(3);
    expect(l.take("a", 3)).toBeGreaterThan(0); // still remembered, still empty
    expect(l.take("b", 3)).toBe(0); // forgotten, so a fresh bucket
  });

  test("peek doesn't remember new keys, so it can't push others out", () => {
    const l = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2 });
    l.take("a", 0);
    l.take("b", 0);
    for (let i = 0; i < 10; i++) expect(l.peek(`new${i}`, 1)).toBe(0);
    expect(l.size()).toBe(2);
    expect(l.peek("a", 1)).toBeGreaterThan(0);
  });

  test("long keys share a bucket after 200 characters", () => {
    const l = createLimiter({ limit: 1, windowMs: 60_000 });
    l.take(`${"x".repeat(200)}1`, 0);
    expect(l.take(`${"x".repeat(200)}2`, 0)).toBeGreaterThan(0);
  });
});

describe("limitFailures", () => {
  async function server(enabled: boolean) {
    const app = express();
    app.use(limitFailures({ name: "t", limit: 2, windowMs: 60_000, enabled: () => enabled }));
    app.get("/ok", (_req, res) => void res.send("ok"));
    app.get("/missing", (_req, res) => void res.status(404).send("no"));
    app.use(((err, _req, res, _next) =>
      res.status(err.status).end()) as express.ErrorRequestHandler);
    const s = app.listen(0);
    await new Promise((r) => s.once("listening", r));
    const port = (s.address() as { port: number }).port;
    const get = async (p: string) => (await fetch(`http://localhost:${port}${p}`)).status;
    return { get, close: () => s.close() };
  }

  test("blocks a client after repeated failures, but successes don't count", async () => {
    const s = await server(true);
    try {
      expect(await s.get("/ok")).toBe(200);
      expect(await s.get("/ok")).toBe(200);
      expect(await s.get("/ok")).toBe(200);
      expect(await s.get("/missing")).toBe(404);
      expect(await s.get("/missing")).toBe(404);
      expect(await s.get("/ok")).toBe(429);
    } finally {
      s.close();
    }
  });

  test("does nothing when client IPs aren't trusted", async () => {
    const s = await server(false);
    try {
      for (let i = 0; i < 4; i++) expect(await s.get("/missing")).toBe(404);
    } finally {
      s.close();
    }
  });
});
