"use client";

import type { IncidentDetailDTO } from "@hotfix/shared";
import {
  ArrowSquareOutIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  TextAlignLeftIcon,
  XIcon,
} from "@phosphor-icons/react";
import { SectionHeading } from "@/components/app/primitives";
import { CodePanel, filesFromDiff } from "@/components/common/code-panel";
import { MarkdownText } from "@/components/common/markdown-text";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";
import { useUiStore } from "@/stores/ui-store";
import {
  useDismissFix,
  useMergeFix,
  useOpenPullRequest,
  useSyncPullRequest,
} from "../hooks/use-incidents";
import { VerificationPanel } from "./verification-panel";

type Fix = NonNullable<IncidentDetailDTO["fix"]>;

function fixFacts(incident: IncidentDetailDTO, fix: Fix) {
  const unverified = fix.reproduction !== null && fix.reproduction.status !== "reproduced";
  const ciPassed = fix.ciStatus === "passed";
  // With "Require passing CI before merge" off, a PR without CI results can still be merged.
  const canMerge =
    ciPassed ||
    (!incident.requireCi &&
      (fix.ciStatus === null || fix.ciStatus === "none" || fix.ciStatus === "unknown"));
  return { unverified, ciPassed, canMerge };
}

/**
 * The one thing to do next with the fix (merge, open the PR, re-check CI), or nothing.
 * Lives in the outcome card at the top of the page; everything else stays secondary.
 */
export function FixPrimaryAction({ incident }: { incident: IncidentDetailDTO }) {
  const fix = incident.fix;
  const openPr = useOpenPullRequest(incident.id);
  const merge = useMergeFix(incident.id);
  const sync = useSyncPullRequest(incident.id);
  if (!fix || fix.status === "dismissed") return null;
  const { unverified, ciPassed, canMerge } = fixFacts(incident, fix);
  const busy = openPr.isPending || sync.isPending || merge.isPending || incident.stage === "fixing";

  if (fix.status === "ready" || fix.status === "failed")
    return (
      <Button
        variant={unverified ? "ghost" : "inverse"}
        size="sm"
        onClick={() => openPr.mutate(undefined)}
        disabled={busy || incident.stage === "reproducing"}
      >
        {busy ? <Spinner /> : <GitPullRequestIcon />}
        {incident.stage === "fixing"
          ? "Opening PR…"
          : unverified
            ? "Open PR anyway"
            : "Open pull request"}
      </Button>
    );
  if (fix.status !== "pr_open") return null;
  if (fix.ciStatus === "pending")
    return (
      <Button variant="outline" size="sm" disabled>
        <Spinner /> Waiting for CI
      </Button>
    );
  // Failed CI, or no CI results on a project that requires them: re-checking says why (and
  // picks up a merge or new checks made on GitHub).
  if (fix.ciStatus === "failed" || !canMerge)
    return (
      <Button variant="outline" size="sm" disabled={busy} onClick={() => sync.mutate(undefined)}>
        {fix.ciStatus === "failed" ? "Sync pull request" : "Check CI again"}
      </Button>
    );
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant={ciPassed && !unverified ? "inverse" : "outline"} size="sm" disabled={busy}>
          {merge.isPending ? <Spinner /> : <GitMergeIcon />}
          {!ciPassed
            ? "Merge without CI results"
            : unverified
              ? "Merge unverified fix"
              : "Merge PR"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Squash-merge PR #{fix.prNumber}?</AlertDialogTitle>
          <AlertDialogDescription>
            This merges into <span className="font-mono">{incident.repo.defaultBranch}</span> on{" "}
            <span className="font-mono">
              {incident.repo.owner}/{incident.repo.name}
            </span>
            .{" "}
            {unverified &&
              "IncidentLens couldn't prove this patch fixes the incident, so read the diff before you merge. "}
            The incident stays open until a release with the fix runs without the error. Branch
            protection and required checks still apply.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => merge.mutate(undefined)}>
            {ciPassed ? "Merge" : "Merge without CI results"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function FixCard({ incident }: { incident: IncidentDetailDTO }) {
  const fix = incident.fix;
  const wrap = useUiStore((s) => s.wrapCode);
  const toggleWrap = useUiStore((s) => s.toggleWrapCode);
  const dismiss = useDismissFix(incident.id);

  if (!fix || fix.status === "dismissed") return null;
  const busy = dismiss.isPending || incident.stage === "fixing";

  return (
    <section>
      <SectionHeading
        quiet
        title={fix.status === "merged" ? "Fix" : "Proposed fix"}
        meta={
          fix.prNumber ? (
            <span className="font-mono text-[12px]">PR #{fix.prNumber}</span>
          ) : fix.status === "closed" ? (
            "Closed"
          ) : undefined
        }
        actions={
          <>
            {fix.prUrl && (
              <Button asChild variant="ghost" size="sm">
                <a href={fix.prUrl} target="_blank" rel="noreferrer">
                  <ArrowSquareOutIcon /> GitHub
                </a>
              </Button>
            )}
            {(fix.status === "ready" || fix.status === "pr_open" || fix.status === "failed") && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" disabled={busy}>
                    <XIcon /> Dismiss
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Dismiss this patch?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {fix.status === "pr_open"
                        ? `PR #${fix.prNumber} will be closed and its branch deleted. The diagnosis stays.`
                        : "The patch will be discarded. The diagnosis stays and you can re-analyze later."}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep it</AlertDialogCancel>
                    <AlertDialogAction onClick={() => dismiss.mutate(undefined)}>
                      Dismiss
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </>
        }
      />
      <div className="space-y-4 pt-3">
        {fix.error && (
          <p className="rounded-lg bg-destructive/[0.06] px-3 py-2 text-sm text-destructive">
            {fix.error}
          </p>
        )}
        {fix.explanation && (
          <MarkdownText
            text={fix.explanation}
            className="text-[14px] text-foreground/90 [&_code]:bg-transparent [&_code]:px-0 [&_code]:text-[0.92em] [&_code]:font-normal [&_code]:text-inherit"
          />
        )}
        <VerificationPanel fix={fix} />
        {fix.diff && (
          <CodePanel
            key={fix.id}
            files={filesFromDiff(fix.diff)}
            defaultMode="diff"
            wrap={wrap}
            height={420}
            toolbar={
              <Toggle
                size="sm"
                pressed={wrap}
                onPressedChange={toggleWrap}
                aria-label="Wrap lines"
                className="t-12 gap-1 px-2 text-muted-foreground"
              >
                <TextAlignLeftIcon /> Wrap
              </Toggle>
            }
          />
        )}
        {fix.branch && (
          <p className="truncate font-mono text-[11.5px] text-muted-foreground" title={fix.branch}>
            branch <span className="text-foreground/80">{fix.branch}</span>
          </p>
        )}
      </div>
    </section>
  );
}
