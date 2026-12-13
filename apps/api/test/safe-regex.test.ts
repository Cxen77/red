import { describe, expect, test } from "bun:test";
import { ignoreRegex, unsupportedRegexReason } from "../src/lib/safe-regex";

describe("ignore regexes", () => {
  test.each([
    "ECONNRESET|socket hang up",
    "^TypeError: Cannot read properties of (undefined|null)",
    "timeout after \\d+ ?ms",
    "(?:GET|POST) /health",
  ])("%s is supported", (source) => expect(unsupportedRegexReason(source)).toBeNull());

  test.each(["(\\d+)\\1", "(?=a)b", "(?<!a)b", "([", "[^](a+)+$"])("%s is refused", (source) =>
    expect(unsupportedRegexReason(source)).not.toBeNull(),
  );

  test("matches case-insensitively", () => {
    expect(ignoreRegex("econnreset")?.("Error: ECONNRESET")).toBe(true);
    expect(ignoreRegex("econnreset")?.("Error: EPIPE")).toBe(false);
    expect(ignoreRegex("([")).toBeNull();
  });

  // Patterns that backtrack exponentially or polynomially in JavaScript's engine.
  test.each(["(a+)+$", "((a|a))+$", "(a?a?)+$", "(a{0,1}a{0,1})+$", ".*.*!", "\\w+\\w+\\w+!"])(
    "%s stays fast on hostile input",
    (source) => {
      const match = ignoreRegex(source)!;
      const started = performance.now();
      match(`${"a".repeat(5_000)}\n`);
      expect(performance.now() - started).toBeLessThan(250);
    },
  );
});
