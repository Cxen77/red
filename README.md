<div align="center">

<h1>Hotfix</h1>

<p><b>Prod breaks. A fix PR shows up.</b><br><br>
A self-hosted AI on-call engineer for application errors.<br>
It finds the cause in your code, proves it with a failing test, opens a pull request<br>
with the fix, waits for CI, and pings your phone with a Merge button.<br>
When it can't prove a fix, it tells you what it checked and what to look at next.</p>

<p>
<a href="#quick-start"><b>Quick start</b></a> &nbsp;·&nbsp;
<a href="#how-a-fix-happens">How a fix happens</a> &nbsp;·&nbsp;
<a href="#security">Security</a> &nbsp;·&nbsp;
<a href="#faq">FAQ</a>
</p>

<sub>Apache 2.0 licensed · runs on your server · bring your own model key</sub>

</div>

<br>

<img src="docs/readme/incident.webp" alt="A Hotfix incident page for a checkout crash on an empty cart, marked Recovered: fixed by PR #138 and confirmed after release e3f9a17 went live, with 0 errors on the new release across 1,204 requests watched for 60 minutes. Below it the root cause at 97% confidence, and the fix with its verification: the regression test failed 3 of 3 times before the fix and passed 3 of 3 with it, and CI passed" width="100%">

## What it is

Hotfix watches your production errors and traffic. When something breaks, it reads the stack trace, opens the files involved, looks at recent commits and the deploy that went out before the problem, and works out why it happened. Every claim in the diagnosis comes with evidence: a quote from your code, a commit or the error itself, checked against the real source before you see it.

When the fix is a code change, Hotfix writes a small patch and a regression test, and proves both in a sandbox: the test has to fail on the commit production was running, with the production error, and pass with the patch. Then it opens a pull request, waits for your CI and sends you the result on Telegram, Slack or Discord. You read it and tap **Merge**. Nothing merges without a person, and a merge only counts as recovery once a release with the fix runs without the error.

When Hotfix can't get that far (the failure doesn't reproduce, CI keeps failing, or the cause is outside the code), it opens no PR and sends one message with what broke, what it checked, why it stopped and what to check next.

