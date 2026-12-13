type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const COLORS: Record<Level, string> = {
  debug: "\x1b[90m",
  info: "\x1b[36m",
  warn: "\x1b[33m",
  error: "\x1b[31m",
};

const minLevel = (process.env.LOG_LEVEL as Level | undefined) ?? "info";
const json = process.env.NODE_ENV === "production";

function serialize(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    out[k] = v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v;
  }
  return out;
}

function log(level: Level, msg: string, meta: Record<string, unknown> = {}) {
  if (ORDER[level] < ORDER[minLevel]) return;
  const data = serialize(meta);
  if (json) {
    console[level === "debug" ? "log" : level](
      JSON.stringify({ t: new Date().toISOString(), level, msg, ...data }),
    );
    return;
  }
  const extras = Object.keys(data).length ? ` ${JSON.stringify(data)}` : "";
  console[level === "debug" ? "log" : level](
    `${COLORS[level]}${level.padEnd(5)}\x1b[0m ${msg}${extras}`,
  );
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => log("debug", msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => log("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => log("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => log("error", msg, meta),
};
