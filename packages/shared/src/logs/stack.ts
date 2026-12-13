import type { StackFrame } from "../types";
import { normalizeFramePath } from "./paths";

// V8 / Node / Bun:  "    at fn (file:line:col)"  |  "    at file:line:col"  |  "    at async fn (file:line:col)"
const V8_FRAME = /^\s*at\s+(?:(?:async\s+)?(.+?)\s+\()?(.+?):(\d+)(?::(\d+))?\)?\s*$/;
// Firefox / Safari: "fn@file:line:col"
const GECKO_FRAME = /^\s*(.*?)@(.+?):(\d+)(?::(\d+))?\s*$/;
// Python: '  File "path", line N, in fn'
const PY_FRAME = /^\s*File "(.+?)", line (\d+)(?:, in (.+))?\s*$/;
// Go: "\t/path/file.go:123 +0x1d"
const GO_FRAME = /^\s+(\/?[\w./@-]+\.go):(\d+)(?:\s+\+0x[0-9a-f]+)?\s*$/;

const NOT_IN_APP = [
  /node_modules/,
  /^node:/,
  /^internal\//,
  /\(internal\//,
  /<anonymous>/,
  /^native$/,
  /\/\.next\/server\/chunks\//,
  /\/\.next\/server\/webpack-runtime/,
  /site-packages\//,
  /dist-packages\//,
  /\/lib\/python\d/,
  /\/usr\/local\/go\/src\//,
  /\/go\/pkg\/mod\//,
  /^bun:/,
];

export function isInApp(file: string): boolean {
  return !NOT_IN_APP.some((re) => re.test(file));
}

export function parseFrameLine(line: string, prevLine?: string): StackFrame | null {
  let m = V8_FRAME.exec(line);
  if (m) {
    const file = m[2]!.trim();
    if (!file || file === "native" || (!m[4] && /^\d+$/.test(file))) return null;
    return {
      fn: m[1]?.trim() || undefined,
      file,
      line: Number(m[3]),
      column: m[4] ? Number(m[4]) : undefined,
      inApp: isInApp(file),
    };
  }
  m = PY_FRAME.exec(line);
  if (m) {
    const file = m[1]!;
    return { file, line: Number(m[2]), fn: m[3]?.trim(), inApp: isInApp(file) };
  }
  m = GO_FRAME.exec(line);
  if (m) {
    const file = m[1]!;
    const fn = prevLine?.trim().replace(/\(.*\)$/, "") || undefined;
    return { file, line: Number(m[2]), fn, inApp: isInApp(file) };
  }
  m = GECKO_FRAME.exec(line);
  if (m && /[/\\]/.test(m[2]!)) {
    const file = m[2]!;
    return {
      fn: m[1] || undefined,
      file,
      line: Number(m[3]),
      column: m[4] ? Number(m[4]) : undefined,
      inApp: isInApp(file),
    };
  }
  return null;
}

/** Parse every recognizable frame in a stack trace. Most recent call first (Python is reversed). */
export function parseStack(stack: string): StackFrame[] {
  const lines = stack.split(/\r?\n/);
  const frames: StackFrame[] = [];
  const isPython = lines.some((l) => l.startsWith("Traceback (most recent call last)"));
  for (let i = 0; i < lines.length; i++) {
    const frame = parseFrameLine(lines[i]!, lines[i - 1]);
    if (frame) frames.push(frame);
  }
  return isPython ? frames.reverse() : frames;
}

/** The frame most likely to be "your code": first in-app frame, else first frame. */
/**
 * Source locations written into an error's message, like Prisma's "Invalid `x()` invocation
 * in /app/src/orders.ts:19:22". When every stack frame is inside a library, that's the only
 * pointer to the application code.
 */
export function framesFromMessage(message: string): StackFrame[] {
  const frames: StackFrame[] = [];
  for (const m of message.matchAll(
    /((?:[A-Za-z]:)?(?:\/[\w.@+-]+)+\.(?:[cm]?[jt]sx?|py|go|rb)):(\d+)(?::(\d+))?/g,
  )) {
    const file = m[1]!;
    if (!isInApp(file)) continue;
    frames.push({ file, line: Number(m[2]), column: m[3] ? Number(m[3]) : undefined, inApp: true });
  }
  return frames;
}

export function topFrame(frames: StackFrame[]): StackFrame | undefined {
  return frames.find((f) => f.inApp) ?? frames[0];
}

export function formatCulprit(frame: StackFrame | undefined): string | null {
  if (!frame) return null;
  const file = normalizeFramePath(frame.file);
  return `${frame.fn ? `${frame.fn} ` : ""}(${file}${frame.line ? `:${frame.line}` : ""})`;
}
