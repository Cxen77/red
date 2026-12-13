import { prisma } from "@hotfix/db";
import { formatShortId, type VerifiedEvidence } from "@hotfix/shared";
import { notFound } from "../../lib/errors";
import { fence } from "../analysis/prompt";

/** Everything Hotfix knows about an incident, loaded once for Q&A and agent hand-offs. */
export async function loadIncidentForContext(workspaceId: string, incidentId: string) {
  const incident = await prisma.incident.findFirst({
    where: { id: incidentId, workspaceId },
    include: {
      project: true,
      analyses: { where: { status: "completed" }, orderBy: { createdAt: "desc" }, take: 1 },
      fixes: { orderBy: { createdAt: "desc" }, take: 3 },
      events: { orderBy: { occurredAt: "desc" }, take: 5 },
      activities: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!incident) throw notFound("Incident");
  return incident;
}

export type IncidentForContext = Awaited<ReturnType<typeof loadIncidentForContext>>;

/** Plain-text brief of the incident. Log-derived text is fenced (it is untrusted). */
export function incidentBrief(i: IncidentForContext): string {
  const a = i.analyses[0];
  const fix = i.fixes[0];
  const latest = i.events[0];
  const lines = [
    `Incident ${formatShortId(i.seq)}: ${fence(i.title)}`,
    `Repository: ${i.project.repoOwner}/${i.project.repoName} (base branch ${i.project.defaultBranch}${i.project.pathPrefix ? `, app root ${i.project.pathPrefix}` : ""})`,
    `Status: ${i.status}, stage ${i.stage}, severity ${i.severity}, ${i.occurrences} occurrences`,
    `First seen ${i.firstSeenAt.toISOString()}, last seen ${i.lastSeenAt.toISOString()}${i.environment ? `, environment ${fence(i.environment)}` : ""}`,
    "",
    "<error>",
    fence(i.message.slice(0, 2000)),
    "</error>",
  ];
  if (latest?.stack)
    lines.push("", "<stack_trace>", fence(latest.stack.slice(0, 6000)), "</stack_trace>");
  if (a) {
    lines.push(
      "",
      `Hotfix's diagnosis (${Math.round((a.confidence ?? 0) * 100)}% confidence, ${a.category ?? "uncategorized"}):`,
      `Summary: ${a.summary ?? ""}`,
      `Root cause: ${a.rootCause ?? ""}`,
    );
    if (a.suspectCommit) lines.push(`Suspect commit: ${a.suspectCommit}`);
    if (a.manualSteps.length) lines.push(`Notes: ${a.manualSteps.join(" | ")}`);
    if (a.filesInspected.length) lines.push(`Files inspected: ${a.filesInspected.join(", ")}`);
    const evidence = Array.isArray(a.evidence) ? (a.evidence as unknown as VerifiedEvidence[]) : [];
    if (evidence.length) {
      lines.push("Evidence (checked by Hotfix against the real source; cite it when relevant):");
      for (const e of evidence)
        lines.push(
          `- [${e.verified ? "verified" : `NOT verified: ${e.reason}`}] ${fence(e.claim)} (${e.kind} ${fence(e.ref)}): ${fence(e.excerpt.slice(0, 300))}`,
        );
    }
  }
  if (fix?.diff) {
    lines.push(
      "",
      `Proposed fix (status ${fix.status}${fix.prNumber ? `, PR #${fix.prNumber}` : ""}${fix.outcome ? `, outcome ${fix.outcome}` : ""}):`,
      fix.explanation ?? "",
      "<diff>",
      fence(fix.diff.slice(0, 6000)),
      "</diff>",
    );
  }
  if (i.activities.length) {
    lines.push("", "Timeline (newest first):");
    for (const act of i.activities)
      lines.push(`- ${act.createdAt.toISOString()} ${act.type}: ${fence(act.message)}`);
  }
  return lines.join("\n");
}
