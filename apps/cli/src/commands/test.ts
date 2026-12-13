import { extractErrors } from "@hotfix/shared/logs";
import { type ParsedArgs, str } from "../args";
import { HotfixClient } from "../client";
import { resolveConfig, urlProblem } from "../config";
import { c, fail, say } from "../ui";

const SAMPLE = `TypeError: Cannot read properties of undefined (reading 'email')
    at getUser (/app/src/lib/auth.ts:42:18)
    at async DashboardPage (/app/src/app/dashboard/page.tsx:12:16)`;

/** `hotfix test`: sends a sample error so you can watch the pipeline end to end. */
export async function test(args: ParsedArgs) {
  const cfg = resolveConfig({
    url: str(args.flags, "url"),
    key: str(args.flags, "key"),
    env: str(args.flags, "env"),
  });
  if (!cfg.url || !cfg.key) fail(`Missing config. Run ${c.cyan("npx hotfix-cli init")} first.`);
  const badUrl = urlProblem(cfg.url);
  if (badUrl) fail(badUrl);
  const [err] = extractErrors(SAMPLE);
  const res = await new HotfixClient(cfg.url, cfg.key)
    // The environment you chose (--env, HOTFIX_ENV or .hotfixrc), so a project that only accepts
    // "production" still takes the sample.
    .report(err!, {
      environment: cfg.chosenEnvironment ?? "test",
      command: "hotfix test",
    })
    .catch((e) => fail((e as Error).message));
  const inc = res.incidents[0];
  if (!inc) fail("The event was ignored by this project's filters");
  say(`sent a sample TypeError → ${c.bold(inc.shortId)} ${c.dim(inc.url)}`);
}
