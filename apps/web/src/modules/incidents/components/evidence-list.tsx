"use client";

import type { AnalysisDTO, IncidentDetailDTO, TraceStep, VerifiedEvidence } from "@hotfix/shared";
import {
  ArrowUpRightIcon,
  CaretRightIcon,
  CheckCircleIcon,
  CpuIcon,
  FileCodeIcon,
  GitCommitIcon,
  ListChecksIcon,
  PulseIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { CodeSnippet } from "@/components/common/code-snippet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

type Repo = IncidentDetailDTO["repo"];

function sourceLink(e: VerifiedEvidence, repo: Repo): string | null {
  const base = `https://github.com/${repo.owner}/${repo.name}`;
  if (e.kind === "commit" && /^[0-9a-f]{7,40}$/i.test(e.ref)) return `${base}/commit/${e.ref}`;
  if (e.kind === "file") {
    const m = /^(.+):(\d+)-(\d+)$/.exec(e.ref);
    if (m)
      return `${base}/blob/${encodeURIComponent(repo.defaultBranch)}/${m[1]}#L${m[2]}${m[3] !== m[2] ? `-L${m[3]}` : ""}`;
  }
  return null;
}

function refLabel(e: VerifiedEvidence): string {
  if (e.kind === "commit") return e.ref.slice(0, 7);
  if (e.kind === "file") return e.ref.replace(/:(\d+)-\1$/, ":$1");
  return e.kind === "log" ? "log line" : "event";
}

const KIND_ICON = {
  file: FileCodeIcon,
  commit: GitCommitIcon,
  event: PulseIcon,
  log: PulseIcon,
} as const;

function snippetFor(e: VerifiedEvidence) {
  const lines = (e.excerpt ?? "").replace(/\n+$/, "").split("\n");
  const diff = e.kind === "commit" && lines.every((l) => l === "" || /^[+\- ]/.test(l));
  const m = e.kind === "file" ? /^(.+):(\d+)(?:-\d+)?$/.exec(e.ref) : null;
  return { diff, path: m?.[1] ?? e.ref, startLine: m ? Number(m[2]) : undefined };
}

export function EvidenceList({ analysis, repo }: { analysis: AnalysisDTO; repo: Repo }) {
  const items = analysis.evidence;
  if (items.length === 0) return null;
  const ok = items.filter((e) => e.verified).length;
  return (
    <section aria-label="Evidence">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="t-13 font-medium text-foreground">Evidence</h3>
        <span className={cn("t-12", ok === items.length ? "text-faint" : "text-warning")}>
          {ok === items.length
            ? `All ${items.length} checked against your code`
            : `${ok} of ${items.length} checked against your code`}
        </span>
      </div>
      <ol>
        {items.map((e, i) => {
          const Icon = KIND_ICON[e.kind];
          const href = sourceLink(e, repo);
          const snippet = snippetFor(e);
          const last = i === items.length - 1;
          return (
            <li key={`${e.ref}-${i}`} className="relative flex gap-3">
              {/* The rail ties the checks into one chain of reasoning. */}
              {!last && (
                <span
                  aria-hidden
                  className="absolute top-6 bottom-1 left-[7.5px] w-px bg-white/[0.07]"
                />
              )}
              {e.verified ? (
                <CheckCircleIcon
                  weight="fill"
                  className="relative mt-[3px] size-4 shrink-0 text-muted-foreground"
                  aria-label="Verified"
                />
              ) : (
                <WarningCircleIcon
                  weight="fill"
                  className="relative mt-[3px] size-4 shrink-0 text-warning"
                  aria-label="Not verified"
                />
              )}
              <div className={cn("min-w-0 flex-1", !last && "pb-5")}>
                <p className="t-14 leading-[1.5] text-pretty text-foreground">{e.claim}</p>
                {!e.verified && <p className="t-12 mt-1 text-warning">{e.reason}</p>}
                {e.excerpt ? (
                  <CodeSnippet
                    className="mt-2.5"
                    code={e.excerpt}
                    path={snippet.path}
                    startLine={snippet.startLine}
                    diff={snippet.diff}
                    header={<SourceRef e={e} href={href} Icon={Icon} />}
                  />
                ) : (
                  <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[11.5px] text-faint">
                    <SourceRef e={e} href={href} Icon={Icon} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function SourceRef({
  e,
  href,
  Icon,
}: {
  e: VerifiedEvidence;
  href: string | null;
  Icon: (typeof KIND_ICON)[keyof typeof KIND_ICON];
}) {
  return (
    <>
      <Icon className="size-3.5 shrink-0" />
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="group/ref inline-flex min-w-0 items-center gap-1 truncate text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          <span className="truncate">{refLabel(e)}</span>
          <ArrowUpRightIcon className="size-3 shrink-0 opacity-60 transition-opacity duration-150 group-hover/ref:opacity-100" />
        </a>
      ) : (
        <span className="truncate">{refLabel(e)}</span>
      )}
    </>
  );
}

const STEP_ICON: Record<TraceStep["kind"], typeof FileCodeIcon> = {
  file: FileCodeIcon,
  commit: GitCommitIcon,
  event: PulseIcon,
  model: CpuIcon,
  check: ListChecksIcon,
};

export function WhatIncidentLensChecked({
  trace,
  footer,
}: {
  trace: TraceStep[];
  /** Extra detail shown when open (model, time, tokens). */
  footer?: React.ReactNode;
}) {
  if (trace.length === 0 && !footer) return null;
  return (
    <Collapsible>
      <CollapsibleTrigger className="group t-12 flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground">
        <CaretRightIcon className="size-3 transition-transform group-data-[state=open]:rotate-90" />
        How IncidentLens diagnosed this{trace.length ? ` (${trace.length} steps)` : ""}
      </CollapsibleTrigger>
      <CollapsibleContent>
        {footer && <div className="mt-2 pl-4">{footer}</div>}
        <ol className="mt-2 grid gap-1 border-l border-border/70 pl-3">
          {trace.map((s, i) => {
            const Icon = STEP_ICON[s.kind];
            return (
              <li key={`${s.label}-${i}`} className="flex items-start gap-2 text-xs">
                <Icon className="mt-px size-3.5 shrink-0 text-faint" />
                <span className="min-w-0 flex-1">
                  <span className="text-muted-foreground">{s.label}</span>
                  {s.detail && (
                    <span className="ml-1.5 font-mono text-[11px] break-words text-faint">
                      {s.detail}
                    </span>
                  )}
                </span>
                {s.ms != null && s.ms > 0 && (
                  <span className="shrink-0 font-mono text-[11px] text-faint tabular-nums">
                    {s.ms >= 1000 ? `${(s.ms / 1000).toFixed(1)}s` : `${s.ms}ms`}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}
