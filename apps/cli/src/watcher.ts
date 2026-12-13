import { type DetectedError, ErrorDetector, fingerprint } from "@hotfix/shared/logs";

/**
 * Turns a stream of log lines into de-duplicated errors.
 * Flushes a pending stack trace after a short idle gap so tailing works.
 */
export class LogWatcher {
  private detector: ErrorDetector;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSeen = new Map<string, number>();

  constructor(
    private readonly onError: (err: DetectedError, fp: string) => void,
    private readonly opts: { dedupeMs?: number; idleMs?: number } = {},
  ) {
    this.detector = new ErrorDetector((err) => this.emit(err));
  }

  private emit(err: DetectedError) {
    const fp = fingerprint(err);
    const now = Date.now();
    const prev = this.lastSeen.get(fp);
    this.lastSeen.set(fp, now);
    if (prev && now - prev < (this.opts.dedupeMs ?? 60_000)) return;
    this.onError(err, fp);
  }

  feed(chunk: string) {
    for (const line of chunk.split(/\r?\n/)) {
      if (line.length > 0) this.detector.feed(line);
    }
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.detector.busy) {
      this.idleTimer = setTimeout(() => this.detector.flush(), this.opts.idleMs ?? 400);
    }
  }

  flush() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.detector.flush();
  }
}

/** Splits a byte stream into complete lines (keeps partial lines until the next chunk). */
export function lineSplitter(onLines: (text: string) => void) {
  let buffer = "";
  return {
    push(chunk: Buffer | string) {
      buffer += chunk.toString();
      const idx = buffer.lastIndexOf("\n");
      if (idx === -1) return;
      onLines(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 1);
    },
    end() {
      if (buffer) onLines(buffer);
      buffer = "";
    },
  };
}
