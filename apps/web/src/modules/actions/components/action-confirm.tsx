"use client";

import { plainDashes, truncate } from "@hotfix/shared";
import { CheckCircleIcon } from "@phosphor-icons/react";
import { formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";
import { useParams } from "next/navigation";
import { DiffViewer } from "@/components/common/diff-viewer";
import { Logo } from "@/components/common/logo";
import { InlineMarkdown } from "@/components/common/markdown-text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api-client";
import { timeAgo } from "@/lib/format";
import { SeverityBadge, StatusBadge } from "@/modules/incidents/components/badges";
import { useActionLink, useExecuteAction } from "../hooks/use-action";

const COPY = {
  merge: {
    title: "Merge this pull request?",
    verb: "Merge pull request",
    detail:
      "Merge the patch into the base branch. The incident stays open until a release with the fix runs without the error.",
    done: "Pull request merged. Recovery is unconfirmed until a release with the fix goes live.",
  },
  dismiss: {
    title: "Dismiss this patch?",
    verb: "Dismiss patch",
    detail: "Discard this patch and close its pull request if one is open.",
    done: "Patch dismissed.",
  },
  open_pr: {
    title: "Open a pull request?",
    verb: "Open pull request",
    detail: "Create a pull request so your team can review the proposed changes.",
    done: "Pull request requested. Follow its progress in the dashboard.",
  },
  resolve: {
    title: "Resolve this incident?",
    verb: "Mark resolved",
    detail: "Mark the incident as resolved in the dashboard.",
    done: "Incident resolved.",
  },
} as const;

export function ActionConfirm() {
  const { token } = useParams<{ token: string }>();
  const link = useActionLink(token);
  const exec = useExecuteAction(token);
  const action = link.data;
  const copy = action && COPY[action.action];
  const incident = action?.incident;
  const fix = action?.fix;
  const valid = (value?: string | null): value is string =>
    !!value && !Number.isNaN(new Date(value).getTime());
  const date = (value?: string | null) =>
    valid(value) ? (
      <time dateTime={value} title={new Date(value).toLocaleString()}>
        {timeAgo(value)}
      </time>
    ) : null;
  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:py-14">
      <div className="mx-auto w-full max-w-[752px]">
        <div className="mb-6">
          <Logo />
        </div>
        <article className="surface-card min-w-0 overflow-hidden rounded-xl bg-card">
          {link.isLoading ? (
            <div
              role="status"
              aria-busy="true"
              aria-label="Loading action"
              className="space-y-6 p-6 sm:p-8"
            >
              <Skeleton className="h-9 w-2/3" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-32" />
              <Skeleton className="h-44" />
              <Skeleton className="h-11 w-36" />
            </div>
          ) : !action || !incident || !copy ? (
            <section className="p-6 sm:p-8">
              <h1 className="text-2xl font-medium">This link can't be used</h1>
              <p role="status" className="mt-2 text-muted-foreground">
                {errorMessage(link.error)}
              </p>
            </section>
          ) : (
            <>
              <header className="border-b border-border p-5 sm:p-8">
                <h1 className="text-3xl font-medium tracking-tight">
                  {exec.isSuccess
                    ? "Action completed"
                    : !action.available
                      ? "Action unavailable"
                      : action.action === "merge" && fix?.prNumber
                        ? `Merge PR #${fix.prNumber}?`
                        : copy.title}
                </h1>
                <p role="status" className="mt-3 flex items-center gap-2 text-muted-foreground">
                  {exec.isSuccess && <CheckCircleIcon className="shrink-0 text-mint" />}
                  {exec.isSuccess ? copy.done : (action.unavailableReason ?? copy.detail)}
                </p>
              </header>
              <section className="space-y-5 p-5 sm:p-8">
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      {incident.shortId}
                    </span>
                    <SeverityBadge severity={incident.severity} />
                    <StatusBadge status={incident.status} />
                  </div>
                  <h2 className="break-words text-xl font-medium">{plainDashes(incident.title)}</h2>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
                  {[
                    ["Project", incident.projectName],
                    ["Repository", action.repo],
                    [
                      "Occurrences",
                      `${incident.occurrences} ${incident.occurrences === 1 ? "event" : "events"}`,
                    ],
                    ["First seen", date(incident.firstSeenAt)],
                    ["Last seen", date(incident.lastSeenAt)],
                    ["CI", fix?.ciStatus === "unknown" ? "Unknown" : fix?.ciStatus],
                    [
                      "Confidence",
                      action.confidence == null ? null : `${Math.round(action.confidence * 100)}%`,
                    ],
                    [
                      "Pull request",
                      fix?.prUrl && (
                        <a key="pr" href={fix.prUrl} className="text-mint underline">
                          PR #{fix.prNumber}
                        </a>
                      ),
                    ],
                  ].map(
                    ([label, value]) =>
                      value && (
                        <div key={String(label)} className="min-w-0">
                          <dt className="text-xs text-muted-foreground">{label}</dt>
                          <dd className="mt-1 break-words">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
                {action.rootCause && (
                  <div>
                    <h3 className="mb-1 font-medium">Root cause</h3>
                    <p className="break-words text-sm leading-relaxed text-muted-foreground">
                      <InlineMarkdown text={truncate(action.rootCause, 500)} />
                    </p>
                  </div>
                )}
              </section>
              {fix?.diff && action.action !== "resolve" && (
                <div className="max-h-[28rem] overflow-auto border-y border-border">
                  <DiffViewer diff={fix.diff} />
                </div>
              )}
              <footer className="border-t border-border bg-muted/20 p-5 sm:px-8">
                {exec.isError && (
                  <p role="alert" className="mb-3 text-sm text-destructive">
                    {errorMessage(exec.error)}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {action.available && !exec.isSuccess && (
                    <Button
                      size="lg"
                      className="min-h-11"
                      variant={action.action === "dismiss" ? "destructive" : "default"}
                      onClick={() => exec.mutate()}
                      disabled={exec.isPending}
                    >
                      {exec.isPending && <Spinner />}
                      {action.action === "merge" && fix?.ciStatus === "none"
                        ? "Merge (untested)"
                        : copy.verb}
                    </Button>
                  )}
                  {fix?.prUrl && (
                    <Button asChild variant="outline" className="min-h-11">
                      <a href={fix.prUrl}>View PR</a>
                    </Button>
                  )}
                  <Button asChild variant="ghost" className="min-h-11">
                    <Link href={`/incidents/${incident.id}`}>Open in dashboard</Link>
                  </Button>
                </div>
                {valid(action.expiresAt) && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    Link expires{" "}
                    <time
                      dateTime={action.expiresAt}
                      title={new Date(action.expiresAt).toLocaleString()}
                    >
                      {formatDistanceToNowStrict(new Date(action.expiresAt), { addSuffix: true })}
                    </time>
                  </p>
                )}
              </footer>
            </>
          )}
        </article>
      </div>
    </main>
  );
}
