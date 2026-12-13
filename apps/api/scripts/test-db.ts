import { resolve } from "node:path";
import { testDatabaseUrl } from "../test/db/test-url";

const root = resolve(import.meta.dir, "../../..");
let target = process.env.TEST_DATABASE_URL;
if (!target) {
  if (!process.env.DATABASE_URL) process.loadEnvFile(resolve(root, ".env"));
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = "/hotfix_test";
  target = url.href;
}
const url = testDatabaseUrl(target);
const env = { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url };
// Prisma migrate deploy creates the database when it does not exist.
for (const [cwd, cmd] of [
  [root, ["bun", "run", "--cwd", "packages/db", "migrate:deploy"]],
  [resolve(root, "apps/api"), ["bun", "test", "test/db"]],
] as const) {
  const code = await Bun.spawn([...cmd], { cwd, env, stdout: "inherit", stderr: "inherit" }).exited;
  if (code) process.exit(code);
}
