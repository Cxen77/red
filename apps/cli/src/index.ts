#!/usr/bin/env node
import { version } from "../package.json" with { type: "json" };
import { parseArgs } from "./args";
import { fix } from "./commands/fix";
import { init } from "./commands/init";
import { pipe } from "./commands/pipe";
import { run } from "./commands/run";
import { test } from "./commands/test";
import { c, fail } from "./ui";

const HELP = `
${c.mint("hotfix")}: catch crashes, report them, let your coding agent fix them

${c.bold("Usage")}
  hotfix init [--url <url>] [--key <key>] [--env <name>]   save config to .hotfixrc
  hotfix run [options] -- <command>                        wrap a command (dev server, worker, tests)
  <logs> | hotfix pipe [--service <name>] [--quiet]        report errors from any log stream
  hotfix test                                              send a sample error
  hotfix fix [HF-012|latest] [--agent claude|codex]        hand an incident to your coding agent
  hotfix fix HF-012 --print                                print the brief (paste into Cursor etc.)

${c.bold("Options")}
  --fix-with claude|codex   hand each new crash to Claude Code or Codex (uses your own subscription)
  --no-report               detect locally only, don't send to Hotfix
  --env <name>              environment label (default: development)
  --release <sha>           commit the process runs (default: HOTFIX_RELEASE, your platform's
                            commit variable, or git HEAD of a clean checkout; for pipe only
                            --release or HOTFIX_RELEASE)
  --url, --key              override .hotfixrc / HOTFIX_URL / HOTFIX_KEY

${c.bold("Examples")}
  npx hotfix-cli run -- npm run dev
  npx hotfix-cli run --fix-with claude -- bun --watch src/index.ts
  docker logs -f api 2>&1 | npx hotfix-cli pipe --service api
`;

async function main() {
  const args = parseArgs(process.argv.slice(2), ["no-report", "quiet", "help", "version", "print"]);
  if (args.flags.version || args.flags.v) return console.log(version);
  if (args.flags.help || args.flags.h || !args.command) return console.log(HELP);

  switch (args.command) {
    case "init":
      return init(args);
    case "run":
      return run(args);
    case "pipe":
      return pipe(args);
    case "test":
      return test(args);
    case "fix":
      return fix(args);
    default:
      fail(`Unknown command "${args.command}". Run hotfix --help`);
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
