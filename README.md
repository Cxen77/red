<div align="center">

# IncidentLens

**Production errors, investigated & fixed with proof.**

An evidence-verified AI on-call engineer for application errors.  
It finds the root cause in your code, proves it with a failing regression test, opens a pull request with the fix, waits for CI, and sends you a one-tap **Merge** button.

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4-FBF0DF?style=for-the-badge&logo=bun&logoColor=black)](https://bun.sh/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-PostgreSQL-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io/)

**Live Web App:** [incidentlens-blond.vercel.app](https://incidentlens-blond.vercel.app/)

</div>

---

## Overview

When production breaks, **IncidentLens** watches your errors and route traffic, reads the stack trace, inspects the involved source files and recent deploys, and verifies every claim against your real repository before you see it.

- **Catches Every Error:** Supports Vercel log drains, Sentry webhooks, CLI wrappers, piped Docker logs, and HTTP JSON events across Node, Next.js, Bun, Python, and Go.
- **Groups Noise into Incidents:** Deduplicates thousands of repeated errors into a single incident (`IL-001`, `IL-002`, ...) and automatically reopens regressions if a fixed error returns.
- **Evidence-Verified Root Cause:** Every diagnosis cites real code, commits, or error lines checked against the repo. Unverified diagnoses are capped and never open an automatic PR.
- **Regression-Tested Patches:** Writes minimal, scoped patches and a regression test, proves the test fails on the broken commit and passes with the fix in an isolated sandbox (Docker or E2B), and waits for CI before requesting human **Merge** approval.
- **Post-Merge Recovery Tracking:** Watches the live release after merge to confirm the route stays clean before marking the incident **Recovered**.

---

## Architecture & Workflow

```text
 Vercel drain ┐                                       ┌─ errors (with or without stack trace)
 Sentry hook  ├─▶  group by fingerprint or route  ────┤
 CLI / Docker ┤                                       └─ error-rate spikes & p95 slowdowns
 any HTTP     ┘                                                         │
                                                                        ▼
        root cause + checked evidence  ◀──  source files, recent commits, prior deploy
                       │
                       ▼
        patch + regression test ─▶ sandbox: fails on prod commit, passes with patch
                       │                       (no proof: handoff, no PR)
                       ▼
        PR on fix branch ─▶ CI checks ─▶ Telegram / Slack / Discord ─▶ release verified
                                           [Merge] [Dismiss]             ─▶ Recovered
```

---

## Monorepo Structure

| Package / App | Path | Description |
| :--- | :--- | :--- |
| **Web Console** | `apps/web` | Next.js 16 + Tailwind CSS dark/orange dashboard, landing page, and `/docs` |
| **API & Worker** | `apps/api` | Bun API server, ingestion pipeline, LLM investigation, sandbox verification, and notifications |
| **CLI** | `apps/cli` | Local log wrapper & error forwarding CLI |
| **Database** | `packages/db` | Prisma schema & PostgreSQL migrations |
| **Shared** | `packages/shared` | Log normalization, stack parsing, fingerprinting, patch policy, and Zod schemas |

---

## Quick Start (Local Development)

### Prerequisites
- [Bun](https://bun.sh/) `1.4+`
- PostgreSQL database (local or hosted, e.g. Render / Neon / Supabase)

### 1. Install Dependencies & Configure Environment
```bash
bun install
cp .env.example .env
```
Update `DATABASE_URL`, `ENCRYPTION_KEY`, and `SESSION_SECRET` in `.env`.

### 2. Generate Prisma Client & Run Migrations
```bash
bun run db:generate
bun run db:migrate
```

### 3. Start Development Servers
```bash
bun run dev
```
- **Web App:** `http://localhost:3000` *(includes a **Skip login (Test Mode)** option on `/login` for local UI testing)*
- **API Server:** `http://localhost:4000`

### 4. Typecheck & Tests
```bash
bun run typecheck
bun run test
```

---

## License

Apache 2.0
