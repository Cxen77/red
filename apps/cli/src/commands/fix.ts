import { agentInstalled, isAgentName, runAgentFix } from "../agents";
import { type ParsedArgs, str } from "../args";
import { HotfixClient } from "../client";
import { resolveConfig, urlProblem } from "../config";
import { c, fail, say } from "../ui";

/**
 * `hotfix fix HF-012 [--agent claude|codex] [--print]`
 * Pulls the incident's brief (diagnosis, stack, proposed diff) and hands it to your own coding
 * agent in this checkout. `--print` just prints it (pipe it into Cursor or anything else).
 */
export async function fix(args: ParsedArgs) {
  const ref = args.positionals[0] ?? "latest";
  const cfg = resolveConfig({ url: str(args.flags, "url"), key: str(args.flags, "key") });
  if (!cfg.url || !cfg.key) fail(`Missing config. Run ${c.cyan("npx hotfix-cli init")} first.`);
  const badUrl = urlProblem(cfg.url);
  if (badUrl) fail(badUrl);

  const { shortId, prompt } = await new HotfixClient(cfg.url, cfg.key)
    .agentPrompt(ref)
    .catch((e) => fail((e as Error).message));

  if (args.flags.print) {
    process.stdout.write(`${prompt}\n`);
    return;
  }
  const agent = str(args.flags, "agent") ?? (agentInstalled("claude") ? "claude" : "codex");
  if (!isAgentName(agent)) fail(`--agent must be claude or codex`);
  if (!agentInstalled(agent))
    fail(`${agent} isn't installed. Use --print and paste the brief into your agent instead.`);
  say(`handing ${c.bold(shortId)} to your agent in ${c.dim(process.cwd())}`);
  process.exitCode = await runAgentFix(agent, prompt);
}
