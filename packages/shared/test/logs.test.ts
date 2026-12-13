import { describe, expect, test } from "bun:test";
import {
  extractErrors,
  extractRequestMetrics,
  fingerprint,
  normalizeFramePath,
  normalizeMessage,
  normalizeSentry,
  normalizeVercel,
  resolveRepoPath,
} from "../src/logs";

const NODE_TRACE = `
> next start
▲ Next.js 16.4.6
 ✓ Ready in 412ms
 ⨯ TypeError: Cannot read properties of undefined (reading 'email')
    at getUser (webpack-internal:///(rsc)/./src/lib/auth.ts:42:18)
    at async Page (webpack-internal:///(rsc)/./src/app/dashboard/page.tsx:12:16)
    at async node_modules/next/dist/server/app-render.js:100:5
 GET /dashboard 500 in 120ms
`;

const PY_TRACE = `INFO: started
Traceback (most recent call last):
  File "/app/server/main.py", line 10, in <module>
    run()
  File "/app/server/handlers.py", line 88, in run
    total = items["price"] * qty
KeyError: 'price'
INFO: shutdown`;

const GO_PANIC = `panic: runtime error: invalid memory address or nil pointer dereference
[signal SIGSEGV: segmentation violation code=0x1 addr=0x0 pc=0x4a2b1c]

goroutine 1 [running]:
main.handler(0x0)
	/src/cmd/api/main.go:27 +0x1c
main.main()
	/src/cmd/api/main.go:12 +0x25

`;

describe("extractErrors", () => {
  test("keeps frames after a builtin frame such as Array.map", () => {
    const [e] = extractErrors(
      [
        "TypeError: Cannot read properties of undefined (reading 'line1')",
        "    at labelFor (file:///app/src/shipping/labels.js:9:53)",
        "    at Array.map (<anonymous>)",
        "    at quoteShipment (file:///app/src/quote.js:18:38)",
        "    at file:///app/scripts/nightly.js:4:54",
      ].join("\n"),
    );
    expect(e?.stack).toContain("quoteShipment");
    expect(e?.stack).toContain("scripts/nightly.js");
  });

  test("Next.js / Node stack trace", () => {
    const [err, ...rest] = extractErrors(NODE_TRACE);
    expect(rest).toHaveLength(0);
    expect(err!.errorType).toBe("TypeError");
    expect(err!.message).toBe("Cannot read properties of undefined (reading 'email')");
    expect(err!.frames).toHaveLength(3);
    expect(err!.frames[0]).toMatchObject({ fn: "getUser", line: 42, column: 18, inApp: true });
    expect(err!.frames[2]!.inApp).toBe(false);
  });

  test("Python traceback, most recent frame first", () => {
    const [err] = extractErrors(PY_TRACE);
    expect(err!.errorType).toBe("KeyError");
    expect(err!.message).toBe("'price'");
    expect(err!.frames[0]).toMatchObject({ file: "/app/server/handlers.py", line: 88, fn: "run" });
  });

  test("Go panic", () => {
    const [err] = extractErrors(GO_PANIC);
    expect(err!.errorType).toBe("panic");
    expect(err!.level).toBe("fatal");
    expect(err!.frames[0]).toMatchObject({
      file: "/src/cmd/api/main.go",
      line: 27,
      fn: "main.handler",
    });
  });

  test("ignores prose mentioning errors", () => {
    expect(extractErrors("Error handling middleware enabled\nlistening on :3000")).toHaveLength(0);
  });

  test("lone error line without frames is reported", () => {
    const [err] = extractErrors("[api] Error: connect ECONNREFUSED 127.0.0.1:5432\nretrying");
    expect(err!.message).toBe("connect ECONNREFUSED 127.0.0.1:5432");
  });

  test("multiple errors in one blob", () => {
    expect(extractErrors(`${NODE_TRACE}\n${PY_TRACE}`)).toHaveLength(2);
  });
});

