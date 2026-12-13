import { type Incident, Prisma, type Project, prisma } from "@hotfix/db";
import {
  formatShortId,
  type IngestResultDTO,
  MAX_EVENTS_PER_INCIDENT,
  truncate,
} from "@hotfix/shared";
import {
  fingerprint,
  formatCulprit,
  messageKey,
  type NormalizedEvent,
  normalizeRoute,
  topFrame,
} from "@hotfix/shared/logs";
import { appUrl } from "../../config/env";
import { captureNewIncident } from "../../lib/analytics";
import { logger } from "../../lib/logger";
import { ignoreRegex, MAX_REGEX_PATTERNS } from "../../lib/safe-regex";
import { logActivity } from "../activity/activity.service";
import {
  captureRecurrence,
  countsAsRecurrence,
  markFixRecurred,
  pendingMergedFix,
  releaseSeenAt,
  withinGrace,
} from "../fixes/verify";
import { enqueue } from "../jobs/queue";
import { claimNewIncident } from "../quotas/quotas";

function matchesIgnore(message: string, patterns: string[]): boolean {
  let regexes = 0;
  return patterns.some((p) => {
    if (p.length > 2 && p.startsWith("/") && p.endsWith("/")) {
      // Saved before the limit or with syntax RE2 lacks: skipped rather than run.
      if (++regexes > MAX_REGEX_PATTERNS) return false;
      return ignoreRegex(p.slice(1, -1))?.(message) ?? false;
    }
    return message.toLowerCase().includes(p.toLowerCase());
  });
}

export function shouldIgnore(
  project: Pick<Project, "environments" | "ignorePatterns">,
  event: NormalizedEvent,
): boolean {
  if (event.level !== "error" && event.level !== "fatal") return true;
  if (
    project.environments.length > 0 &&
    event.environment &&
    !project.environments.includes(event.environment)
  ) {
    return true;
  }
  return matchesIgnore(`${event.errorType ?? ""}: ${event.message}`, project.ignorePatterns);
}

export function incidentTitle(event: Pick<NormalizedEvent, "errorType" | "message">): string {
  const first = messageKey(event.message);
  return truncate(event.errorType ? `${event.errorType}: ${first}` : first, 140);
}

type Outcome = {
  incident: Incident;
  isNew: boolean;
  regressed: boolean;
  /** Set when the error came back after a Hotfix fix went live. */
  recurred?: { fixId: string; since: Date };
  /** True when this event marked that fix as not holding. */
  fixRecurred?: boolean;
};

async function saveEvent(
  tx: Prisma.TransactionClient,
  project: Project,
  event: NormalizedEvent,
  outcome: Outcome,
) {
  const { incident, isNew, regressed, recurred } = outcome;
  await tx.event.create({
    data: {
      incidentId: incident.id,
      projectId: project.id,
      level: event.level,
      source: event.source,
      message: truncate(event.message, 20_000),
      errorType: event.errorType,
      stack: event.stack ? truncate(event.stack, 100_000) : null,
      frames: event.frames.slice(0, 100) as unknown as Prisma.InputJsonValue,
      environment: event.environment,
      release: event.release,
      service: event.service,
      url: event.url,
      metadata: {
        ...event.metadata,
        ...(event.route ? { route: event.route } : {}),
        ...(event.method ? { method: event.method } : {}),
        ...(event.status ? { status: event.status } : {}),
      } as Prisma.InputJsonValue,
      occurredAt: event.occurredAt,
    },
  });

  if (isNew) {
    await logActivity(
      incident.id,
      "incident.created",
      incident.fingerprint.startsWith("sample:")
        ? "Sample error sent from Connect. The pipeline usually ends with a diagnosis and no pull request."
        : `First seen via ${event.source}`,
      { db: tx },
    );
    if (project.autoAnalyze)
      await enqueue("analyze_incident", { incidentId: incident.id }, { db: tx });
    else await enqueue("notify", { incidentId: incident.id, kind: "new" }, { db: tx });
  } else if (regressed) {
    const judgedRecurred =
      recurred && (await markFixRecurred(recurred.fixId, incident.id, recurred.since, tx));
    outcome.fixRecurred = judgedRecurred || false;
    if (!judgedRecurred) {
      await logActivity(incident.id, "incident.regressed", "Seen again after being resolved", {
        db: tx,
      });
      if (!project.autoAnalyze)
        await enqueue("notify", { incidentId: incident.id, kind: "regressed" }, { db: tx });
    }
    if (project.autoAnalyze)
      await enqueue("analyze_incident", { incidentId: incident.id }, { db: tx });
  }
  return outcome;
}

