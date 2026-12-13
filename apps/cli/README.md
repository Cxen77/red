# hotfix-cli

Catch crashes from any command, report them to your [Hotfix](https://usehotfix.com)
instance, and optionally let your own coding agent fix them on the spot.

```bash
npx hotfix-cli init --url https://usehotfix.com --key hf_xxx
npx hotfix-cli run -- npm run dev
```

Use `--url https://usehotfix.com` for the hosted service, or your own server's address if you
run Hotfix yourself. The ingest key is on the project's Connect tab.

Use it often? `npm i -g hotfix-cli` and the commands below work as plain `hotfix …`.

## Commands

| Command                                                 | Description                                                                   |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `hotfix init [--url] [--key] [--env]`                   | Verify the ingest key and save a git-ignored `.hotfixrc`                      |
| `hotfix run [options] -- <command>`                     | Run a command with output passed through unchanged; detect and report crashes |
| `<logs> \| hotfix pipe [--service] [--quiet]`           | Report errors from any log stream (docker, kubectl, journalctl, files)        |
| `hotfix test`                                           | Send a sample error to check the pipeline                                     |
| `hotfix fix [HF-012] [--agent claude\|codex] [--print]` | Hand an incident's brief to your coding agent, or print it                    |

## Options

- `--fix-with claude|codex`: hand each new crash to Claude Code (`claude -p`, edits only) or Codex (`codex exec --sandbox workspace-write`). Uses your own install and subscription. Fixes run one at a time.
- `--no-report`: detect locally without sending anything.
- `--env <name>`: environment label (default `development`).
- `--release <sha>`: the commit the process runs. Defaults to `HOTFIX_RELEASE`, your platform's commit variable, or the git HEAD of a clean checkout (for `pipe`, only `--release` or `HOTFIX_RELEASE`).
- `--url`, `--key`: override `.hotfixrc` and the `HOTFIX_URL` / `HOTFIX_KEY` environment variables. `HOTFIX_ENV` sets the environment label.

Config is resolved in this order: flags → env vars → nearest `.hotfixrc` → `~/.hotfixrc`.

Stack traces from Node, Next.js, Bun, Python and Go are detected, including colored output and
`docker compose`-style prefixes. Repeated crashes are de-duplicated for 60 seconds.