describe("fingerprint", () => {
  test("groups messages that differ only by ids and numbers", () => {
    const frames = [{ file: "/var/task/src/a.ts", fn: "x", line: 1, inApp: true }];
    const a = fingerprint({
      errorType: "Error",
      message: "User 123 not found (id 5f1c2b3a4d5e6f7a8b9c0d1e)",
      frames,
    });
    const b = fingerprint({
      errorType: "Error",
      message: "User 98 not found (id 0a1b2c3d4e5f6a7b8c9d0e1f)",
      frames,
    });
    expect(a).toBe(b);
    expect(a).toHaveLength(16);
  });

  test("differs by location", () => {
    const f1 = [{ file: "src/a.ts", fn: "x", inApp: true }];
    const f2 = [{ file: "src/b.ts", fn: "x", inApp: true }];
    expect(fingerprint({ message: "boom", frames: f1 })).not.toBe(
      fingerprint({ message: "boom", frames: f2 }),
    );
  });

  test("multi-line errors group by what went wrong, not where the build lives", () => {
    const prisma = (dir: string, line: number, cause: string) =>
      `\nInvalid \`tx.shipment.create()\` invocation in\n${dir}/src/orders/orders.ts:${line}:22\n\n  16 if (parcels <= 3) return;\n→ ${line} return tx.shipment.create(\n${cause}`;
    const closed = "Transaction API error: Transaction already closed: A query cannot be executed.";
    const a = normalizeMessage(prisma("/srv/releases/abc123", 19, closed));
    const b = normalizeMessage(prisma("/srv/releases/def456", 21, closed));
    expect(a).toBe(b);
    expect(a).toContain("Transaction already closed");
    expect(
      normalizeMessage(prisma("/srv/x", 19, "Unique constraint failed on the fields: (`id`)")),
    ).not.toBe(a);
    expect(normalizeMessage("Cannot read properties of null (reading 'country')\nmore")).toBe(
      "Cannot read properties of null (reading <str>)",
    );
    expect(normalizeMessage("Failed in /home/u/app/src/x.ts:12:3 badly")).toBe(
      "Failed in <path> badly",
    );
  });

  test("normalizeMessage strips volatile parts", () => {
    expect(normalizeMessage(`Failed to fetch "https://x.dev/a?b=1" after 3 tries`)).toBe(
      "Failed to fetch <str> after <n> tries",
    );
  });
});

describe("paths", () => {
  test("normalizeFramePath strips bundler and runtime prefixes", () => {
    expect(normalizeFramePath("webpack-internal:///(rsc)/./src/lib/auth.ts")).toBe(
      "src/lib/auth.ts",
    );
    expect(normalizeFramePath("file:///var/task/apps/web/src/x.ts")).toBe("apps/web/src/x.ts");
    expect(normalizeFramePath("/home/me/code/proj/src/server.ts")).toBe("src/server.ts");
  });

  const tree = [
    "apps/web/src/lib/auth.ts",
    "apps/web/src/app/page.tsx",
    "apps/api/src/lib/auth.ts",
    "README.md",
  ];

  test("resolves by longest suffix", () => {
    expect(resolveRepoPath("/var/task/apps/web/src/lib/auth.ts", tree)).toBe(
      "apps/web/src/lib/auth.ts",
    );
  });

  test("respects path prefix for monorepos", () => {
    expect(resolveRepoPath("src/lib/auth.ts", tree, "apps/api")).toBe("apps/api/src/lib/auth.ts");
  });

  test("maps compiled .js to .ts sources", () => {
    expect(resolveRepoPath("/app/apps/web/src/app/page.js", tree)).toBe(
      "apps/web/src/app/page.tsx",
    );
  });

  test("returns null for vendor code", () => {
    expect(resolveRepoPath("node_modules/next/dist/x.js", tree)).toBeNull();
  });
});

describe("normalizers", () => {
  test("vercel drain stitches split stack traces per request", () => {
    const events = normalizeVercel([
      {
        requestId: "r1",
        type: "stderr",
        timestamp: 1,
        message: "TypeError: x is not a function",
        host: "app.vercel.app",
        path: "/api/x",
        environment: "production",
      },
      {
        requestId: "r1",
        type: "stderr",
        timestamp: 2,
        message: "    at handler (/var/task/src/api/x.ts:3:9)",
      },
      { requestId: "r2", type: "stdout", timestamp: 3, message: "all good" },
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]!.frames[0]!.file).toBe("/var/task/src/api/x.ts");
    expect(events[0]!.url).toBe("https://app.vercel.app/api/x");
  });

  test("sentry event alert", () => {
    const [e] = normalizeSentry({
      action: "triggered",
      data: {
        event: {
          level: "error",
          environment: "production",
          exception: {
            values: [
              {
                type: "TypeError",
                value: "a is null",
                stacktrace: {
                  frames: [
                    { filename: "app/main.ts", function: "main", lineno: 1, in_app: true },
                    { filename: "app/util.ts", function: "boom", lineno: 9, in_app: true },
                  ],
                },
              },
            ],
          },
        },
      },
    });
    expect(e!.errorType).toBe("TypeError");
    expect(e!.frames[0]!.fn).toBe("boom");
    expect(e!.stack).toContain("at boom (app/util.ts:9:0)");
  });
});

