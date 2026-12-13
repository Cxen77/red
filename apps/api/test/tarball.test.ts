import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { isPermanent } from "../src/lib/errors";
import {
  GithubClient,
  readCapped,
  TarballTooLargeError,
} from "../src/modules/github/github.client";

function stream(chunks: number[], onPull?: () => void) {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      onPull?.();
      if (i < chunks.length) controller.enqueue(new Uint8Array(chunks[i++]!));
      else controller.close();
    },
  });
}

describe("readCapped", () => {
  test("joins chunks under the limit", async () => {
    const buf = await readCapped(stream([3, 4]), 10);
    expect(buf.byteLength).toBe(7);
  });

  test("stops reading once past the limit", async () => {
    let pulls = 0;
    const err = await readCapped(
      stream([6, 6, 6, 6], () => pulls++),
      10,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(TarballTooLargeError);
    expect(isPermanent(err)).toBe(true);
    expect(pulls).toBeLessThan(4);
  });
});

describe("downloadTarball", () => {
  let spy: ReturnType<typeof spyOn> | undefined;
  afterEach(() => spy?.mockRestore());

  test("streams the archive from GitHub", async () => {
    spy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream([5, 5]), { headers: { "content-type": "application/x-gzip" } }),
    );
    const buf = await new GithubClient("t").downloadTarball("o", "r", "main", 100);
    expect(buf.byteLength).toBe(10);
  });

  test("refuses a declared size over the limit without reading it", async () => {
    spy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream([5]), {
        headers: { "content-type": "application/x-gzip", "content-length": "500" },
      }),
    );
    const err = await new GithubClient("t").downloadTarball("o", "r", "main", 100).catch((e) => e);
    expect(err).toBeInstanceOf(TarballTooLargeError);
  });

  test("refuses an undeclared size once the stream passes the limit", async () => {
    spy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream([60, 60]), { headers: { "content-type": "application/x-gzip" } }),
    );
    const err = await new GithubClient("t").downloadTarball("o", "r", "main", 100).catch((e) => e);
    expect(err).toBeInstanceOf(TarballTooLargeError);
  });
});
