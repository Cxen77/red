import { type Prisma, prisma } from "@hotfix/db";
import type {
  EventDTO,
  IncidentDetailDTO,
  IncidentListQuery,
  IncidentStatus,
  IncidentSummaryDTO,
  Paginated,
} from "@hotfix/shared";
import { formatShortId, incidentListQuerySchema } from "@hotfix/shared";
import { badRequest, notFound } from "../../lib/errors";
import { logActivity } from "../activity/activity.service";
import { lockIncident, settleWaitingStage } from "../fixes/fixes.service";
import { enqueue } from "../jobs/queue";
import {
  incidentSummaryInclude,
  toActivityDTO,
  toAnalysisDTO,
  toEventDTO,
  toFixDTO,
  toIncidentSummaryDTO,
} from "./incidents.mapper";
import { relatedIncidents } from "./related";

function encodeCursor(lastSeenAt: Date, id: string) {
  return Buffer.from(`${lastSeenAt.toISOString()}|${id}`).toString("base64url");
}
function decodeCursor(cursor: string): { lastSeenAt: Date; id: string } | null {
  const [ts, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const d = ts ? new Date(ts) : null;
  return d && id && !Number.isNaN(d.getTime()) ? { lastSeenAt: d, id } : null;
}

export async function listIncidents(
  workspaceId: string,
  rawQuery: IncidentListQuery,
): Promise<Paginated<IncidentSummaryDTO>> {
  const query = incidentListQuerySchema.parse(rawQuery);
  const and: Prisma.IncidentWhereInput[] = [{ workspaceId }];
  if (query.projectId) and.push({ projectId: query.projectId });
  if (query.status) and.push({ status: query.status });
  if (query.severity) and.push({ severity: query.severity });
  if (query.q) {
    const shortId = /^HF-([0-9A-Z]+)$/i.exec(query.q.trim());
    and.push({
      OR: [
        { title: { contains: query.q, mode: "insensitive" } },
        { message: { contains: query.q, mode: "insensitive" } },
        { culprit: { contains: query.q, mode: "insensitive" } },
        ...(shortId ? [{ seq: Number.parseInt(shortId[1]!, 36) }] : []),
      ],
    });
  }
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    if (!c) throw badRequest("Invalid cursor");
    and.push({
      OR: [{ lastSeenAt: { lt: c.lastSeenAt } }, { lastSeenAt: c.lastSeenAt, id: { lt: c.id } }],
    });
  }

  const rows = await prisma.incident.findMany({
    where: { AND: and },
    orderBy: [{ lastSeenAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    include: incidentSummaryInclude,
  });
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toIncidentSummaryDTO),
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.lastSeenAt, last.id) : null,
  };
}