/** Null when the event would open a new incident past the hosted daily limit. */
async function upsertIncident(
  project: Project,
  event: NormalizedEvent,
  fp: string,
): Promise<Outcome | null> {
  const existing = await prisma.incident.findUnique({
    where: { projectId_fingerprint: { projectId: project.id, fingerprint: fp } },
  });

  if (existing) {
    let regressed = existing.status === "resolved";
    let recurred: Outcome["recurred"];
    const fix = existing.status === "ignored" ? null : await pendingMergedFix(existing.id);
    if (fix?.mergedAt && !fix.mergeSha) {
      // Fixes merged before release tracking: judged from the merge time. Errors right after a
      // merge are usually from before the deploy finished.
      if (regressed) {
        if (withinGrace(fix.mergedAt, event.occurredAt)) regressed = false;
        else recurred = { fixId: fix.id, since: fix.mergedAt };
      }
    } else if (
      fix?.deployedAt &&
      countsAsRecurrence(fix, event, await releaseSeenAt(project.id, event.release))
    ) {
      // The error came back on a release that contains the fix.
      regressed = true;
      recurred = { fixId: fix.id, since: fix.deployedAt };
    }
    // An open incident whose fix is merged but unconfirmed reopens only on recurrence; errors
    // from old releases still rolling out are just counted.
    const reopenFrom =
      existing.status === "open"
        ? { status: "open" as const, stage: "merged" as const }
        : { status: "resolved" as const };
    return prisma.$transaction(async (tx) => {
      // Lock the fix before the incident, the order verify.ts uses when it confirms recovery,
      // so a recurrence arriving while that runs waits instead of deadlocking.
      if (regressed && recurred)
        await tx.$queryRaw`SELECT id FROM "Fix" WHERE id = ${recurred.fixId} FOR UPDATE`;
      if (regressed) {
        const { count } = await tx.incident.updateMany({
          where: { id: existing.id, ...reopenFrom },
          data: {
            status: "open",
            resolvedAt: null,
            stage: project.autoAnalyze ? "queued" : "idle",
          },
        });
        regressed = count === 1;
        if (!regressed) recurred = undefined;
      }
      if (event.occurredAt > existing.lastSeenAt) {
        await tx.incident.updateMany({
          where: { id: existing.id, lastSeenAt: { lt: event.occurredAt } },
          data: { lastSeenAt: event.occurredAt },
        });
      }
      const incident = await tx.incident.update({
        where: { id: existing.id },
        data: {
          occurrences: { increment: 1 },
          environment: event.environment ?? undefined,
        },
      });
      return saveEvent(tx, project, event, { incident, isNew: false, regressed, recurred });
    });
  }

  let created: Outcome | null;
  try {
    created = await prisma.$transaction(async (tx) => {
      // Inside the transaction: if this request loses the race below, the slot is returned.
      if (!(await claimNewIncident(tx, project.workspaceId))) return null;
      const ws = await tx.workspace.update({
        where: { id: project.workspaceId },
        data: { incidentSeq: { increment: 1 } },
        select: { incidentSeq: true },
      });
      const incident = await tx.incident.create({
        data: {
          workspaceId: project.workspaceId,
          projectId: project.id,
          seq: ws.incidentSeq,
          fingerprint: fp,
          title: incidentTitle(event),
          errorType: event.errorType,
          message: truncate(event.message, 4000),
          culprit:
            formatCulprit(topFrame(event.frames)) ??
            (event.route ? `${event.method ? `${event.method} ` : ""}${event.route}` : null),
          route: event.route ?? null,
          severity: event.level === "fatal" ? "high" : "medium",
          environment: event.environment,
          stage: project.autoAnalyze ? "queued" : "idle",
          firstSeenAt: event.occurredAt,
          lastSeenAt: event.occurredAt,
        },
      });
      return saveEvent(tx, project, event, { incident, isNew: true, regressed: false });
    });
  } catch (err) {
    // Two requests raced to create the same incident; fall back to the update path.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return upsertIncident(project, event, fp);
    }
    throw err;
  }
  if (created) {
    if (created.isNew)
      captureNewIncident(project.workspaceId, created.incident, "error", event.source);
    return created;
  }
  // Out of slots. Waiting on the counter's row lock means a request that took the last slot
  // for this same error has committed by now: count this event on its incident.
  const now = await prisma.incident.findUnique({
    where: { projectId_fingerprint: { projectId: project.id, fingerprint: fp } },
    select: { id: true },
  });
  return now ? upsertIncident(project, event, fp) : null;
}

async function pruneEvents(incidentId: string) {
  const stale = await prisma.event.findMany({
    where: { incidentId },
    orderBy: { occurredAt: "desc" },
    skip: MAX_EVENTS_PER_INCIDENT,
    select: { id: true },
  });
  if (stale.length)
    await prisma.event.deleteMany({ where: { id: { in: stale.map((e) => e.id) } } });
}

/** Group, store and kick off the pipeline for a batch of normalized events. */
export async function ingestEvents(
  project: Project,
  events: NormalizedEvent[],
  { sample = false }: { sample?: boolean } = {},
): Promise<IngestResultDTO> {
  const result: IngestResultDTO = { accepted: 0, ignored: 0, incidents: [] };
  const seen = new Map<string, IngestResultDTO["incidents"][number]>();

  for (const event of events) {
    if (shouldIgnore(project, event)) {
      result.ignored++;
      continue;
    }
    event.route ??= normalizeRoute(event.url);
    const fp = sample ? `sample:${fingerprint(event)}` : fingerprint(event);
    const outcome = await upsertIncident(project, event, fp);
    if (!outcome) {
      result.ignored++;
      continue;
    }
    const { incident, isNew, regressed } = outcome;
    if (outcome.fixRecurred && outcome.recurred)
      captureRecurrence(incident.id, outcome.recurred.since);

    result.accepted++;
    if (!isNew && !regressed && incident.occurrences % 25 === 0) await pruneEvents(incident.id);

    const prev = seen.get(incident.id);
    seen.set(incident.id, {
      id: incident.id,
      shortId: formatShortId(incident.seq),
      isNew: (prev?.isNew ?? false) || isNew,
      url: `${appUrl}/incidents/${incident.id}`,
    });
  }

  if (result.accepted > 0) {
    await prisma.project.update({ where: { id: project.id }, data: { lastEventAt: new Date() } });
  }
  result.incidents = [...seen.values()];
  if (result.accepted || result.ignored) {
    logger.debug("ingested", {
      project: project.slug,
      accepted: result.accepted,
      ignored: result.ignored,
    });
  }
  return result;
}