It runs on your own server with the model you choose. Your code goes only to that model and, if you set one up, your sandbox. [What leaves your server](#what-leaves-your-server) lists everything.

## Contents

- [What it does](#what-it-does) · [How a fix happens](#how-a-fix-happens)
- **Set up:** [Quick start](#quick-start) · [Send it your errors](#send-it-your-errors) · [Notifications](#notifications)
- **Reference:** [How it fits together](#how-it-fits-together) · [What leaves your server](#what-leaves-your-server) · [Security](#security) · [Configuration](#configuration) · [Run from source](#run-from-source) · [FAQ](#faq)

## What it does

|                                |                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Catches every error**        | Vercel log drains, Sentry webhooks, a CLI wrapper, piped Docker logs or plain JSON. Stack traces from Node, Next.js, Bun, Python and Go. A 500 with nothing logged still counts.                                                                                                                                                               |
| **Groups the noise**           | 10,000 copies of one bug make one incident. A fixed bug that comes back reopens as a regression.                                                                                                                                                                                                                                               |
| **Watches every route**        | Counts all requests, not only failures, and flags a route when its error rate or p95 latency jumps compared with the same hour last week. _"5xx on /api/cart went from 1.4% to 24% after deploy abc1234."_                                                                                                                                     |
| **Shows its work**             | Each diagnosis lists its evidence, and Hotfix checks each piece against your repo. Unverified diagnoses are capped at 50% confidence and never open a PR on their own.                                                                                                                                                                         |
| **Writes small, safe patches** | Edits are applied to your real files and parsed before anything is pushed. Only files Hotfix read for the incident may change: the stack trace, the route's handler and the helpers it called. Lockfiles, CI, build config and `.env` files are off-limits.                                                                                    |
| **Proves the fix**             | With a sandbox (E2B or local Docker), the model's regression test must fail on the commit production ran, with the production error, 3 times out of 3, then pass with the patch 3 times out of 3. The test ships in the PR. No proof, no automatic PR.                                                                                         |
| **Waits for CI**               | No Merge button until your checks pass (a project setting allows "Merge without CI results" for repos without CI). If CI fails, Hotfix reads the failure and pushes one corrected patch. If that fails too, it hands the incident to a person.                                                                                                 |
| **Merges from your phone**     | Telegram and Slack messages have real buttons. Discord gets signed links. PagerDuty pages open on their own and close on confirmed recovery or when you close the incident. A failed delivery is retried for that destination only.                                                                                                            |
| **Checks the fix held**        | A merge isn't recovery. Hotfix waits for a release that contains the merge commit, then for an hour without the error, with traffic on the route if you send request metrics. If the error comes back on that release, it reopens the incident and tries again, knowing what didn't work. No new release, no confirmation: a person closes it. |
| **Hands off clearly**          | When it stops, you get one message: what broke, what it checked, why it stopped and the next thing to check, with links to the incident and any PR.                                                                                                                                                                                            |
| **Links problems to deploys**  | Send a `release` with your events and anything that starts within 30 minutes of a deploy is tied to that deploy's commits.                                                                                                                                                                                                                     |

## How a fix happens

```text
 Vercel drain ┐                                       ┌─ errors (with or without a stack trace)
 Sentry hook  ├─▶  group by fingerprint or route  ────┤
 CLI / Docker ┤                                       └─ error-rate spikes and slowdowns per route
 any HTTP     ┘                                                         │
                                                                        ▼
        root cause + checked evidence  ◀──  your code, recent commits, the deploy before it
                       │
                       ▼
        patch + regression test ─▶ sandbox: fails on prod's commit, passes with the patch
                       │                       (no proof: handoff, no PR)
                       ▼
        PR on hotfix/* ─▶ your CI ─▶ Telegram / Slack / Discord ─▶ release with the fix
                                       [✅ Merge] [🙈 Dismiss]      ─▶ recovery confirmed
```

1. **An error arrives** and joins its incident (or starts a new one).
2. **Hotfix gathers context:** the files from the stack trace (or the route's handler when there's no stack), the helpers they called, the data model, recent commits, the last change to each file and the deploy that came just before. A spike is read together with the errors on its route.
3. **Your model diagnoses it** and returns a root cause with evidence. Hotfix checks every quote and commit against the repo.
4. **If it's a code bug,** the model proposes edits and a regression test. Hotfix applies them, parses every changed file and rejects anything outside the rules. If it's not a code bug (a missing env var, a provider outage), you get steps to follow instead.
5. **Hotfix reproduces the failure** in a sandbox: the test fails on the commit production ran, then passes with the patch.
6. **A PR opens** on a `hotfix/*` branch with the test and the before and after results, and Hotfix waits for CI.
7. **You get a message** with the cause, the evidence count, the reproduction, the CI result and a Merge button.
8. **After the merge,** Hotfix confirms recovery once a release with the fix has run without the error.

<p align="center"><img src="docs/readme/fix.webp" alt="A verified fix ready to merge, with a Merge PR button: the regression test failed 3 of 3 times on commit a91f2c4 with the production error and passed 3 of 3 with the patch, CI passed on typecheck, test and build, and the one-line change to src/lib/auth.ts is shown as a diff" width="80%"><br><sub>The fix, as a PR, with the proof. Merge here, on GitHub, or from your phone.</sub></p>

With a sandbox configured (your [E2B](https://e2b.dev) key, or a local Docker container with `SANDBOX_RUNNER=docker`), Hotfix reproduces the failure before it opens a PR. The model writes a regression test from the stack trace and the event; Hotfix runs it inside your own test command, first on the revision production was running (it must fail with the production error, every time), then on your default branch without the patch if it has moved on since (it must still fail, or the bug is already fixed there), then with the patch (it must pass, every time). Without that proof the patch is labeled "Incident fix unverified" and no PR opens on its own. The commands are always the ones you typed in the project settings; the AI-written test and patch run only inside them, in an isolated sandbox with network access cut after install. Repos without CI also get these commands run against the PR.

## Quick start

You need Docker and a GitHub account. Hotfix runs as Postgres plus three containers.

```bash
git clone https://github.com/101xAnshu/hotfix && cd hotfix
cp .env.example .env
perl -pi -e "s/^ENCRYPTION_KEY=.*/ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env
perl -pi -e "s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .env

docker compose up -d --build
```

Open <http://localhost:3000>, then:

1. **Create the GitHub App.** Click **Create GitHub App**, then **Create** on the pre-filled GitHub page. Hotfix stores its credentials encrypted. The app signs you in and opens PRs with short-lived tokens, only on the repos you pick.
2. **Sign in with GitHub.** The first person to sign in owns the instance. Nobody else can sign up unless you set `ALLOW_SIGNUP=true`.
3. **Install the app** on the repos you want fixed (**Settings → GitHub & sandbox**).
4. **Pick a model** in **Settings → AI provider**: an Anthropic, OpenAI or OpenRouter key, or a local model through Ollama or LM Studio.
5. **Add a project** for a repo, open **Connect**, and send the test error.

That's it: the next real error gets a diagnosis. About five minutes.

> Vercel and Sentry have to reach your instance, so for those put it on a server or use a tunnel such as `cloudflared`. The CLI, the Docker pipe and Telegram buttons all work on localhost.

### On a server

A 2 GB VPS with Docker Compose 2.24.4 or newer is enough. Point a DNS A record at it, open TCP ports 80 and 443, and set these in `.env` before the first start:

```bash
DOMAIN=hotfix.example.com
APP_URL=https://hotfix.example.com
TRUST_PROXY=1
POSTGRES_PASSWORD=<openssl rand -hex 16>
```

Then start it with the server file, which adds Caddy for HTTPS and keeps every other port closed:

```bash
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build
```

For daily database backups, run `deploy/backup.sh` from cron. The script explains the options. Keep a copy of `.env` too: a backup can't be read without its `ENCRYPTION_KEY`.

## Send it your errors

Every project has its own ingest key. **Project → Connect** shows each URL ready to copy.

| Source           | Endpoint                           | Notes                                                                                        |
| ---------------- | ---------------------------------- | -------------------------------------------------------------------------------------------- |
| Vercel log drain | `POST /api/v1/ingest/<key>/vercel` | Optional `x-vercel-verify` token and signature check. Also feeds request counts and latency. |
| Sentry           | `POST /api/v1/ingest/<key>/sentry` | Internal integration webhook, optional signature check                                       |
| JSON             | `POST /api/v1/ingest/<key>/events` | One event or an array (fields below)                                                         |
| Raw logs         | `POST /api/v1/ingest/<key>/text`   | Any log text. Hotfix finds the stack traces.                                                 |
| CLI              | `npx hotfix-cli run -- <cmd>`      | Wraps a command and reports its crashes                                                      |

A JSON event needs only `message`. Add `stack`, `errorType`, `level`, `environment`, `release`, `service`, `url` or `context` when you have them. Send your deployed Git commit SHA as `release` so Hotfix can link errors to the deploy that introduced them. To track error rates and latency per route, also send `route`, `method`, `status` and `durationMs`. Requests that succeed are counted, not stored.

**The CLI**

```bash
npx hotfix-cli init --url https://hotfix.example.com --key hf_xxx   # writes a git-ignored .hotfixrc
npx hotfix-cli run -- npm run dev                                    # report crashes from any command
npx hotfix-cli run --fix-with claude -- npm run dev                  # and hand each one to Claude Code
docker logs -f api 2>&1 | npx hotfix-cli pipe --service api          # any log stream
npx hotfix-cli fix HF-012 --agent codex                              # hand an incident to Codex
```

## Notifications

| Channel       | What you get                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Telegram**  | A message per incident with the next step as a button: Open PR, Merge, Dismiss or Resolve. Works on localhost (Hotfix polls Telegram).                          |
| **Slack**     | The same buttons, through your own Slack app. Clicks are checked against your signing secret and a user allowlist.                                              |
| **Discord**   | The message plus signed links that open a confirm page.                                                                                                         |
| **PagerDuty** | Pages on-call for new errors. The page resolves when recovery is confirmed after a release with the fix goes live, or when someone closes the incident by hand. |
| **Webhook**   | A signed JSON POST to any URL.                                                                                                                                  |

## How it fits together

```text
your app      Vercel · Sentry · CLI · Docker logs · any HTTP
                │
                ▼  POST /api/v1/ingest/<key>/...
web  :3000    Next.js dashboard. Proxies /api/* to the API, so there's no CORS setup.
api  :4000    Express on Bun: ingest, incidents, settings, Slack and action endpoints
worker        jobs from a Postgres queue: diagnose, patch, open PR, watch CI,
              detect spikes, notify, verify fixes
postgres      everything Hotfix stores
                │
                ▼
              GitHub (your repos) · your model provider · your chat apps
```

- **The web app** (Next.js 16, shadcn/ui, TanStack Query) is the dashboard: incidents, evidence, diffs, CI status, route charts, a chat about each incident, and settings.
- **The API** (Bun and Express 5) takes in events, groups them, and serves the dashboard. It never runs code from your repo.
- **The worker** runs jobs from a Postgres queue (`FOR UPDATE SKIP LOCKED`, with retries). By default it runs inside the API process; `docker compose` runs it as its own container.
- **The CLI** is a single Node file for `npx`.

## What leaves your server

| What                                                                                                                                          | Where it goes                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| The files involved in an incident, its stack trace and recent commits, the data model, test helpers, and CI output when it fixes a failing PR | The model provider you chose. A local model keeps them on your machine.     |
| Patches                                                                                                                                       | Your repo, as a branch and a PR, through the GitHub App                     |
| Incident summaries and buttons                                                                                                                | The chat apps you connected                                                 |
| The repo at production's and the PR's commit, plus the regression test                                                                        | Your sandbox (E2B, or a local Docker container), only if you configured one |
| Version, platform and weekly counts, under a random install id                                                                                | Hotfix, once a day. Turn off with `HOTFIX_TELEMETRY_DISABLED=1`             |
| Anything else                                                                                                                                 | Nowhere                                                                     |

Model keys, GitHub App credentials and chat tokens are stored encrypted (AES-256-GCM) with your `ENCRYPTION_KEY`.

## Security

- **GitHub access is narrow.** The GitHub App sees only the repos you install it on, uses 1-hour tokens, writes only to `hotfix/*` branches, and has no permission to change GitHub Actions workflows. CI access is read-only. Branch protection still applies to every merge.
- **Patches are checked before they're pushed.** Every changed file is parsed. Edits to manifests, lockfiles, CI, Dockerfiles, build config and `.env*` are rejected. Patches that add network calls, process execution, env access or file writes wait for a person.
- **The model is not trusted.** Log lines, CI output and commit messages go into prompts marked as untrusted data, and the model's evidence is checked in code before it's shown.
- **People merge, not Hotfix.** Merge always takes a click. Signed action links expire after 7 days and open a confirm page, so loading a link never changes anything.
- **Sign-in is GitHub only.** No passwords. The first user owns the instance, and sign-ups are closed by default.
- **Ingest is per project.** Each project has its own key, which you can rotate. Vercel and Sentry signatures can be required.
- **Sandboxes get nothing secret.** The optional sandbox (E2B, or a local Docker container) receives only the repo archive, plus the patch and the model's regression test. It runs only the commands you typed. The test and patch are already in place while your install command runs; the network is cut after install, before anything else runs, and the sandbox is destroyed afterwards. The Docker sandbox runs as an unprivileged user with no capabilities.

Keep `ENCRYPTION_KEY` safe: without it the stored keys can't be read.

## Configuration

Most settings live in the app. These are for the server:

| Variable                    | Default                 | What it does                                                                                                   |
| --------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`              |                         | Postgres connection string                                                                                     |
| `ENCRYPTION_KEY`            |                         | **Required.** 32+ characters. Encrypts stored keys and tokens.                                                 |
| `SESSION_SECRET`            |                         | **Required.** 32+ characters. Signs sessions and action links.                                                 |
| `APP_URL`                   | `http://localhost:3000` | Public address, used in PRs, messages and GitHub callbacks                                                     |
| `ALLOW_SIGNUP`              | `false`                 | Let other GitHub users create their own workspaces                                                             |
| `GITHUB_APP_*`              |                         | Use an existing GitHub App: `_ID`, `_SLUG`, `_PRIVATE_KEY`, plus `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` |
| `TRUST_PROXY`               | `false`                 | For public instances, use an HTTPS reverse proxy that overwrites `X-Forwarded-For` and set `TRUST_PROXY=1`     |
| `RUN_WORKER_IN_PROCESS`     | `true`                  | Run jobs inside the API process                                                                                |
| `WORKER_CONCURRENCY`        | `2`                     | Jobs at once per worker                                                                                        |
| `FIX_GRACE_MINUTES`         | `10`                    | Errors without a `release` this soon after the fix's release went live are ignored while it rolls out          |
| `FIX_VERIFY_MINUTES`        | `60`                    | Quiet for this long after a release containing the fix went live confirms recovery                             |
| `FIX_VERIFY_MIN_REQUESTS`   | `10`                    | Requests the incident's route must get after that release before quiet counts (unused without request metrics) |
| `FIX_VERIFY_MAX_WAIT_HOURS` | `72`                    | How long Hotfix waits for that traffic before leaving the incident for a person to close                       |
| `SANDBOX_RUNNER`            | `e2b`                   | `docker` uses a local container instead of E2B. With Compose, also add `docker-compose.sandbox.yml`            |
| `SANDBOX_DOCKER_IMAGE`      | `node:22-bookworm`      | Image for the Docker sandbox. It needs `sh` and `tar`, plus whatever your install and test commands use        |
| `API_INTERNAL_URL`          | `http://localhost:4000` | Where the web app sends `/api/*`. Set at build time.                                                           |
| `LOG_LEVEL`                 | `info`                  | `debug`, `info`, `warn` or `error`                                                                             |
| `HOTFIX_TELEMETRY_DISABLED` |                         | `1` turns off the anonymous daily usage stats. `DO_NOT_TRACK=1` works too                                      |

## Run from source

You need [Bun](https://bun.sh) 1.4+ and Docker for Postgres.

```bash
bun install
cp .env.example .env                               # then set ENCRYPTION_KEY and SESSION_SECRET
docker compose -f docker-compose.dev.yml up -d     # Postgres on :5434
bun run db:migrate                                 # migrations and the Prisma client
bun run dev                                        # web on :3000, API on :4000
```

```bash
bun run typecheck      # every workspace
bun run test           # unit tests
bun run lint           # Biome (bun run format to fix)
bun run build          # production builds
SEED_EMAIL=you@example.com bun run db:seed   # demo data for your GitHub email
```

```text
apps/
  web/        the dashboard (Next.js 16), one folder per feature in src/modules
  api/        the API and the worker (Bun, Express 5), one folder per feature in src/modules:
              ingest, incidents, analysis, fixes, metrics, deploys, sandbox, notifications, ...
  cli/        the hotfix CLI
packages/
  db/         Prisma 7 schema, migrations and the demo seed
  shared/     schemas, types, log parsing, fingerprints, route and patch helpers
  tsconfig/   shared TypeScript config
```

## FAQ

<details>
<summary><b>Will it merge things on its own?</b></summary>
<br>
No. Hotfix opens pull requests and waits for CI. A person always presses Merge, and your branch protection rules still apply.
</details>

<details>
<summary><b>What if the diagnosis is wrong?</b></summary>
<br>
You'll usually see it: each claim shows its evidence, and anything Hotfix couldn't check against your code is marked. Diagnoses without verified evidence are capped at 50% confidence and don't open a PR on their own. Press <b>Re-analyze</b>, ask a question in the incident chat, or hand it to your coding agent with <b>Hand off</b>.
</details>

<details>
<summary><b>Which models work?</b></summary>
<br>
Anthropic, OpenAI, OpenRouter, and anything with an OpenAI-compatible API, including Ollama, LM Studio and vLLM. Strong coding models give the best fixes. With a local model and the Docker sandbox, your code never leaves your machines.
</details>

<details>
<summary><b>What does it cost?</b></summary>
<br>
Hotfix is free. You pay your model provider for the tokens it uses, and the dashboard shows how many each month. One diagnosis and patch is usually a few thousand tokens.
</details>

<details>
<summary><b>Do I need Vercel or Sentry?</b></summary>
<br>
No. Anything that can POST JSON works, and the CLI wraps any command or log stream. Vercel log drains also give Hotfix request counts and latency, which it needs for spike and slowdown alerts. Other sources can send the same numbers as JSON.
</details>

<details>
<summary><b>My repo has no CI. Can I still use it?</b></summary>
<br>
Yes. By default a project requires passing CI before merge, so turn off "Require passing CI before merge" in the project settings; the button then reads "Merge without CI results". To test PRs first, add your own install, build and test commands under the project's sandbox settings, and Hotfix runs them in the sandbox before it asks you to merge.
</details>

<details>
<summary><b>Something broke. Where do I report it?</b></summary>
<br>
Open an issue on <a href="https://github.com/101xAnshu/hotfix/issues/new/choose">GitHub</a>. The app has a <b>Report</b> button on server errors, failed incidents and the crash page, and <b>Report an issue</b> in the account menu; each fills in the version and the page, never your keys, names or repos. Remove anything private from logs before you paste them.
</details>

## Roadmap

- [ ] Vercel deploy webhooks, for exact deploy times and commits
- [ ] Model choice and a monthly token budget per project
- [ ] Source maps for minified browser stack traces
- [ ] GitLab and Bitbucket

## License

Apache 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
