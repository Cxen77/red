import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { encryptJson } from "../../src/lib/crypto";
import {
  actionUrl,
  describeAction,
  executeAction,
} from "../../src/modules/actions/actions.service";
import { setFirstAnalysisTitle } from "../../src/modules/analysis/analysis.service";
import { dismissFix } from "../../src/modules/fixes/fixes.service";
import { notifyIncident } from "../../src/modules/notifications/notifications.service";
import { fix, incident, project, resetDb } from "./harness";

describe.skipIf(!process.env.TEST_DATABASE_URL)("incident actions", () => {
  beforeEach(resetDb);
  test("reports and enforces availability for the linked fix and incident", async () => {
    const p = await project();
    const i = await incident(p);
    const f = await fix({}, i.id);
    const token = (action: Parameters<typeof actionUrl>[0]) =>
      actionUrl(action, p.workspaceId, i.id, f.id).split("/").pop()!;
    expect((await describeAction(token("merge"))).available).toBe(true);
    await prisma.fix.update({ where: { id: f.id }, data: { ciStatus: "pending" } });
    expect((await describeAction(token("merge"))).unavailableReason).toContain("running");
    for (const status of ["closed", "merged", "dismissed"] as const) {
      await prisma.fix.update({ where: { id: f.id }, data: { status } });
      for (const action of ["merge", "dismiss", "open_pr"] as const) {
        expect((await describeAction(token(action))).unavailableReason).toContain(status);
        await expect(executeAction(token(action))).rejects.toThrow(status);
      }
    }
    await prisma.incident.update({ where: { id: i.id }, data: { status: "resolved" } });
    expect((await describeAction(token("resolve"))).available).toBe(false);
  });

  test("only the first completed diagnosis names the incident", async () => {
    const i = await incident(await project());
    await prisma.analysis.create({ data: { incidentId: i.id, status: "failed" } });
    for (const title of ["Incident title", "Fix title"]) {
      await prisma.$transaction(async (tx) => {
        await setFirstAnalysisTitle(tx, i.id, title);
        await tx.analysis.create({ data: { incidentId: i.id, status: "completed", title } });
      });
    }
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: i.id } })).title).toBe(
      "Incident title",
    );
  });

  test("merge delivery updates merged text and removes only buttons from sibling messages", async () => {
    const p = await project();
    const i = await incident(p);
    const old = await fix({ status: "dismissed" }, i.id);
    const merged = await fix({ status: "merged" }, i.id);
    await fix({}, i.id);
    const channel = await prisma.notificationChannel.create({
      data: {
        workspaceId: p.workspaceId,
        type: "telegram",
        name: "chat",
        configEnc: encryptJson({ botToken: "fake", chatId: "1" }),
        callbackSecret: "secret",
      },
    });
    for (const [id, fixId] of [
      [1, old.id],
      [2, merged.id],
      [3, null],
    ] as const) {
      await prisma.notification.create({
        data: {
          channelId: channel.id,
          incidentId: i.id,
          kind: "pr_opened",
          externalId: `1:${id}`,
          fixId,
        },
      });
    }
    const send = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(
        Response.json({ ok: true, result: { message_id: 4, chat: { id: 1 } } }),
      )
      .mockRejectedValue(new Error("Unexpected delivery"));
    try {
      await notifyIncident(i.id, "merged", merged.id);
      const markup = send.mock.calls.filter(([url]) =>
        String(url).endsWith("/editMessageReplyMarkup"),
      );
      expect(markup.map(([, init]) => JSON.parse(String(init?.body)).message_id)).toEqual([1]);
      expect(JSON.parse(String(markup[0]?.[1]?.body))).not.toHaveProperty("text");
      const edits = send.mock.calls.filter(([url]) => String(url).endsWith("/editMessageText"));
      expect(edits.map(([, init]) => JSON.parse(String(init?.body)).message_id)).toEqual([2]);
      expect(
        (await prisma.notification.findFirstOrThrow({ where: { kind: "merged" } })).fixId,
      ).toBe(merged.id);
    } finally {
      send.mockRestore();
    }
  });
  test("dismissal edits only the original Telegram keyboard and preserves links", async () => {
    const p = await project();
    const i = await incident(p);
    const f = await fix({ status: "ready", prUrl: "https://example.test/pr/1" }, i.id);
    await prisma.notificationChannel.create({
      data: {
        workspaceId: p.workspaceId,
        type: "telegram",
        name: "chat",
        configEnc: encryptJson({ botToken: "fake", chatId: "1" }),
        callbackSecret: "secret",
      },
    });
    const send = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({ ok: true, result: { message_id: 1, chat: { id: 1 } } }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true }));
    try {
      await notifyIncident(i.id, "diagnosed", f.id);
      await dismissFix(f.id, "dashboard");
      const original = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
      const keyboard = original.reply_markup.inline_keyboard;
      expect(JSON.stringify(keyboard)).toContain("callback_data");
      expect(String(send.mock.calls[1]?.[0])).toEndWith("/editMessageReplyMarkup");
      expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
        chat_id: "1",
        message_id: 1,
        reply_markup: { inline_keyboard: keyboard.slice(1) },
      });
    } finally {
      send.mockRestore();
    }
  });
  test("Slack dismissal keeps the delivered blocks even if the diagnosis has changed", async () => {
    const p = await project();
    const i = await incident(p);
    const f = await fix({ status: "ready" }, i.id);
    await prisma.notificationChannel.create({
      data: {
        workspaceId: p.workspaceId,
        type: "slack",
        name: "chat",
        configEnc: encryptJson({ botToken: "fake", channelId: "C1" }),
        callbackSecret: "secret",
      },
    });
    const send = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ ok: true, channel: "C1", ts: "1.5" }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    try {
      await notifyIncident(i.id, "diagnosed", f.id);
      await prisma.incident.update({ where: { id: i.id }, data: { title: "New title" } });
      await dismissFix(f.id, "dashboard");
      const original = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
      const actions = original.blocks.at(-1);
      expect(actions.elements.some((b: { value?: string }) => b.value)).toBe(true);
      actions.elements = actions.elements.filter((b: { url?: string }) => b.url);
      expect(String(send.mock.calls[1]?.[0])).toEndWith("/chat.update");
      expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
        channel: "C1",
        ts: "1.5",
        text: original.text,
        blocks: original.blocks,
      });
    } finally {
      send.mockRestore();
    }
  });
});
