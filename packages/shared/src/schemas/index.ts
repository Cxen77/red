import { z } from "zod";
import {
  ALERT_SENSITIVITIES,
  CHANNEL_TYPES,
  EVENT_LEVELS,
  INCIDENT_STATUSES,
  LLM_PROVIDERS,
  SEVERITIES,
} from "../constants";
import { isDiscordWebhookUrl, isSlackHookUrl } from "../webhook-hosts";

// ── Projects ──────────────────────────────────────────────────────────────
const repoPart = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_.-]+$/, "Only letters, numbers, '.', '_' and '-'");

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  repoOwner: repoPart,
  repoName: repoPart,
  defaultBranch: z.string().trim().min(1).max(200).default("main"),
});
export type CreateProjectInput = z.input<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  repoOwner: repoPart.optional(),
  repoName: repoPart.optional(),
  defaultBranch: z.string().trim().min(1).max(200).optional(),
  autoAnalyze: z.boolean().optional(),
  autoOpenPr: z.boolean().optional(),
  requireCi: z.boolean().optional(),
  draftPr: z.boolean().optional(),
  environments: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  ignorePatterns: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
  pathPrefix: z.string().trim().max(200).optional(),
  vercelVerifyToken: z.string().trim().max(200).nullable().optional(),
  vercelSecret: z.string().trim().max(200).nullable().optional(),
  sentrySecret: z.string().trim().max(200).nullable().optional(),
  alertSensitivity: z.enum(ALERT_SENSITIVITIES).optional(),
  /** Sandbox check commands (E2B). Empty string clears. */
  checkInstall: z.string().trim().max(300).optional(),
  checkBuild: z.string().trim().max(300).optional(),
  checkTest: z.string().trim().max(300).optional(),
  mutedRoutes: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
});
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

// ── Incidents ─────────────────────────────────────────────────────────────
export const incidentListQuerySchema = z.object({
  projectId: z.string().optional(),
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(SEVERITIES).optional(),
  q: z.string().trim().max(200).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type IncidentListQuery = z.input<typeof incidentListQuerySchema>;

export const updateIncidentSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
});
export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;

// ── BYOK / settings ───────────────────────────────────────────────────────
export const llmSettingsSchema = z.object({
  provider: z.enum(LLM_PROVIDERS),
  model: z.string().trim().min(1, "Model is required").max(120),
  /** Leave empty to keep the stored key. */
  apiKey: z.string().trim().max(500).optional(),
  baseUrl: z.url().max(500).optional().or(z.literal("")),
});
export type LlmSettingsInput = z.infer<typeof llmSettingsSchema>;

/** E2B key for sandbox checks. Empty string removes it. */
export const sandboxSettingsSchema = z.object({
  e2bApiKey: z.string().trim().max(200),
});

// ── Notification channels ─────────────────────────────────────────────────
export const telegramConfigSchema = z.object({
  botToken: z.string().trim().min(10, "Bot token from @BotFather"),
  chatId: z.string().trim().min(1, "Chat ID is required"),
  /**
   * Telegram user IDs allowed to tap Merge / Dismiss / Open PR in a group chat.
   * In a private chat only the chat's owner can tap, so this is ignored there.
   */
  allowedUserIds: z
    .array(z.string().trim().regex(/^\d+$/, "Telegram user IDs are numbers"))
    .max(50)
    .optional(),
});
export const slackWebhookConfigSchema = z.object({
  webhookUrl: z
    .url("Enter a valid webhook URL")
    .refine(isSlackHookUrl, "Slack webhook URLs start with https://hooks.slack.com/"),
});
export const discordWebhookConfigSchema = z.object({
  webhookUrl: z
    .url("Enter a valid webhook URL")
    .refine(
      isDiscordWebhookUrl,
      "Discord webhook URLs start with https://discord.com/api/webhooks/",
    ),
});
/** Slack app with a bot token: real buttons instead of links. */
export const slackAppConfigSchema = z.object({
  botToken: z.string().trim().startsWith("xoxb-", "Bot tokens start with xoxb-"),
  signingSecret: z.string().trim().min(16, "Signing secret from Basic Information"),
  channelId: z
    .string()
    .trim()
    .regex(/^[CG][A-Z0-9]+$/, "Channel IDs look like C0123ABCD"),
  /** Required: anyone in the channel could otherwise merge to production. */
  allowedUserIds: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[UW][A-Z0-9]+$/, "Slack member IDs look like U0123ABCD"),
    )
    .min(1, "Add the Slack member ID of at least one person who can tap Merge")
    .max(50)
    // Missing counts as empty, so the error says what to add instead of "Invalid input".
    .prefault([]),
});
export const pagerDutyConfigSchema = z.object({
  routingKey: z.string().trim().length(32, "Integration keys are 32 characters"),
});
export const genericWebhookConfigSchema = z.object({
  url: z.url("Enter a valid URL"),
  secret: z.string().trim().max(200).optional(),
});

export const createChannelSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("telegram"),
    name: z.string().trim().min(1).max(60),
    config: telegramConfigSchema,
  }),
  z.object({
    type: z.literal("slack"),
    name: z.string().trim().min(1).max(60),
    config: z.union([slackAppConfigSchema, slackWebhookConfigSchema]),
  }),
  z.object({
    type: z.literal("pagerduty"),
    name: z.string().trim().min(1).max(60),
    config: pagerDutyConfigSchema,
  }),
  z.object({
    type: z.literal("discord"),
    name: z.string().trim().min(1).max(60),
    config: discordWebhookConfigSchema,
  }),
  z.object({
    type: z.literal("webhook"),
    name: z.string().trim().min(1).max(60),
    config: genericWebhookConfigSchema,
  }),
]);
export type CreateChannelInput = z.infer<typeof createChannelSchema>;