describe("generic normalizer", () => {
  test("strips duplicated error type prefix so sources group together", async () => {
    const { normalizeGeneric, normalizeText } = await import("../src/logs");
    const fromJson = normalizeGeneric({
      message: "TypeError: Cannot read properties of undefined (reading 'email')",
      stack:
        "TypeError: Cannot read properties of undefined (reading 'email')\n    at getUser (/app/src/lib/auth.ts:42:18)",
    });
    const [fromText] = normalizeText({
      text: "TypeError: Cannot read properties of undefined (reading 'email')\n    at getUser (/app/src/lib/auth.ts:42:18)",
    });
    expect(fromJson.errorType).toBe("TypeError");
    expect(fromJson.message).toBe("Cannot read properties of undefined (reading 'email')");
    expect(fingerprint(fromJson)).toBe(fingerprint(fromText!));
  });

  test("a library-only stack still points at the app line named in the message", async () => {
    const { framesFromMessage } = await import("../src/logs");
    const message =
      "\nInvalid `tx.shipment.create()` invocation in\n/srv/releases/abc/src/orders/orders.ts:19:22\n\n→ 19 return tx.shipment.create(\nTransaction already closed";
    expect(framesFromMessage(message)).toEqual([
      { file: "/srv/releases/abc/src/orders/orders.ts", line: 19, column: 22, inApp: true },
    ]);
    expect(framesFromMessage("at /app/node_modules/@prisma/client/runtime.js:12:3")).toEqual([]);
  });

  test("generic events keep the HTTP status they ended with", async () => {
    const { normalizeGeneric } = await import("../src/logs");
    expect(normalizeGeneric({ message: "request entity too large", status: 413 }).status).toBe(413);
    expect(normalizeGeneric({ message: "boom" }).status).toBeNull();
  });

  test("log text keeps the release it was sent with", async () => {
    const { normalizeText } = await import("../src/logs");
    const [e] = normalizeText({
      text: "TypeError: boom\n    at run (/app/src/a.ts:1:1)",
      release: "abc1234",
    });
    expect(e!.release).toBe("abc1234");
  });

  test("culprit uses normalized repo-relative paths", async () => {
    const { formatCulprit } = await import("../src/logs");
    expect(
      formatCulprit({ file: "/app/src/lib/auth.ts", fn: "getUser", line: 42, inApp: true }),
    ).toBe("getUser (src/lib/auth.ts:42)");
  });
});

test("a pathless Bun frame leaves the application frame as the culprit", async () => {
  const { formatCulprit, topFrame } = await import("../src/logs");
  const [error] = extractErrors(
    "TypeError: reduce of empty array with no initial value\n      at reduce (1:11)\n      at <anonymous> (/repo/checkout-sim.ts:5:24)",
  );
  expect(error!.frames).toHaveLength(1);
  expect(formatCulprit(topFrame(error!.frames))).toContain("checkout-sim.ts:5");
  expect(fingerprint(error!)).toBe(
    fingerprint({
      ...error!,
      frames: [
        { file: "/repo/checkout-sim.ts", fn: "<anonymous>", line: 5, column: 24, inApp: true },
      ],
    }),
  );
});

test("generic ingestion keeps current and legacy CLI sources", async () => {
  const { normalizeGeneric } = await import("../src/logs");
  const { genericEventSchema } = await import("../src/schemas");
  for (const metadata of [{ source: "cli" }, { context: { source: "cli" } }]) {
    expect(
      normalizeGeneric(genericEventSchema.parse({ message: "Error", ...metadata })).source,
    ).toBe("cli");
  }
  expect(normalizeGeneric({ message: "Error" }).source).toBe("http");
});

