export const INCIDENT_STATUSES = ["open", "resolved", "ignored"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

/** Where an incident is in the catch → diagnose → fix pipeline. */
export const INCIDENT_STAGES = [
  "queued",
  "analyzing",
  "diagnosed",
  "fixing",
  "fix_ready",
  "reproducing",
  "pr_open",
  "merged",
  "recovered",
  "failed",
  "needs_human",
  "idle",
] as const;
export type IncidentStage = (typeof INCIDENT_STAGES)[number];

/** error = an exception; spike = error-rate jump on a route; slow = latency jump on a route. */
export const INCIDENT_KINDS = ["error", "spike", "slow"] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];

/** How eager spike/slowdown alerts are, per project. No number fields on purpose. */
export const ALERT_SENSITIVITIES = ["low", "normal", "high"] as const;
export type AlertSensitivity = (typeof ALERT_SENSITIVITIES)[number];

export const SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const EVENT_LEVELS = ["fatal", "error", "warning", "info"] as const;
export type EventLevel = (typeof EVENT_LEVELS)[number];

export const EVENT_SOURCES = ["vercel", "sentry", "cli", "http", "docker"] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export const LLM_PROVIDERS = ["anthropic", "openai", "openrouter", "openai_compatible"] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

export const DEFAULT_MODELS: Record<LlmProvider, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5.1",
  openrouter: "anthropic/claude-opus-5-5",
  openai_compatible: "qwen3-coder",
};

export const LLM_PROVIDER_LABELS: Record<LlmProvider, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  openai_compatible: "OpenAI-compatible (Ollama, LM Studio, vLLM…)",
};

export const CHANNEL_TYPES = ["telegram", "slack", "discord", "webhook", "pagerduty"] as const;
/** The hosted plan's price in US dollars, for display. Polar's product is the source of truth. */
export const HOSTED_PRICES = { monthly: 29 } as const;

/**
 * Fair-use limits on the hosted instance, where many workspaces share one small machine.
 * Self-hosted instances have no limits. The counts can be passed by a request or two that
 * race; that's fine. Shown on the pricing page and in the terms.
 */
export const HOSTED_LIMITS = {
  projects: 5,
  channels: 5,
  telegramChannels: 1,
  /** New incidents per workspace per UTC day. Events for existing incidents always count. */
  incidentsPerDay: 50,
  /** New releases per workspace per UTC day. */
  releasesPerDay: 30,
  /** Telegram bots polled at once, across all workspaces. */
  telegramPollers: 50,
} as const;

export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const FIX_STATUSES = [
  "pending",
  "generating",
  "ready",
  "pr_open",
  "merged",
  "closed",
  "failed",
  "dismissed",
] as const;
export type FixStatus = (typeof FIX_STATUSES)[number];

export const ANALYSIS_STATUSES = ["pending", "running", "completed", "failed"] as const;
export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number];

export const JOB_TYPES = [
  "analyze_incident",
  "open_pull_request",
  "notify",
  "merge_pull_request",
  "verify_fix",
  "watch_ci",
  "reproduce_fix",
  "check_fix_deploy",
  "resolve_release",
  "notify_channel",
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const ACTIVITY_TYPES = [
  "incident.created",
  "incident.regressed",
  "incident.resolved",
  "incident.ignored",
  "incident.reopened",
  "analysis.started",
  "analysis.completed",
  "analysis.failed",
  "fix.ready",
  "pr.opened",
  "pr.merged",
  "pr.failed",
  "pr.merge_blocked",
  "pr.closed",
  "fix.reproduced",
  "fix.not_reproduced",
  "fix.deployed",
  "fix.awaiting_traffic",
  "fix.verified",
  "fix.recurred",
  "ci.passed",
  "ci.failed",
  "ci.unknown",
  "ci.repaired",
  "notification.sent",
  "notification.failed",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** Max events retained per incident (older samples are pruned). */
export const MAX_EVENTS_PER_INCIDENT = 50;

export const OPENROUTER_SUGGESTIONS = [
  { id: "anthropic/claude-opus-5-5", hint: "Most thorough" },
  { id: "anthropic/claude-sonnet-5-5", hint: "Balanced" },
  { id: "openai/gpt-5.1" },
  { id: "qwen/qwen3-coder", hint: "Open weights" },
  { id: "deepseek/deepseek-chat", hint: "Low cost" },
];