export const updateChannelSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  enabled: z.boolean().optional(),
});
export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;

export const channelTypeSchema = z.enum(CHANNEL_TYPES);

// ── Ingest ────────────────────────────────────────────────────────────────
export const genericEventSchema = z.object({
  source: z.enum(["cli", "docker", "http"]).optional(),
  message: z.string().min(1).max(20_000),
  stack: z.string().max(100_000).optional(),
  errorType: z.string().max(200).optional(),
  level: z.enum(EVENT_LEVELS).optional(),
  environment: z.string().max(60).optional(),
  release: z.string().max(120).optional(),
  service: z.string().max(120).optional(),
  url: z.string().max(2000).optional(),
  /** Request info, for errors without a stack trace and for error-rate/latency tracking. */
  route: z.string().max(500).optional(),
  method: z.string().max(10).optional(),
  status: z.number().int().min(100).max(599).optional(),
  durationMs: z.number().min(0).max(3_600_000).optional(),
  timestamp: z.union([z.string(), z.number()]).optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});
export type GenericEventInput = z.infer<typeof genericEventSchema>;

export const genericIngestSchema = z.union([
  genericEventSchema,
  z.array(genericEventSchema).max(500),
  z.object({ events: z.array(genericEventSchema).max(500) }),
]);

/** Raw text logs (e.g. `docker logs`, `vercel logs`); Hotfix extracts the errors. */
export const textIngestSchema = z.object({
  text: z.string().min(1).max(1_000_000),
  environment: z.string().max(60).optional(),
  release: z.string().max(120).optional(),
  service: z.string().max(120).optional(),
  source: z.enum(["cli", "docker", "http"]).optional(),
});
export type TextIngestInput = z.infer<typeof textIngestSchema>;

// ── LLM output contract ───────────────────────────────────────────────────
export const fileEditSchema = z.object({
  path: z.string().describe("Repository-relative path of the file to change"),
  search: z
    .string()
    .describe(
      "Exact, contiguous snippet copied verbatim from the current file (include enough surrounding lines to be unique). Empty string only when creating a new file.",
    ),
  replace: z.string().describe("The replacement text for `search`"),
});
export type FileEdit = z.infer<typeof fileEditSchema>;

export const EVIDENCE_KINDS = ["file", "commit", "event", "log"] as const;
export const MAX_EVIDENCE = 8;

export const evidenceItemSchema = z.object({
  claim: z.string().describe("One factual claim the diagnosis relies on"),
  kind: z
    .enum(EVIDENCE_KINDS)
    .describe(
      "file = a line range of a file shown; commit = a commit shown; event/log = an occurrence of this error",
    ),
  ref: z
    .string()
    .describe(
      'file: "path:start-end" (line numbers as shown); commit: the commit SHA; event/log: the event_id shown',
    ),
  excerpt: z
    .string()
    .describe(
      "Text copied verbatim from that source that supports the claim (one to three lines, no line-number prefixes)",
    ),
});
export type EvidenceItem = z.infer<typeof evidenceItemSchema>;

export const diagnosisSchema = z.object({
  title: z.string().describe("Short human title for the incident, max ~80 chars"),
  summary: z.string().describe("One or two sentences: what broke, for whom"),
  rootCause: z
    .string()
    .describe("The underlying cause, referencing files/lines/commits. Markdown allowed."),
  severity: z.enum(SEVERITIES),
  confidence: z.number().min(0).max(1).describe("0..1 confidence in the root cause"),
  category: z
    .string()
    .describe(
      "One word category, e.g. null-reference, config, dependency, network, logic, type, data",
    ),
  suspectCommit: z
    .string()
    .nullable()
    .describe("SHA of the commit that most likely introduced the bug, if any"),
  fix: z
    .object({
      explanation: z.string().describe("What the fix does and why it is safe. Markdown allowed."),
      edits: z.array(fileEditSchema).min(1).max(10),
    })
    .nullable()
    .describe("Null when a safe code fix is not possible (e.g. missing env var, upstream outage)."),
  regressionTest: z
    .object({
      path: z
        .string()
        .describe(
          "Repository-relative path of a NEW test file, next to the project's existing tests and named like them (e.g. src/orders/checkout.regression.test.ts)",
        ),
      content: z
        .string()
        .describe(
          "The complete test file. It calls the failing function or route with the input that broke in production and asserts the correct behavior, so it fails on the current code with the production error and passes once the fix is applied.",
        ),
    })
    .nullable()
    .describe(
      "A regression test that reproduces the production failure. Null only when no code fix applies.",
    ),
  manualSteps: z
    .array(z.string())
    .describe(
      "Steps a human should take if no code fix applies (or in addition to it). Empty if none.",
    ),
  evidence: z
    .array(evidenceItemSchema)
    .describe(
      `Up to ${MAX_EVIDENCE} pieces of evidence for the root cause, each quoting a file, commit or event shown. Hotfix checks every quote.`,
    ),
});
export type Diagnosis = z.infer<typeof diagnosisSchema>;
