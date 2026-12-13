import { prisma } from "@hotfix/db";
import { captureForWorkspace } from "../../lib/analytics";
import { assertSubscribed } from "../billing/billing.service";
import { dismissFix, mergeFix, requestOpenPullRequest } from "../fixes/fixes.service";
import { resolveFromNotification } from "../incidents/incidents.service";

/** Button ops shared by chat apps: m = merge, d = dismiss, p = open PR, r = resolve. */
export type ChatOp = "m" | "d" | "p" | "r";

export function parseChatAction(data: string): { op: ChatOp; id: string } | null {
  const [op, id] = data.split(":");
  if (!id || !op || !["m", "d", "p", "r"].includes(op)) return null;
  return { op: op as ChatOp, id };
}

/**
 * Run a button press from Telegram / Slack, scoped to the channel's workspace.
 * Returns the short confirmation shown to the person who pressed it.
 */
export async function runChatAction(
  workspaceId: string,
  op: ChatOp,
  id: string,
  actor: string,
  channel: "telegram" | "slack",
): Promise<string> {
  await assertSubscribed(workspaceId);
  const { reply, acted } = await runOp(workspaceId, op, id, actor, channel);
  // A second tap on a fix that's already merged or dismissed isn't a new action.
  if (acted)
    captureForWorkspace(workspaceId, "notification_acted", { channel, action: ACTION[op] });
  return reply;
}

const ACTION = { m: "merge", d: "dismiss", p: "open_pr", r: "resolve" } as const;

async function runOp(
  workspaceId: string,
  op: ChatOp,
  id: string,
  actor: string,
  channel: "telegram" | "slack",
): Promise<{ reply: string; acted: boolean }> {
  if (op === "m" || op === "d") {
    const fix = await prisma.fix.findFirst({ where: { id, incident: { workspaceId } } });
    if (!fix) throw new Error("Fix not found");
    if (op === "m") {
      return { reply: "✅ Merged", acted: await mergeFix(fix.id, actor, { via: channel }) };
    }
    return { reply: "🙈 Dismissed", acted: await dismissFix(fix.id, actor, channel) };
  }
  if (op === "p") {
    await requestOpenPullRequest(workspaceId, id, actor);
    return { reply: "🚀 Opening a pull request…", acted: true };
  }
  return { reply: "✔︎ Resolved", acted: await resolveFromNotification(workspaceId, id, actor) };
}
