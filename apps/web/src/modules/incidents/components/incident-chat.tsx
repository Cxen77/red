"use client";

import type { IncidentDetailDTO } from "@hotfix/shared";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { SectionHeading } from "@/components/app/primitives";
import { LogoMark } from "@/components/common/logo";
import { MarkdownText } from "@/components/common/markdown-text";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api-client";
import { useAskIncident, useIncidentMessages } from "../hooks/use-incidents";

function suggestionsFor(incident: IncidentDetailDTO): string[] {
  const fix = incident.fix != null && incident.fix.status !== "dismissed" ? incident.fix : null;
  // Three questions that fit where the incident is, so they fit on one line.
  if (incident.status !== "open" || fix?.status === "merged")
    return [
      "What caused this, in short?",
      "Could the same bug exist elsewhere?",
      "What should we test next time?",
    ];
  if (fix)
    return [
      "Is the proposed fix safe to merge?",
      "Who is affected, and how badly?",
      "Why did this start now?",
    ];
  return [
    "Why did this start now?",
    "Who is affected, and how badly?",
    incident.kind === "error" ? "What would a fix look like?" : "Is this still happening?",
  ];
}

/** "Ask about this incident": answers grounded in the error, diagnosis, diff and timeline. */
export function IncidentChat({ incident }: { incident: IncidentDetailDTO }) {
  const messages = useIncidentMessages(incident.id);
  const ask = useAskIncident(incident.id);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  // Only follow the thread once the user has asked something here. Scrolling on load would drag
  // the page past the diagnosis to an old conversation at the bottom.
  const following = useRef(false);
  const list = messages.data ?? [];

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the thread grows
  useEffect(() => {
    if (following.current) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [list.length, pending]);

  function send(text: string) {
    const content = text.trim();
    if (!content || ask.isPending) return;
    following.current = true;
    setPending(content);
    setDraft("");
    ask.mutate(content, { onSettled: () => setPending(null) });
  }

  return (
    <section>
      <SectionHeading quiet title="Ask about this incident" />
      <div className="max-h-[560px] space-y-5 overflow-y-auto py-5 scrollbar-thin">
        {list.length === 0 && !pending && (
          <div className="flex flex-wrap gap-1.5">
            {suggestionsFor(incident).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => send(q)}
                className="press rounded-full bg-white/[0.04] px-3 py-1.5 text-[12.5px] text-muted-foreground shadow-[0_0_0_1px_rgb(255_255_255/0.06)] hover:bg-white/[0.07] hover:text-foreground"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {list.map((m) => (
          <Bubble key={m.id} from={m.role} content={m.content} />
        ))}
        {pending && (
          <>
            <Bubble from="user" content={pending} />
            <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
              <span className="flex size-5 items-center justify-center">
                <Spinner className="size-3.5" />
              </span>
              Reading the incident…
            </div>
          </>
        )}
        {ask.isError && <p className="text-[13px] text-warning">{errorMessage(ask.error)}</p>}
        <div ref={endRef} />
      </div>
      <form
        className="group/composer flex items-end gap-2 rounded-xl bg-card p-1.5 pl-3 shadow-[0_0_0_1px_rgb(255_255_255/0.07)] transition-shadow duration-150 focus-within:shadow-[0_0_0_1px_rgb(255_255_255/0.14),0_0_0_4px_rgb(255_255_255/0.03)]"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
          placeholder="Ask anything about this error, the diagnosis or the fix…"
          rows={1}
          maxLength={2000}
          className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[13.5px] text-foreground outline-none placeholder:text-faint"
          aria-label="Question"
        />
        <Button
          variant="secondary"
          type="submit"
          size="icon-sm"
          disabled={!draft.trim() || ask.isPending}
          aria-label="Send"
        >
          <ArrowUpIcon weight="bold" />
        </Button>
      </form>
    </section>
  );
}

function Bubble({ from: role, content }: { from: "user" | "assistant"; content: string }) {
  if (role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-white/[0.07] px-3.5 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground">
          {content}
        </div>
      </div>
    );
  }
  // Answers read like the rest of the page, not like a box inside a box.
  return (
    <div className="flex gap-3">
      <span
        aria-hidden
        className="mt-px flex size-5 shrink-0 items-center justify-center rounded-md bg-mint/12 text-mint"
      >
        <LogoMark className="size-3" />
      </span>
      <MarkdownText text={content} className="min-w-0 flex-1 text-[13.5px] text-foreground/85" />
    </div>
  );
}
