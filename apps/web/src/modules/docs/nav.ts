/** Every docs page, in reading order. The sidebar, the pager and search all read this list. */
export type DocPage = {
  slug: string; // "" is /docs itself
  title: string;
  description: string;
  keywords?: string;
};

export type DocGroup = { title: string; pages: DocPage[] };

export const GROUPS: DocGroup[] = [
  {
    title: "Getting Started",
    pages: [
      {
        slug: "",
        title: "Introduction",
        description:
          "IncidentLens watches production, finds the cause of each error in your code, proves a fix and opens a pull request you can merge from your phone.",
        keywords: "overview what is hotfix concepts",
      },
      {
        slug: "quick-start",
        title: "Quick start",
        description:
          "Run IncidentLens with Docker Compose, connect GitHub and a model, and watch it handle a test error.",
        keywords: "install docker compose setup github app first incident",
      },
      {
        slug: "deploy",
        title: "Deploying",
        description:
          "Put IncidentLens on a public address so Vercel, Sentry and Slack can reach it, and keep it updated.",
        keywords: "production vps https reverse proxy trust_proxy upgrade backup postgres",
      },
    ],
  },
  {
    title: "Sending errors",
    pages: [
      {
        slug: "vercel",
        title: "Vercel",
        description:
          "A log drain sends every function and edge request, so IncidentLens gets errors and per-route traffic.",
        keywords: "log drain verify token signature",
      },
      {
        slug: "sentry",
        title: "Sentry",
        description: "Forward Sentry issues to IncidentLens with an internal integration.",
        keywords: "webhook internal integration client secret alert rule",
      },
      {
        slug: "cli",
        title: "CLI",
        description:
          "Wrap a command, pipe any log stream, or hand an incident to Claude Code or Codex.",
        keywords: "npx hotfix-cli run pipe fix init test hotfixrc docker kubectl journalctl",
      },
      {
        slug: "http-api",
        title: "HTTP API",
        description:
          "Send errors and request metrics as JSON, or raw logs as text, from any language.",
        keywords: "events endpoint json schema text logs release route status durationMs",
      },
    ],
  },
  {
    title: "How it works",
    pages: [
      {
        slug: "incidents",
        title: "Incidents",
        description:
          "How events become incidents, how filters keep noise out, and when a fixed incident reopens.",
        keywords: "fingerprint grouping regression ignore environments severity status",
      },
      {
        slug: "route-alerts",
        title: "Route alerts",
        description:
          "IncidentLens compares every route with its own normal and opens an incident when errors spike or it slows down.",
        keywords: "spike slowdown p95 latency error rate sensitivity muted routes",
      },
      {
        slug: "diagnosis",
        title: "Diagnosis",
        description:
          "What IncidentLens reads before it names a cause, and how it checks the evidence your model gives.",
        keywords: "root cause evidence confidence context commits deploy chat re-analyze",
      },
      {
        slug: "fixes",
        title: "Fixes and proof",
        description:
          "The rules every patch follows, and how a regression test proves both the bug and the fix.",
        keywords: "patch policy regression test reproduce sandbox pull request",
      },
      {
        slug: "ci-and-merge",
        title: "CI and merging",
        description:
          "IncidentLens waits for your CI, repairs one failure, and merges only when you say so.",
        keywords: "ci checks merge squash require ci draft repair",
      },
      {
        slug: "recovery",
        title: "Recovery",
        description:
          "A merge isn't recovery. IncidentLens waits for the release with the fix, then for a clean hour on the route.",
        keywords: "verify release recurrence reopen fix held",
      },
    ],
  },
  {
    title: "Configuration",
    pages: [
      {
        slug: "models",
        title: "Models",
        description:
          "Use Anthropic, OpenAI, OpenRouter, or a model on your own machine through an OpenAI-compatible server.",
        keywords: "ai provider anthropic openai openrouter ollama lm studio vllm api key",
      },
      {
        slug: "notifications",
        title: "Notifications",
        description:
          "Get incidents and fixes in Telegram, Slack, Discord, PagerDuty or your own webhook.",
        keywords: "telegram slack discord pagerduty webhook merge button signature",
      },
      {
        slug: "sandbox",
        title: "Sandbox",
        description:
          "Where IncidentLens runs your tests to prove a fix: E2B, or a throwaway Docker container.",
        keywords: "e2b docker sandbox_runner install build test commands",
      },
      {
        slug: "project-settings",
        title: "Project settings",
        description: "Every per-project setting, from automation to filters and webhook secrets.",
        keywords: "auto analyze open pr draft require ci app root monorepo ingest key rotate",
      },
      {
        slug: "environment-variables",
        title: "Environment variables",
        description: "Server settings for the API, the worker and the web app.",
        keywords: "env encryption_key session_secret app_url allow_signup fix_verify",
      },
    ],
  },
  {
    title: "Reference",
    pages: [
      {
        slug: "security",
        title: "Security",
        description:
          "What IncidentLens can touch, what it sends where, and the limits it puts on the model.",
        keywords: "github permissions data privacy telemetry encryption prompt injection",
      },
      {
        slug: "troubleshooting",
        title: "Troubleshooting",
        description:
          "The usual reasons an event, a PR or a button doesn't show up, and what to do.",
        keywords: "not working no pr localhost slack buttons ollama docker ci unknown",
      },
    ],
  },
];

export const PAGES = GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.title })));

export const href = (slug: string) => (slug ? `/docs/${slug}` : "/docs");

export function findPage(slug: string) {
  const i = PAGES.findIndex((p) => p.slug === slug);
  if (i < 0) return null;
  return { page: PAGES[i]!, prev: PAGES[i - 1], next: PAGES[i + 1] };
}
