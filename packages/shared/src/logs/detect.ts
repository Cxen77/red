import type { EventLevel } from "../constants";
import type { StackFrame } from "../types";
import { parseFrameLine, parseStack } from "./stack";

export interface DetectedError {
  errorType: string | null;
  message: string;
  stack: string;
  frames: StackFrame[];
  level: EventLevel;
}

// Strip ANSI colors + common log prefixes ("2026-01-01T00:00:00Z ", "[api] ", "web-1  | ").
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape codes
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const PREFIX =
  /^(?:\S+\s+\|\s+)?(?:\[?\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?\]?\s+)?(?:\[[\w\s.:/-]{1,40}\]\s+)?/;

export function cleanLine(line: string): string {
  return line.replace(ANSI, "").replace(PREFIX, "").replace(/\s+$/, "");
}

// "TypeError: x is undefined", "Error [ERR_X]: msg", "PrismaClientKnownRequestError: msg",
// "Uncaught ReferenceError: x", "⨯ TypeError: ...", "ERROR  Error: ..."
const ERROR_HEAD =
  /^(?:.*?(?:⨯|✖|Uncaught|Unhandled(?:\s+Rejection)?|ERROR|FATAL|error)\s*:?\s+)?((?:[A-Z][\w$]*)?(?:Error|Exception|Rejection)(?:\s*\[[\w-]+\])?)\s*:\s*(.+)$/;
const ERROR_HEAD_NO_MSG = /^(?:.*?(?:⨯|✖)\s+)?((?:[A-Z][\w$]*)?(?:Error|Exception))\s*$/;
const PY_TRACEBACK = /^Traceback \(most recent call last\):\s*$/;
const PY_FINAL =
  /^([A-Za-z_][\w.]*(?:Error|Exception|Exit|Interrupt|Warning)|AssertionError|KeyError|StopIteration)(?::\s*(.*))?$/;
const GO_PANIC = /^panic:\s*(.+)$/;
const FATAL_HINT = /\b(fatal|panic|uncaught|unhandled|crash(ed)?|segfault)\b/i;

type State =
  | { kind: "idle" }
  | {
      kind: "js";
      head: string[];
      errorType: string | null;
      message: string;
      frames: string[];
      fatal: boolean;
    }
  | { kind: "py"; lines: string[] }
  | { kind: "go"; message: string; lines: string[] };

/**
 * Streaming error detector. Feed it log lines; it emits one DetectedError per
 * stack trace / traceback / panic it recognizes. Call `flush()` at the end of
 * input (or after an idle timeout when tailing a process).
 */
export class ErrorDetector {
  private state: State = { kind: "idle" };
  private emitted: DetectedError[] = [];

  constructor(private readonly onError?: (err: DetectedError) => void) {}

  feed(rawLine: string): void {
    const line = cleanLine(rawLine);
    const s = this.state;

    if (s.kind === "js") {
      // "at Array.map (<anonymous>)" has no file to parse but is still part of the trace.
      if (parseFrameLine(line) || /^\s+at\s+.*(?:<anonymous>|\(native\))\)?\s*$/.test(line)) {
        s.frames.push(line);
        return;
      }
      // Multi-line messages: keep collecting until frames start (cap at a few lines).
      if (
        s.frames.length === 0 &&
        /^\s+\S/.test(line) &&
        s.head.length < 6 &&
        !ERROR_HEAD.test(line)
      ) {
        s.head.push(line);
        return;
      }
      // Node prints `{ code: 'X', ... }` / "[cause]: ..." after frames; swallow indented continuation.
      if (s.frames.length > 0 && /^\s+(\[cause\]|\w+:|}|\{)/.test(line)) {
        s.frames.push(line);
        return;
      }
      this.finishJs();
      this.feed(rawLine);
      return;
    }

    if (s.kind === "py") {
      s.lines.push(line);
      if (!line.startsWith(" ") && PY_FINAL.test(line.trim())) this.finishPy();
      else if (s.lines.length > 400) this.finishPy();
      return;
    }

    if (s.kind === "go") {
      if (line.trim() === "" && s.lines.length > 2) {
        this.finishGo();
        return;
      }
      s.lines.push(line);
      if (s.lines.length > 400) this.finishGo();
      return;
    }

    // idle
    if (PY_TRACEBACK.test(line)) {
      this.state = { kind: "py", lines: [line] };
      return;
    }
    const go = GO_PANIC.exec(line);
    if (go) {
      this.state = { kind: "go", message: go[1]!, lines: [line] };
      return;
    }
    const head = ERROR_HEAD.exec(line) ?? ERROR_HEAD_NO_MSG.exec(line);
    if (head) {
      this.state = {
        kind: "js",
        head: [line],
        errorType: head[1]!.replace(/\s*\[.*\]$/, ""),
        message: (head[2] ?? "").trim(),
        frames: [],
        fatal: FATAL_HINT.test(line),
      };
    }
  }

  flush(): DetectedError[] {
    const s = this.state;
    if (s.kind === "js") this.finishJs();
    else if (s.kind === "py") this.finishPy();
    else if (s.kind === "go") this.finishGo();
    const out = this.emitted;
    this.emitted = [];
    return out;
  }

  get busy(): boolean {
    return this.state.kind !== "idle";
  }

  private emit(err: DetectedError) {
    this.state = { kind: "idle" };
    this.emitted.push(err);
    this.onError?.(err);
  }

  private finishJs() {
    const s = this.state;
    if (s.kind !== "js") return;
    // A lone "Error: something" line without frames is still worth reporting,
    // but require at least a message to avoid matching prose like "Error handling enabled".
    if (s.frames.length === 0 && (!s.message || s.message.length < 3)) {
      this.state = { kind: "idle" };
      return;
    }
    const extra = s.head.slice(1).join("\n");
    const message = [s.message, extra].filter(Boolean).join("\n").trim() || s.errorType || "Error";
    const stack = [...s.head, ...s.frames].join("\n");
    this.emit({
      errorType: s.errorType,
      message,
      stack,
      frames: parseStack(stack),
      level: s.fatal ? "fatal" : "error",
    });
  }

  private finishPy() {
    const s = this.state;
    if (s.kind !== "py") return;
    const last = [...s.lines].reverse().find((l) => l.trim() && !l.startsWith(" "));
    const m = last ? PY_FINAL.exec(last.trim()) : null;
    const stack = s.lines.join("\n");
    this.emit({
      errorType: m?.[1] ?? "Exception",
      message: (m?.[2] ?? last ?? "Python exception").trim(),
      stack,
      frames: parseStack(stack),
      level: "error",
    });
  }

  private finishGo() {
    const s = this.state;
    if (s.kind !== "go") return;
    const stack = s.lines.join("\n");
    this.emit({
      errorType: "panic",
      message: s.message,
      stack,
      frames: parseStack(stack),
      level: "fatal",
    });
  }
}

/** Extract every error from a blob of text logs. */
export function extractErrors(text: string): DetectedError[] {
  const detector = new ErrorDetector();
  for (const line of text.split(/\r?\n/)) detector.feed(line);
  return detector.flush();
}
