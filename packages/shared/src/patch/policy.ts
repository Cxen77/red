/**
 * Guard rails for model-written patches.
 *
 * Log lines and stack traces can contain attacker-controlled text (request bodies, user input
 * echoed in error messages). A prompt-injected model could try to slip a payload into a PR, and
 * CI runs on PR branches with the repository's secrets, before anyone reviews or merges. So:
 *
 * 1. Only files the model was shown (the ones in the stack trace) may be edited. No new files.
 * 2. Files that control builds, dependencies, CI or secrets are never edited automatically.
 * 3. Patches stay small.
 * 4. Additions that look like exfiltration or code execution hold the PR for human review.
 */

export const MAX_CHANGED_LINES = 60;

/** Paths Hotfix never edits automatically (matched against the repo-relative path). */
const PROTECTED: { pattern: RegExp; reason: string }[] = [
  { pattern: /(^|\/)\.github\//, reason: "GitHub workflows and repo config" },
  {
    pattern:
      /(^|\/)(\.gitlab-ci\.yml|\.circleci\/|Jenkinsfile|azure-pipelines\.yml|\.buildkite\/|\.drone\.yml|bitbucket-pipelines\.yml)/,
    reason: "CI configuration",
  },
  { pattern: /(^|\/)\.husky\//, reason: "git hooks" },
  {
    pattern:
      /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|pnpm-workspace\.yaml|bun\.lockb?|bunfig\.toml|\.npmrc|\.yarnrc(\.yml)?|deno\.jsonc?|deno\.lock)$/,
    reason: "dependency manifests and lockfiles",
  },
  {
    pattern:
      /(^|\/)(requirements[^/]*\.txt|pyproject\.toml|setup\.py|setup\.cfg|Pipfile(\.lock)?|poetry\.lock|uv\.lock|go\.mod|go\.sum|Cargo\.toml|Cargo\.lock|Gemfile(\.lock)?|composer\.(json|lock)|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?)$/,
    reason: "dependency manifests and lockfiles",
  },
  {
    pattern:
      /(^|\/)(Dockerfile[^/]*|[^/]*\.dockerfile|docker-compose[^/]*\.ya?ml|compose\.ya?ml|Makefile|Procfile)$/i,
    reason: "build and container configuration",
  },
  { pattern: /(^|\/)\.env(\.|$)/, reason: "environment files" },
  { pattern: /\.(sh|bash|zsh|ps1|bat|cmd)$/i, reason: "shell scripts" },
  { pattern: /\.(pem|key|p12|pfx|crt|cer)$/i, reason: "keys and certificates" },
  {
    pattern: /(^|\/)[^/]*\.config\.(js|cjs|mjs|ts|cts|mts)$/,
    reason: "build tool configuration (runs during builds and tests)",
  },
  {
    pattern:
      /(^|\/)(vercel\.json|netlify\.toml|fly\.toml|railway\.(json|toml)|render\.yaml|app\.yaml|serverless\.ya?ml)$/,
    reason: "deployment configuration",
  },
  {
    pattern: /(^|\/)(\.gitmodules|\.gitattributes|CODEOWNERS|\.devcontainer\/|\.vscode\/)/,
    reason: "repository tooling",
  },
];

export function protectedPathReason(path: string): string | null {
  for (const p of PROTECTED) if (p.pattern.test(path)) return p.reason;
  return null;
}

/**
 * Why an edit to `path` is not allowed, or null when it is.
 * `allowedPaths` are the files the model was shown.
 */
export function editPolicyViolation(path: string, allowedPaths: Iterable<string>): string | null {
  if (path.includes("..") || path.startsWith("/") || path.includes("\0"))
    return `Refusing to edit a path outside the repository: ${path}`;
  const reason = protectedPathReason(path);
  if (reason) return `${path} is protected (${reason}); Hotfix never edits it automatically`;
  if (![...allowedPaths].includes(path))
    return `${path} was not part of the stack trace; only the files shown may be edited`;
  return null;
}

/** Changed (added + removed) line count of a unified diff. */
export function changedLines(diff: string): number {
  let n = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+") || line.startsWith("-")) n++;
  }
  return n;
}

const SUSPICIOUS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\bhttps?:\/\/|\bwss?:\/\//i, reason: "adds a URL" },
  {
    pattern:
      /\b(fetch|axios|XMLHttpRequest|WebSocket|http\.request|https\.request|got|undici|requests\.(get|post)|urllib|net\.connect|dgram)\b\s*[.(]/,
    reason: "adds a network call",
  },
  {
    pattern:
      /\b(child_process|exec(Sync)?|spawn(Sync)?|execFile|Bun\.spawn|Deno\.Command|subprocess|os\.system|popen)\b/,
    reason: "runs a process",
  },
  { pattern: /\beval\s*\(|new\s+Function\s*\(|\bvm\.run/, reason: "evaluates code dynamically" },
  {
    pattern: /process\.env|Deno\.env|os\.environ|import\.meta\.env|Bun\.env/,
    reason: "reads environment variables",
  },
  {
    pattern: /\b(readFileSync|writeFileSync|fs\.promises|createWriteStream|unlink(Sync)?|rmSync)\b/,
    reason: "touches the filesystem",
  },
  {
    pattern: /\b(atob|btoa|Buffer\.from\([^)]*base64)|[A-Za-z0-9+/]{120,}={0,2}/,
    reason: "adds encoded data",
  },
];

/** Reasons a diff should be held for human review instead of becoming a PR automatically. */
export function suspiciousAdditions(diff: string): string[] {
  const added = diff
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1))
    .join("\n");
  const reasons = new Set<string>();
  for (const s of SUSPICIOUS) if (s.pattern.test(added)) reasons.add(s.reason);
  return [...reasons];
}