export async function getIncidentDetail(
  workspaceId: string,
  id: string,
): Promise<IncidentDetailDTO> {
  const incident = await prisma.incident.findFirst({
    where: { id, workspaceId },
    include: {
      ...incidentSummaryInclude,
      project: true,
      analyses: { orderBy: { createdAt: "desc" }, take: 1 },
      fixes: { orderBy: { createdAt: "desc" }, take: 1 },
      events: { orderBy: { occurredAt: "desc" }, take: 1 },
      activities: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!incident) throw notFound("Incident");
  const fix = incident.fixes[0] ?? null;
  const related = await relatedIncidents(incident);
  return {
    ...toIncidentSummaryDTO({ ...incident, fixes: fix?.prUrl ? [fix] : [] }),
    fingerprint: incident.fingerprint,
    analysis: incident.analyses[0] ? toAnalysisDTO(incident.analyses[0]) : null,
    fix: fix ? toFixDTO(fix) : null,
    latestEvent: incident.events[0] ? toEventDTO(incident.events[0]) : null,
    activity: incident.activities.map(toActivityDTO),
    repo: {
      owner: incident.project.repoOwner,
      name: incident.project.repoName,
      defaultBranch: incident.project.defaultBranch,
    },
    requireCi: incident.project.requireCi,
    related: related.map((r) => ({
      id: r.id,
      shortId: formatShortId(r.seq),
      title: r.title,
      kind: r.kind,
      status: r.status,
      stage: r.stage,
    })),
  };
}

export async function listIncidentEvents(
  workspaceId: string,
  incidentId: string,
  limit = 20,
): Promise<EventDTO[]> {
  const incident = await prisma.incident.findFirst({
    where: { id: incidentId, workspaceId },
    select: { id: true },
  });
  if (!incident) throw notFound("Incident");
  const events = await prisma.event.findMany({
    where: { incidentId },
    orderBy: { occurredAt: "desc" },
    take: Math.min(limit, 50),
  });
  return events.map(toEventDTO);
}

export async function setIncidentStatus(
  workspaceId: string,
  id: string,
  status: IncidentStatus,
  actor: string,
): Promise<IncidentDetailDTO> {
  await changeIncidentStatus(workspaceId, id, status, actor);
  return getIncidentDetail(workspaceId, id);
}

/**
 * True when this call changed the status. One step, so two clicks at once change it, log it and
 * notify about it only once.
 */
async function changeIncidentStatus(
  workspaceId: string,
  id: string,
  status: IncidentStatus,
  actor: string,
): Promise<boolean> {
  const incident = await prisma.incident.findFirst({ where: { id, workspaceId } });
  if (!incident) throw notFound("Incident");
  if (incident.status === status) return false;
  const changed = await prisma.$transaction(async (tx) => {
    // Lock first: taking the full lock after the update would upgrade the row lock and can
    // deadlock with a job adding an activity to this incident.
    if (status === "open") await lockIncident(tx, id);
    const { count } = await tx.incident.updateMany({
      where: { id, status: { not: status } },
      data: { status, resolvedAt: status === "resolved" ? new Date() : null },
    });
    if (!count) return false;
    // PRs can close or fail CI while an incident is resolved; on reopen, its stage catches up
    // with the PRs it has now.
    if (status === "open") await settleWaitingStage(tx, id, ["pr_open", "needs_human"]);
    return true;
  });
  if (changed) {
    const verb = { open: "reopened", resolved: "resolved", ignored: "ignored" }[status];
    await logActivity(id, `incident.${verb}` as "incident.resolved", `Marked as ${status}`, {
      actor,
    });
    // Closes the matching PagerDuty incident (chat apps skip "resolved").
    if (status !== "open") await enqueue("notify", { incidentId: id, kind: "resolved" });
  }
  return changed;
}

export async function requestReanalysis(workspaceId: string, id: string, actor: string) {
  const incident = await prisma.incident.findFirst({ where: { id, workspaceId } });
  if (!incident) throw notFound("Incident");
  // One step, so a double click can't queue two analyses. Asking for a new analysis of a
  // resolved or ignored incident reopens it: an analysis stops before any patch on an incident
  // that isn't open.
  const { count } = await prisma.incident.updateMany({
    where: { id, stage: { notIn: ["queued", "analyzing", "fixing", "reproducing"] } },
    data: { stage: "queued", status: "open", resolvedAt: null },
  });
  if (!count) throw badRequest("Hotfix is already working on this incident");
  await logActivity(
    id,
    "analysis.started",
    incident.status === "open"
      ? "Re-analysis requested"
      : `Reopened (was ${incident.status}) and re-analysis requested`,
    { actor },
  );
  await enqueue("analyze_incident", { incidentId: id });
  return getIncidentDetail(workspaceId, id);
}

export async function deleteIncident(workspaceId: string, id: string) {
  const incident = await prisma.incident.findFirst({
    where: { id, workspaceId },
    select: { id: true },
  });
  if (!incident) throw notFound("Incident");
  await prisma.incident.delete({ where: { id } });
}

/** Resolve from a button or link. True when it was still unresolved before this call. */
export async function resolveFromNotification(
  workspaceId: string,
  id: string,
  actor: string,
): Promise<boolean> {
  return changeIncidentStatus(workspaceId, id, "resolved", actor);
}
