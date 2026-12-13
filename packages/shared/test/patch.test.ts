import { describe, expect, test } from "bun:test";
import { applyEdits, diffStats, PatchError, toUnifiedDiff } from "../src/patch";

const file = `export function getUser(session) {\n  return session.user.email;\n}\n`;

describe("applyEdits", () => {
  test("applies a unique search/replace and produces a diff", () => {
    const patched = applyEdits({ "src/a.ts": file }, [
      {
        path: "src/a.ts",
        search: "  return session.user.email;",
        replace: "  return session?.user?.email ?? null;",
      },
    ]);
    expect(patched[0]!.after).toContain("session?.user?.email");
    const diff = toUnifiedDiff(patched);
    expect(diff).toContain("--- a/src/a.ts");
    expect(diffStats(diff)).toEqual({ additions: 1, deletions: 1, files: 1 });
  });

  test("tolerates trailing whitespace drift", () => {
    const patched = applyEdits({ "a.ts": "x = 1;   \ny = 2;\n" }, [
      { path: "a.ts", search: "x = 1;\ny = 2;", replace: "x = 3;\ny = 4;" },
    ]);
    expect(patched[0]!.after).toBe("x = 3;\ny = 4;\n");
  });

  test("rejects ambiguous and missing search blocks", () => {
    expect(() =>
      applyEdits({ "a.ts": "a\na\n" }, [{ path: "a.ts", search: "a", replace: "b" }]),
    ).toThrow(PatchError);
    expect(() =>
      applyEdits({ "a.ts": "a\n" }, [{ path: "a.ts", search: "zzz", replace: "b" }]),
    ).toThrow(/not found/);
  });

  test("creates new files and blocks path traversal", () => {
    const [created] = applyEdits({}, [{ path: "src/new.ts", search: "", replace: "export {};\n" }]);
    expect(created!.before).toBeNull();
    expect(() => applyEdits({}, [{ path: "../etc/passwd", search: "", replace: "x" }])).toThrow(
      /outside/,
    );
  });
});