describe("week-one ingest shapes", () => {
  test("a Vercel 500 with nothing logged gets a readable title", () => {
    const [e] = normalizeVercel([
      {
        id: "1",
        statusCode: 500,
        path: "/api/webhooks/stripe",
        proxy: { method: "POST", path: "/api/webhooks/stripe", statusCode: 500 },
      },
    ]);
    expect(e?.message).toBe("500 on POST /api/webhooks/stripe");
    expect(normalizeMessage(e!.message)).not.toBe("");
  });

  test("a function error split from its request line keeps the route, URL and status", () => {
    const [e] = normalizeVercel([
      {
        id: "a",
        requestId: "r1",
        timestamp: 1,
        source: "lambda",
        level: "error",
        statusCode: -1,
        host: "shop.example.com",
        path: "api/orders",
        message: "TypeError: x is undefined\n    at handler (/var/task/api/orders.js:9:3)",
      },
      {
        id: "b",
        requestId: "r1",
        timestamp: 2,
        source: "edge",
        host: "shop.example.com",
        statusCode: 500,
        proxy: {
          method: "POST",
          path: "/api/orders/ord_9912ab",
          statusCode: 500,
          host: "shop.example.com",
        },
      },
    ]);
    expect(e?.url).toBe("https://shop.example.com/api/orders/ord_9912ab");
    expect(e?.method).toBe("POST");
    expect((e?.metadata as { statusCode?: number } | undefined)?.statusCode).toBe(500);
    const samples = extractRequestMetrics([
      { id: "a", requestId: "r1", statusCode: -1, path: "api/orders" },
      {
        id: "b",
        requestId: "r1",
        statusCode: 500,
        proxy: { method: "POST", path: "/api/orders", statusCode: 500 },
      },
    ]);
    expect(samples.map((s) => s.status)).toEqual([500]);
  });

  test("Sentry issue webhooks other than created are ignored", () => {
    const issue = {
      id: "1",
      title: "TypeError: boom",
      metadata: { type: "TypeError", value: "boom" },
    };
    expect(normalizeSentry({ action: "resolved", data: { issue } })).toEqual([]);
    expect(normalizeSentry({ action: "created", data: { issue } })).toHaveLength(1);
  });

  test("Sentry environment and release can come from tags", () => {
    const [e] = normalizeSentry({
      action: "created",
      data: {
        error: {
          title: "ValueError: bad",
          exception: { values: [{ type: "ValueError", value: "bad" }] },
          tags: [
            ["environment", "production"],
            ["release", "backend@2.14.0"],
            ["server_name", "worker-02"],
          ],
        },
      },
    });
    expect(e).toMatchObject({
      environment: "production",
      release: "backend@2.14.0",
      service: "worker-02",
    });
  });

  test("error codes and field names are not mistaken for ids", () => {
    for (const [a, b] of [
      ["HTTP_404", "HTTP_500"],
      ["address_line1 missing", "address_line2 missing"],
      ["api_v1 down", "api_v2 down"],
      ["sha_256 failed", "sha_512 failed"],
    ])
      expect(normalizeMessage(a!)).not.toBe(normalizeMessage(b!));
  });

  test("a lambda line with the 500 and a relative path still counts", () => {
    const samples = extractRequestMetrics([
      { id: "a", requestId: "r2", statusCode: 500, path: "api/orders" },
    ]);
    expect(samples.map((s) => [s.route, s.status])).toEqual([["/api/orders", 500]]);
    const [e] = normalizeVercel([
      {
        id: "b",
        requestId: "r3",
        statusCode: -1,
        proxy: { method: "GET", path: "/api/x", statusCode: 502 },
      },
    ]);
    expect(e?.message).toBe("502 on GET /api/x");
  });

  test("indented prose in an error message isn't taken for a stack frame", () => {
    const [e] = extractErrors(
      "ValidationError: bad input\n  at least one field is required\n    at check (/app/src/v.js:3:9)",
    );
    expect(e?.message).toContain("at least one field is required");
  });

  test("prefixed and Vercel request ids don't split an error", () => {
    expect(normalizeMessage("Timeout for req_7a9b2c3d")).toBe(
      normalizeMessage("Timeout for req_4f1e8d2a"),
    );
    expect(normalizeMessage("failed iad1::k8j2p-1733481234-a1b2c3d4e5f6 now")).toBe(
      normalizeMessage("failed sfo1::m3n9q-1733481299-ff00ee11dd22 now"),
    );
  });
});
