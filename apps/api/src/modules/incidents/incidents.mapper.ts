import type { Activity, Analysis, Event, Fix, Incident, Project } from "@hotfix/db";
import {
  type ActivityDTO,
  type ActivityType,
  type AnalysisDTO,
  type EventDTO,
  type FileEdit,
  type FixDTO,
  formatShortId,
  type IncidentSummaryDTO,
  type Reproduction,
  type StackFrame,
  type TraceStep,
  type VerifiedEvidence,
} from "@hotfix/shared";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toEventDTO(e: Event): EventDTO {
  return {
    id: e.id,
    level: e.level,
    source: e.source,
    message: e.message,
    errorType: e.errorType,
    stack: e.stack,
    frames: (e.frames as unknown as StackFrame[]) ?? [],
    environment: e.environment,
    release: e.release,
    service: e.service,
    url: e.url,
    metadata: (e.metadata as Record<string, unknown> | null) ?? null,
    occurredAt: e.occurredAt.toISOString(),
  };
}

export function toAnalysisDTO(a: Analysis): AnalysisDTO {
  return {
    id: a.id,
    status: a.status,
    provider: a.provider,
    model: a.model,
    title: a.title,
    summary: a.summary,
    rootCause: a.rootCause,
    category: a.category,
    confidence: a.confidence,
    suspectCommit: a.suspectCommit,
    manualSteps: a.manualSteps,
    filesInspected: a.filesInspected,
    error: a.error,
    durationMs: a.durationMs,
    inputTokens: a.inputTokens,
    outputTokens: a.outputTokens,
    evidence: Array.isArray(a.evidence) ? (a.evidence as unknown as VerifiedEvidence[]) : [],
    trace: Array.isArray(a.trace) ? (a.trace as unknown as TraceStep[]) : [],
    createdAt: a.createdAt.toISOString(),
    completedAt: iso(a.completedAt),
  };
}

export function toFixDTO(f: Fix): FixDTO {
  return {
    id: f.id,
    analysisId: f.analysisId,
    status: f.status,
    explanation: f.explanation,
    edits: (f.edits as unknown as FileEdit[]) ?? [],
    diff: f.diff,
    branch: f.branch,
    prNumber: f.prNumber,
    prUrl: f.prUrl,
    error: f.error,
    outcome: (f.outcome as FixDTO["outcome"]) ?? null,
    outcomeAt: f.outcomeAt?.toISOString() ?? null,
    ciStatus: (f.ciStatus as FixDTO["ciStatus"]) ?? null,
    ciSummary: f.ciSummary,
    ciChecks: Array.isArray(f.ciChecks) ? (f.ciChecks as unknown as FixDTO["ciChecks"]) : [],
    ciAttempts: f.ciAttempts,
    testPath: f.testPath,
    testContent: f.testContent,
    reproduction: (f.reproduction as unknown as Reproduction | null) ?? null,
    mergeSha: f.mergeSha,
    deployedRelease: f.deployedRelease,
    deployedAt: f.deployedAt?.toISOString() ?? null,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

export function toActivityDTO(a: Activity): ActivityDTO {
  return {
    id: a.id,
    type: a.type as ActivityType,
    message: a.message,
    actor: a.actor,
    createdAt: a.createdAt.toISOString(),
  };
}

export type IncidentWithSummaryRelations = Incident & {
  project: Pick<Project, "name">;
  fixes: Pick<Fix, "prUrl" | "prNumber">[];
};

export function toIncidentSummaryDTO(i: IncidentWithSummaryRelations): IncidentSummaryDTO {
  const fix = i.fixes[0];
  return {
    id: i.id,
    shortId: formatShortId(i.seq),
    projectId: i.projectId,
    projectName: i.project.name,
    title: i.title,
    kind: i.kind,
    route: i.route,
    errorType: i.errorType,
    message: i.message,
    culprit: i.culprit,
    status: i.status,
    stage: i.stage,
    severity: i.severity,
    environment: i.environment,
    occurrences: i.occurrences,
    firstSeenAt: i.firstSeenAt.toISOString(),
    lastSeenAt: i.lastSeenAt.toISOString(),
    prUrl: fix?.prUrl ?? null,
    prNumber: fix?.prNumber ?? null,
  };
}

/** Prisma `include` that matches `IncidentWithSummaryRelations`. */
export const incidentSummaryInclude = {
  project: { select: { name: true } },
  fixes: {
    where: { prUrl: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { prUrl: true, prNumber: true },
  },
} as const;
