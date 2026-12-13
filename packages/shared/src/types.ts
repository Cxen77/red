import type {
  ActivityType,
  AlertSensitivity,
  AnalysisStatus,
  ChannelType,
  EventLevel,
  EventSource,
  FixStatus,
  IncidentKind,
  IncidentStage,
  IncidentStatus,
  LlmProvider,
  Severity,
} from "./constants";
import type { EvidenceItem, FileEdit } from "./schemas";

/** API DTOs shared by the web app, the CLI and the API. Dates are ISO strings. */

export interface StackFrame {
  file: string;
  line?: number;
  column?: number;
  fn?: string;
  inApp: boolean;
}

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  image: string | null;
  workspaceId: string;
  workspaceName: string;
}

export interface AuthConfigDTO {
  /** False until the instance's GitHub App exists (first-run setup). */
  githubReady: boolean;
  signupAllowed: boolean;
  /** The shared hosted instance, not a self-hosted one. */
  hosted: boolean;
}

/** Hosted billing state for the signed-in user's workspace. */
export interface BillingDTO {
  /**
   * Subscriptions can be bought. False on self-hosted instances (everything is available,
   * nothing to pay), and on a hosted instance whose billing isn't set up yet (no access).
   */
  enabled: boolean;
  hasAccess: boolean;
  /** Polar's subscription status, null before the first subscription. */
  status: string | null;
  plan: "monthly" | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** A billing account exists, so the customer portal can open. */
  canManage: boolean;
  /** No subscription yet, or the last one ended, so checkout is offered. */
  canSubscribe: boolean;
  isOwner: boolean;
  /** When a lapsed workspace's data is deleted, unless it subscribes again. */
  deleteAfter: string | null;
  /** The retention period passed and the workspace's data was deleted. */
  dataDeleted: boolean;
  prices: { monthly: number };
}

export interface GithubRepoDTO {
  owner: string;
  name: string;
  defaultBranch: string;
  private: boolean;
}

export interface GithubInstallationDTO {
  id: number;
  account: string;
  accountType: string;
  avatarUrl: string | null;
  repos: GithubRepoDTO[];
}

export interface ProjectDTO {
  id: string;
  name: string;
  slug: string;
  repoOwner: string;
  repoName: string;
  defaultBranch: string;
  /** False when the GitHub App can't reach this repo (fix: pick the repo again). */
  githubConnected: boolean;
  ingestKey: string;
  autoAnalyze: boolean;
  autoOpenPr: boolean;
  requireCi: boolean;
  draftPr: boolean;
  environments: string[];
  ignorePatterns: string[];
  alertSensitivity: AlertSensitivity;
  mutedRoutes: string[];
  checkInstall: string | null;
  checkBuild: string | null;
  checkTest: string | null;
  pathPrefix: string;
  vercelVerifyToken: string | null;
  hasVercelSecret: boolean;
  hasSentrySecret: boolean;
  createdAt: string;
  openIncidents: number;
  lastEventAt: string | null;
}

export interface EventDTO {
  id: string;
  level: EventLevel;
  source: EventSource;
  message: string;
  errorType: string | null;
  stack: string | null;
  frames: StackFrame[];
  environment: string | null;
  release: string | null;
  service: string | null;
  url: string | null;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
}

/** One piece of evidence, after Hotfix checked it against the real source. */
export interface VerifiedEvidence extends EvidenceItem {
  verified: boolean;
  /** Why it did or didn't check out, in plain words. */
  reason: string;
}

/** One step Hotfix took while diagnosing ("What Hotfix checked"). */
export interface TraceStep {
  kind: "file" | "commit" | "event" | "model" | "check";
  label: string;
  detail?: string;
  ms?: number;
}

export interface AnalysisDTO {
  id: string;
  status: AnalysisStatus;
  provider: LlmProvider | null;
  model: string | null;
  title: string | null;
  summary: string | null;
  rootCause: string | null;
  category: string | null;
  confidence: number | null;
  suspectCommit: string | null;
  manualSteps: string[];
  filesInspected: string[];
  error: string | null;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  evidence: VerifiedEvidence[];
  trace: TraceStep[];
  createdAt: string;
  completedAt: string | null;
}

export interface CiCheckDTO {
  name: string;
  state: "pending" | "passed" | "failed";
  url: string | null;
  details: string | null;
}

/** One run of the regression test in the sandbox. */
export interface ReproductionRun {
  /** "failed" = the test failed; whether that matches production is in `matched`. */
  status: "passed" | "failed" | "error";
  /** Runs of the test command (a reproduction must fail every time, a fix must pass every time). */
  runs: { exitCode: number | null; matched: boolean }[];
  /** Tail of the test output. */
  output: string;
  error?: string;
}

/**
 * Before/after proof for a fix: the model's regression test against the revision production ran,
 * then the same test with the patch applied.
 */
export interface Reproduction {
  status:
    | "reproduced"
    | "not_reproduced"
    | "different_failure"
    | "flaky"
    | "fix_failed"
    | "no_test"
    | "no_sandbox"
    | "error";
  /** One line for the PR body and notifications. */
  summary: string;
  revision: string | null;
  /** release = the event's release SHA; default_branch = no release SHA on the event. */
  revisionSource: "release" | "default_branch" | null;
  testPath: string | null;
  runner: string | null;
  before: ReproductionRun | null;
  after: ReproductionRun | null;
  /** The test without the patch on the PR's base, when production ran an older commit. */
  control?: ReproductionRun | null;
  at: string;
}

