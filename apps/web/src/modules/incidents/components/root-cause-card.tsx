"use client";

import type { IncidentDetailDTO } from "@hotfix/shared";
import { plainDashes } from "@hotfix/shared";
import { ArrowClockwiseIcon, GitCommitIcon, WarningIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { SectionHeading } from "@/components/app/primitives";
import { InlineMarkdown, MarkdownText } from "@/components/common/markdown-text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { compactNumber, percent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isWorking, useReanalyze } from "../hooks/use-incidents";
import { EvidenceList, WhatIncidentLensChecked } from "./evidence-list";

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 [&:not(:first-child)]:before:text-white/20 [&:not(:first-child)]:before:content-['·']">
      <dt className="sr-only">{label}</dt>
      <dd className="inline-flex items-center gap-1">{children}</dd>
    </div>
  );
}

export function RootCauseCard({ incident }: { incident: IncidentDetailDTO }) {
  const reanalyze = useReanalyze(incident.id);
  const a = incident.analysis;
  const working = isWorking(incident.stage) && incident.stage !== "fixing";
  const commitUrl = (sha: string) =>
    `https://github.com/${incident.repo.owner}/${incident.repo.name}/commit/${sha}`;

  return (
    <section>
      <SectionHeading
        quiet
        title={
          incident.fix?.reproduction && incident.fix.reproduction.status !== "reproduced"
            ? "Likely cause"
            : "Root cause"
        }
        actions={
          <Button
            variant="ghost"
            size="xs"
            onClick={() => reanalyze.mutate(undefined)}
            disabled={working || reanalyze.isPending}
          >
            {reanalyze.isPending ? <Spinner /> : <ArrowClockwiseIcon />} Re-analyze
          </Button>
        }
      />

      {working ? (
        <div className="space-y-3 py-4">
          <div className="flex items-center gap-2 text-sm text-warning">
            <Spinner />{" "}
            {incident.stage === "queued"
              ? "Queued. Picking this up in a moment…"
              : "Reading your code, stack trace and recent commits…"}
          </div>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : !a ? (
        <div className="py-4 text-sm text-muted-foreground">
          {incident.kind === "error"
            ? "Not analyzed yet. IncidentLens analyzes new incidents automatically when “Auto-analyze” is on for the project."
            : "Detected from request metrics. IncidentLens diagnoses these on its own when they follow a deploy; use Re-analyze to ask it now."}
        </div>
      ) : a.status === "failed" ? (
        <div className="py-5">
          <div className="flex items-start gap-3 rounded-lg bg-destructive/[0.06] px-4 py-3 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--destructive)_16%,transparent)]">
            <WarningIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <p className="t-14 font-medium text-foreground">The diagnosis didn't finish</p>
              <p className="t-13 mt-0.5 text-pretty text-muted-foreground">
                {plainDashes(a.error ?? "")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => reanalyze.mutate(undefined)}
                  disabled={reanalyze.isPending}
                >
                  {reanalyze.isPending ? <Spinner /> : <ArrowClockwiseIcon />} Try again
                </Button>
                {/(api key|provider|AI provider|rate limit)/i.test(a.error ?? "") && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/settings?tab=ai">Open AI settings</Link>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6 pt-3">
          <div className="space-y-2.5">
            {a.summary && (
              <p className="text-[14.5px] leading-relaxed text-pretty text-foreground/90">
                <InlineMarkdown text={a.summary} />
              </p>
            )}
            {a.rootCause && (
              <MarkdownText
                text={a.rootCause}
                className="text-[14px] text-muted-foreground [&_code]:bg-transparent [&_code]:px-0 [&_code]:text-[0.92em] [&_code]:font-normal [&_code]:text-inherit"
              />
            )}
            <dl className="t-12 flex flex-wrap items-center gap-x-1.5 gap-y-1 pt-1 text-muted-foreground">
              <Meta label="Confidence">
                {a.confidence != null ? (
                  <span
                    className={cn(a.confidence < 0.5 ? "text-warning" : "text-muted-foreground")}
                  >
                    {percent(a.confidence)} confidence
                  </span>
                ) : (
                  "confidence unknown"
                )}
              </Meta>
              <Meta label="Category">{a.category ?? "unknown"}</Meta>
              {a.suspectCommit && (
                <Meta label="Suspect commit">
                  <a
                    href={commitUrl(a.suspectCommit)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-muted-foreground transition-colors duration-150 hover:text-foreground"
                  >
                    <GitCommitIcon className="size-3.5" />
                    {a.suspectCommit.slice(0, 7)}
                  </a>
                </Meta>
              )}
            </dl>
          </div>
          <EvidenceList analysis={a} repo={incident.repo} />
          {a.manualSteps.length > 0 && (
            <div className="rounded-lg border border-white/[0.07] bg-white/[0.015] px-4 py-3">
              <div className="t-12 mb-2 font-medium text-foreground">What to do</div>
              <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground marker:text-faint">
                {a.manualSteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          <WhatIncidentLensChecked
            trace={a.trace}
            footer={
              <p className="t-12 flex flex-wrap gap-x-1.5 font-mono text-faint">
                <span>{a.model ?? "unknown model"}</span>
                {a.durationMs != null && <span>· {(a.durationMs / 1000).toFixed(1)}s</span>}
                {a.inputTokens != null && (
                  <span>
                    · {compactNumber(a.inputTokens)} in / {compactNumber(a.outputTokens ?? 0)} out
                    tokens
                  </span>
                )}
              </p>
            }
          />
        </div>
      )}
    </section>
  );
}
