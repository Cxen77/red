import { createHash } from "node:crypto";
import type { StackFrame } from "../types";
import { normalizeFramePath } from "./paths";
import { topFrame } from "./stack";

/**
 * Normalize an error message so that the "same" error groups together even when
 * it embeds ids, numbers, paths, urls or quoted values.
 */
export function normalizeMessage(message: string): string {
  return (
    messageKey(message)
      .replace(/(?:[A-Za-z]:)?(?:\/[\w.@+-]+)+\.(?:[cm]?[jt]sx?|py|go|rb)(?::\d+){0,2}/g, "<path>")
      .replace(/https?:\/\/[^\s'"`]+/g, "<url>")
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<email>")
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
      .replace(/\b\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?\b/g, "<date>")
      .replace(/\b(?:c[a-z0-9]{24}|[0-9a-f]{24}|[0-9a-f]{32,64})\b/gi, "<id>")
      .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
      // Prefixed ids such as req_7a9b2c3d or ord_9912ab, and Vercel request ids (iad1::k8j2p-...).
      .replace(/\b[a-z]{2,10}_(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{6,}\b/g, "<id>")
      .replace(/\b[a-z]{3}\d::[\w-]+/gi, "<id>")
      .replace(/(['"`])(?:(?!\1).){1,200}\1/g, "<str>")
      .replace(/\b\d+(?:\.\d+)?\b/g, "<n>")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300)
  );
}

/** Code excerpts and file locations that some errors (Prisma) print between their lines. */
const EXCERPT = /^\s*(?:→\s*)?\d+\s|^\s*(?:[A-Za-z]:)?\/\S+:\d+:\d+\s*$/;

/**
 * The lines that say what went wrong. Usually the first non-empty line. When that line only
 * introduces the error ("Invalid `prisma.order.create()` invocation in"), the last line says
 * what actually happened, so both count.
 */
export function messageKey(message: string): string {
  // The first line is always kept: "500 on POST /api/x" looks like an excerpt but is the message.
  const all = message.split("\n").map((l) => l.trim());
  const head = all.findIndex(Boolean);
  const lines = all.filter((l, i) => l && (i === head || !EXCERPT.test(l)));
  const first = lines[0] ?? "";
  const last = lines.at(-1) ?? "";
  const introOnly = /(?:\bin|:)$/.test(first) && last !== first;
  return introOnly ? `${first} ${last}` : first;
}

export interface FingerprintInput {
  errorType?: string | null;
  message: string;
  frames: StackFrame[];
  /** Normalized route ("/users/:id"); groups errors that have no stack trace. */
  route?: string | null;
}

/** Stable 16-hex fingerprint for grouping events into incidents. */
export function fingerprint(input: FingerprintInput): string {
  const frame = topFrame(input.frames);
  // Without a stack trace, the same message on the same endpoint is the same problem.
  const location = frame
    ? `${normalizeFramePath(frame.file)}:${frame.fn ?? ""}`
    : input.route
      ? `route:${input.route}`
      : "";
  const key = [input.errorType ?? "", normalizeMessage(input.message), location].join("|");
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}