export interface FixDTO {
  analysisId: string | null;
  id: string;
  status: FixStatus;
  explanation: string | null;
  edits: FileEdit[];
  diff: string | null;
  branch: string | null;
  prNumber: number | null;
  prUrl: string | null;
  error: string | null;
  /** After merge: "verified" (no recurrence) or "recurred" (the error came back). */
  outcome: "verified" | "recurred" | null;
  outcomeAt: string | null;
  /** The repo's own CI on the PR. null for fixes from before CI checks. */
  ciStatus: "pending" | "passed" | "failed" | "none" | "unknown" | null;
  ciSummary: string | null;
  ciChecks: CiCheckDTO[];
  ciAttempts: number;
  testPath: string | null;
  testContent: string | null;
  reproduction: Reproduction | null;
  mergeSha: string | null;
  deployedRelease: string | null;
  deployedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentMessageDTO {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface ActivityDTO {
  id: string;
  type: ActivityType;
  message: string;
  actor: string | null;
  createdAt: string;
}

export interface IncidentSummaryDTO {
  id: string;
  shortId: string;
  projectId: string;
  projectName: string;
  title: string;
  /** error = an exception; spike/slow = detected from request metrics on `route`. */
  kind: IncidentKind;
  route: string | null;
  errorType: string | null;
  message: string;
  culprit: string | null;
  status: IncidentStatus;
  stage: IncidentStage;
  severity: Severity;
  environment: string | null;
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
  prUrl: string | null;
  prNumber: number | null;
}

export interface IncidentDetailDTO extends IncidentSummaryDTO {
  fingerprint: string;
  analysis: AnalysisDTO | null;
  fix: FixDTO | null;
  latestEvent: EventDTO | null;
  activity: ActivityDTO[];
  repo: { owner: string; name: string; defaultBranch: string };
  /** The project's "Require passing CI before merge". */
  requireCi: boolean;
  /** Other incidents on the same route around the same time (a spike and its errors). */
  related: RelatedIncidentDTO[];
}

export interface RelatedIncidentDTO {
  id: string;
  shortId: string;
  title: string;
  kind: IncidentKind;
  status: IncidentStatus;
  stage: IncidentStage;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface SandboxSettingsDTO {
  /** The server's SANDBOX_RUNNER. With "docker" the E2B key isn't used. */
  provider: "e2b" | "docker";
  hasApiKey: boolean;
  apiKeyPreview: string | null;
}

export interface LlmSettingsDTO {
  provider: LlmProvider | null;
  model: string | null;
  baseUrl: string | null;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
}

export interface GithubSettingsDTO {
  /** The instance's GitHub App, or null before first-run setup. */
  app: { slug: string; name: string; htmlUrl: string; installUrl: string } | null;
}

export interface ChannelDTO {
  id: string;
  type: ChannelType;
  name: string;
  enabled: boolean;
  /** Config with secrets masked. */
  config: Record<string, string>;
  lastDeliveredAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface OverviewStatsDTO {
  openIncidents: number;
  eventsLast24h: number;
  prsOpened7d: number;
  prsMerged7d: number;
  meanTimeToFixMinutes: number | null;
  series: { date: string; events: number; incidents: number; fixes: number }[];
  bySeverity: Record<Severity, number>;
  recent: IncidentSummaryDTO[];
  /** Incidents Hotfix is working on right now (queued → PR open). */
  inFlight: IncidentSummaryDTO[];
  /** Latest raw events across all projects. */
  signals: SignalDTO[];
  /** Pipeline milestones over the last 7 days, for the week timeline. */
  timeline: TimelineItemDTO[];
  lastEventAt: string | null;
  workingCount: number;
}

export interface SignalDTO {
  id: string;
  incidentId: string;
  shortId: string;
  projectName: string;
  source: EventSource;
  level: EventLevel;
  message: string;
  culprit: string | null;
  environment: string | null;
  occurredAt: string;
}

export interface TimelineItemDTO {
  incidentId: string;
  shortId: string;
  title: string;
  kind: "opened" | "pr" | "merged";
  at: string;
}

export interface IngestResultDTO {
  accepted: number;
  ignored: number;
  /** Requests counted for error-rate and latency tracking. */
  requests?: number;
  incidents: { id: string; shortId: string; isNew: boolean; url: string }[];
}

export interface ActionLinkDTO {
  available: boolean;
  unavailableReason: string | null;
  repo: string;
  rootCause: string | null;
  confidence: number | null;
  action: "merge" | "dismiss" | "open_pr" | "resolve";
  incident: IncidentSummaryDTO;
  fix: FixDTO | null;
  expiresAt: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export const ANALYTICS_RANGES = ["24h", "7d", "14d", "30d"] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export interface AnalyticsKpiDTO {
  key: "events" | "incidents" | "prs" | "merged" | "fixRate" | "mttf";
  label: string;
  value: number | null;
  previous: number | null;
  format: "count" | "percent" | "minutes";
  /** True when a lower number is the good direction (e.g. events, time to fix). */
  lowerIsBetter: boolean;
}

export interface AnalyticsDTO {
  range: AnalyticsRange;
  granularity: "hour" | "day";
  buckets: { start: string; events: number; incidents: number; prs: number; merged: number }[];
  kpis: AnalyticsKpiDTO[];
  sources: { source: EventSource; count: number; pct: number }[];
  projects: {
    id: string;
    name: string;
    events: number;
    incidents: number;
    open: number;
    merged: number;
    fixRate: number | null;
  }[];
  usage: { since: string; analyses: number; inputTokens: number; outputTokens: number };
}

export interface RouteMetricPointDTO {
  at: string;
  requests: number;
  errors: number;
  p95Ms: number | null;
}

export interface OpenRouterModel {
  id: string;
  name: string;
  contextLength: number | null;
  free: boolean;
}
