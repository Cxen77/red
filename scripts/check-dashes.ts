/**
 * House style: Hotfix never shows an em dash or en dash, in UI copy, API messages, CLI output,
 * prompts or docs. Model output is cleaned at runtime (see plainDashes); this keeps the source
 * clean. Runs as part of `bun run lint`.
 */
import { $ } from "bun";

const DASH = new RegExp(`[${String.fromCodePoint(0x2013)}${String.fromCodePoint(0x2014)}]`);
const TEXT = /\.(tsx?|jsx?|mjs|cjs|css|md|mdx|json|ya?ml|html|txt|prisma)$/;

const files = (await $`git ls-files --cached --others --exclude-standard`.text())
  .split("\n")
  // AGENTS.md is written by `next dev` itself and never shown to anyone.
  .filter((f) => TEXT.test(f) && !f.includes("/generated/") && !f.endsWith("AGENTS.md"));

const hits: string[] = [];
for (const file of files) {
  const f = Bun.file(file);
  if (!(await f.exists())) continue;
  const lines = (await f.text()).split("\n");
  lines.forEach((line, i) => {
    if (DASH.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

if (hits.length) {
  console.error(
    `Found ${hits.length} em/en dash${hits.length === 1 ? "" : "es"}. Use a comma, colon, parentheses or a new sentence:\n`,
  );
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log(`No em or en dashes in ${files.length} files.`);
