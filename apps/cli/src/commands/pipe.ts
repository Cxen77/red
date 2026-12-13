import { type ParsedArgs, str } from "../args";
import { HotfixClient } from "../client";
import { resolveConfig, urlProblem } from "../config";
import { c, fail, say, warn } from "../ui";
import { LogWatcher, lineSplitter } from "../watcher";

/** `docker logs -f api | hotfix pipe`: passes input through and reports errors it sees. */
export async function pipe(args: ParsedArgs) {
  // The logs come from another process, so this shell's git checkout says nothing about them.
  const cfg = resolveConfig(
    {
      url: str(args.flags, "url"),
      key: str(args.flags, "key"),
      env: str(args.flags, "env"),
      release: str(args.flags, "release"),
    },
    process.cwd(),
    { localRelease: false },
  );
  if (!cfg.url || !cfg.key)
    fail(`Missing config. Run ${c.cyan("npx hotfix-cli init")} or pass --url and --key.`);
  const badUrl = urlProblem(cfg.url);
  if (badUrl) fail(badUrl);
  if (process.stdin.isTTY)
    fail("Pipe logs into this command, e.g. docker logs -f api 2>&1 | npx hotfix-cli pipe");

  const client = new HotfixClient(cfg.url, cfg.key);
  const quiet = args.flags.quiet === true;
  const pending = new Set<Promise<void>>();

  const watcher = new LogWatcher((err) => {
    const p = client
      .report(err, {
        environment: cfg.environment,
        service: str(args.flags, "service"),
        release: cfg.release,
      })
      .then((res) => {
        const inc = res.incidents[0];
        if (inc)
          say(
            `${err.errorType ?? "error"} → ${c.bold(inc.shortId)}${inc.isNew ? c.mint(" (new)") : ""} ${c.dim(inc.url)}`,
          );
      })
      .catch((e) => warn(`couldn't report: ${(e as Error).message}`))
      .finally(() => pending.delete(p));
    pending.add(p);
  });

  const lines = lineSplitter((text) => watcher.feed(text));
  process.stdin.on("data", (chunk: Buffer) => {
    if (!quiet) process.stdout.write(chunk);
    lines.push(chunk);
  });
  await new Promise<void>((resolve) => process.stdin.on("end", () => resolve()));
  lines.end();
  watcher.flush();
  await Promise.all(pending);
}
