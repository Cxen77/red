import { type Incident, prisma } from "@hotfix/db";
import type { StackFrame } from "@hotfix/shared";

/** How far apart two incidents on one route may start and still be the same problem. */
export const RELATED_WINDOW_MS = 60 * 60_000;

/**
 * Other incidents on the same route around the same time: an error-rate spike and the errors
 * behind it, or a slowdown and the timeouts it causes. Newest first.
 */
export async function relatedIncidents(
  incident: Pick<Incident, "id" | "projectId" | "route" | "firstSeenAt" | "lastSeenAt">,
  take = 5,
) {
  if (!incident.route) return [];
  return prisma.incident.findMany({
    where: {
      projectId: incident.projectId,
      route: incident.route,
      id: { not: incident.id },
      status: { not: "ignored" },
      lastSeenAt: { gte: new Date(incident.firstSeenAt.getTime() - RELATED_WINDOW_MS) },
      firstSeenAt: { lte: new Date(incident.lastSeenAt.getTime() + RELATED_WINDOW_MS) },
    },
    orderBy: { lastSeenAt: "desc" },
    take,
    include: { events: { orderBy: { occurredAt: "desc" }, take: 1 } },
  });
}

export type RelatedIncident = Awaited<ReturnType<typeof relatedIncidents>>[number];

/** A spike or slowdown has no stack trace; the errors on its route often do. */
export function borrowedFrames(related: RelatedIncident[]): StackFrame[] {
  for (const r of related) {
    const frames = (r.events[0]?.frames as unknown as StackFrame[] | null) ?? [];
    if (r.kind === "error" && frames.length) return frames;
  }
  return [];
}
