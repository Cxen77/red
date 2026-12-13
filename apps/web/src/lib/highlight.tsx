import { Fragment } from "react";

/**
 * Tiny line-based syntax highlighter for the languages IncidentLens shows most
 * (TS/JS/JSX, Python, Go, shell). Not a parser, just good-looking tokens.
 */
const KEYWORDS = new Set([
  // js/ts
  "import",
  "from",
  "export",
  "default",
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "await",
  "async",
  "new",
  "class",
  "extends",
  "type",
  "interface",
  "throw",
  "try",
  "catch",
  "finally",
  "switch",
  "case",
  "break",
  "continue",
  "typeof",
  "instanceof",
  "in",
  "of",
  "as",
  "null",
  "undefined",
  "true",
  "false",
  "this",
  "void",
  // python / go
  "def",
  "elif",
  "pass",
  "None",
  "True",
  "False",
  "lambda",
  "with",
  "raise",
  "except",
  "and",
  "or",
  "not",
  "is",
  "func",
  "package",
  "struct",
  "go",
  "defer",
  "nil",
  "range",
]);

type Kind = "kw" | "str" | "num" | "fn" | "type" | "tag" | "cmt" | "punct" | "plain";

const CLASS: Record<Kind, string> = {
  kw: "text-[#f283b6]",
  str: "text-mint",
  num: "text-warning",
  fn: "text-info",
  type: "text-[#b9a3ff]",
  tag: "text-[#b9a3ff]",
  cmt: "text-faint italic",
  punct: "text-muted-foreground",
  plain: "text-foreground/90",
};

const TOKEN =
  /(\/\/.*$|\/\*.*?\*\/|#(?!\[).*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(<\/?[A-Za-z][\w.]*)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)|([{}()[\];,.<>=+\-*/!?:&|]+)/g;

function tokenize(line: string, lang: string): { text: string; kind: Kind }[] {
  const out: { text: string; kind: Kind }[] = [];
  let last = 0;
  const isHashComment = lang === "py" || lang === "sh";
  // Block comments: a whole "/* … */" line, or a line inside a JSDoc block (" * foo", " */").
  if (lang !== "py" && lang !== "sh" && /^\s*(\/\*.*|\*(\s.*|\/)?|\*)$/.test(line)) {
    return [{ text: line, kind: "cmt" }];
  }
  for (const m of line.matchAll(TOKEN)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ text: line.slice(last, idx), kind: "plain" });
    const [whole, cmt, str, tag, num, ident, punct] = m;
    if (cmt !== undefined) {
      if (cmt.startsWith("#") && !isHashComment) out.push({ text: cmt, kind: "plain" });
      else out.push({ text: cmt, kind: "cmt" });
    } else if (str !== undefined) out.push({ text: str, kind: "str" });
    else if (tag !== undefined) out.push({ text: tag, kind: "tag" });
    else if (num !== undefined) out.push({ text: num, kind: "num" });
    else if (ident !== undefined) {
      const next = line.slice(idx + whole.length).trimStart()[0];
      if (KEYWORDS.has(ident)) out.push({ text: ident, kind: "kw" });
      else if (next === "(") out.push({ text: ident, kind: "fn" });
      else if (/^[A-Z]/.test(ident)) out.push({ text: ident, kind: "type" });
      else out.push({ text: ident, kind: "plain" });
    } else if (punct !== undefined) out.push({ text: punct, kind: "punct" });
    last = idx + whole.length;
  }
  if (last < line.length) out.push({ text: line.slice(last), kind: "plain" });
  return out;
}

export function languageFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts"].includes(ext)) return "ts";
  if (ext === "py") return "py";
  if (ext === "go") return "go";
  if (["sh", "bash", "zsh"].includes(ext)) return "sh";
  return "ts";
}

export function HighlightedLine({ text, lang = "ts" }: { text: string; lang?: string }) {
  return (
    <>
      {tokenize(text, lang).map((t, i) => (
        <Fragment key={i}>
          <span className={CLASS[t.kind]}>{t.text}</span>
        </Fragment>
      ))}
    </>
  );
}
