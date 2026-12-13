import { type Fix, prisma } from "@hotfix/db";
import type { ActionLinkDTO } from "@hotfix/shared";
import { appUrl } from "../../config/env";
import { captureForWorkspace } from "../../lib/analytics";
import { signToken, verifyToken } from "../../lib/crypto";
import { badRequest, HttpError, notFound } from "../../lib/errors";
import { assertSubscribed } from "../billing/billing.service";
import { dismissFix, mergeFix, requestOpenPullRequest } from "../fixes/fixes.service";
import {
  incidentSummaryInclude,
  toFixDTO,
  toIncidentSummaryDTO,
} from "../incidents/incidents.mapper";
import { resolveFromNotification } from "../incidents/incidents.service";
import { ciAllowsMerge } from "../notifications/message";

export type ActionKind = ActionLinkDTO["action"];
interface ActionPayload {
  a: ActionKind;
  i: string;
  f?: string;
  w: string;
}

const TTL_SECONDS = 7 * 24 * 60 * 60;

/** Signed one-click link (for Slack/Discord/email) that opens a confirm page in the dashboard. */
export function actionUrl(
  action: ActionKind,
  workspaceId: string,
  incidentId: string,
  fixId?: string,
): string {
  const token = signToken<ActionPayload>(
    { a: action, i: incidentId, f: fixId, w: workspaceId },
    TTL_SECONDS,
  );
  return `${appUrl}/a/${token}`;
}

function decode(token: string): ActionPayload & { exp: number } {
  const payload = verifyToken<ActionPayload>(token);
  if (!payload) throw new HttpError(410, "link_expired", "This link is invalid or has expired");
  return payload;
}

function unavailableReason(
  action: ActionKind,
  status: string,
  stage: string,
  fix: Fix | null,
  requireCi: boolean,
) {
  if (action === "resolve")
    return status === "resolved" ? "This incident is already resolved." : null;
  if (!fix) return "There is no patch available for this action.";
  if (["merged", "dismissed", "closed"].includes(fix.status))
    return `This patch was already ${fix.status}.`;
  if (fix.actionClaim && fix.actionClaimAt && Date.now() - fix.actionClaimAt.getTime() < 120_000)
    return "Another action on this fix is in progress.";
  if (action === "open_pr") {
    if (stage === "fixing") return "The pull request is being opened.";
    if (fix.status === "pr_open") return "The pull request is already open.";
    return ["ready", "failed"].includes(fix.status) ? null : "The patch is not ready.";
  }
  if (action === "dismiss")
    return ["pr_open", "ready", "failed"].includes(fix.status)
      ? null
      : "This patch cannot be dismissed yet.";
  if (fix.status !== "pr_open" || !fix.prNumber) return "There is no open pull request to merge.";
  if (fix.ciStatus === "unknown") return null;
  if (!ciAllowsMerge(fix.ciStatus, requireCi))
    return fix.ciStatus === "pending"
      ? "CI is still running."
      : fix.ciStatus === "failed"
        ? "CI failed. Review the checks on GitHub."
        : "This project requires passing CI before merge, and no CI results came in.";
  return null;
}

export async function describeAction(token: string): Promise<ActionLinkDTO> {
  const p = decode(token);
  const incident = await prisma.incident.findFirst({
    where: { id: p.i, workspaceId: p.w },
    include: {
      ...incidentSummaryInclude,
      project: { select: { name: true, repoOwner: true, repoName: true, requireCi: true } },
      analyses: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { rootCause: true, confidence: true },
      },
    },
  });
  if (!incident) throw notFound("Incident");
  const fix =
    p.f || p.a === "open_pr"
      ? await prisma.fix.findFirst({
          where: { id: p.f, incidentId: p.i },
          orderBy: { createdAt: "desc" },
          include: { analysis: { select: { rootCause: true, confidence: true } } },
        })
      : null;
  const reason = unavailableReason(
    p.a,
    incident.status,
    incident.stage,
    fix,
    incident.project.requireCi,
  );
  const analysis = fix ? fix.analysis : incident.analyses[0];
  return {
    action: p.a,
    available: reason === null,
    unavailableReason: reason,
    rootCause: analysis?.rootCause ?? null,
    confidence: analysis?.confidence ?? null,
    repo: `${incident.project.repoOwner}/${incident.project.repoName}`,
    incident: toIncidentSummaryDTO(incident),
    fix: fix ? toFixDTO(fix) : null,
    expiresAt: new Date(p.exp * 1000).toISOString(),
  };
}

export async function executeAction(token: string, actor = "Action link"): Promise<ActionLinkDTO> {
  const p = decode(token);
  const action = await describeAction(token);
  if (!action.available) throw badRequest(action.unavailableReason!);
  await assertSubscribed(p.w);
  let acted = true;
  switch (p.a) {
    case "merge":
      if (!p.f) throw badRequest("Missing fix");
      acted = await mergeFix(p.f, actor, { via: "action_link" });
      break;
    case "dismiss":
      if (!p.f) throw badRequest("Missing fix");
      acted = await dismissFix(p.f, actor, "action_link");
      break;
    case "open_pr":
      await requestOpenPullRequest(p.w, p.i, actor, action.fix!.id);
      break;
    case "resolve":
      acted = await resolveFromNotification(p.w, p.i, actor);
      break;
  }
  // A second click that raced the first finds nothing left to do: not a new action.
  if (acted)
    captureForWorkspace(p.w, "notification_acted", { channel: "action_link", action: p.a });
  return describeAction(token);
}
