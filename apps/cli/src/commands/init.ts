import { createInterface } from "node:readline/promises";
import { type ParsedArgs, str } from "../args";
import { HotfixClient } from "../client";
import { RC_FILE, resolveConfig, urlProblem, writeRc } from "../config";
import { c, fail, say } from "../ui";

async function ask(question: string, fallback?: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await rl.question(
    `${c.mint("?")} ${question}${fallback ? c.dim(` (${fallback})`) : ""} `,
  );
  rl.close();
  return answer.trim() || fallback || "";
}

export async function init(args: ParsedArgs) {
  const current = resolveConfig({ url: str(args.flags, "url"), key: str(args.flags, "key") });
  const interactive = process.stdin.isTTY;
  const url = (
    str(args.flags, "url") ??
    (interactive ? await ask("Hotfix URL", current.url || "https://usehotfix.com") : current.url)
  ).replace(/\/+$/, "");
  const key =
    str(args.flags, "key") ??
    (interactive
      ? await ask("Ingest key (Project → Connect)", current.key || undefined)
      : current.key);
  const environment = str(args.flags, "env") ?? "development";
  if (!url || !key) fail("Both --url and --key are required");
  const badUrl = urlProblem(url);
  if (badUrl) fail(badUrl);

  let project: { name: string; repo: string };
  try {
    project = await new HotfixClient(url, key).verify();
  } catch (err) {
    fail(`Couldn't verify: ${(err as Error).message}`);
  }
  const { path, ignored } = writeRc(process.cwd(), { url, key, environment });
  say(`connected to ${c.bold(project.name)} ${c.dim(`(${project.repo})`)}`);
  say(`saved ${c.dim(path)}${ignored ? c.dim(` (${RC_FILE} is git-ignored)`) : ""}`);
  if (!ignored)
    say(
      `Warning: keep ${RC_FILE} out of version control. Add it to .gitignore and ensure it is untracked.`,
    );
  say(`next: ${c.cyan("npx hotfix-cli run -- npm run dev")}`);
}
