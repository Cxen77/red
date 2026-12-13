"use client";

import { plainDashes } from "@hotfix/shared";
import {
  ArrowCounterClockwiseIcon,
  CaretRightIcon,
  CheckCircleIcon,
  DotsThreeVerticalIcon,
  EyeSlashIcon,
  SpeakerSlashIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { CopyButton } from "@/components/common/copy-button";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api-client";
import { compactNumber, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  useDeleteIncident,
  useIncident,
  useMuteRoute,
  useSetIncidentStatus,
} from "../hooks/use-incidents";
import { ActivityTimeline } from "./activity-timeline";
import { AgentHandoff } from "./agent-handoff";
import { QuietSeverity, StageBadge } from "./badges";
import { EventPanels } from "./event-panels";
import { FixCard } from "./fix-card";
import { IncidentChat } from "./incident-chat";
import { OutcomeCard } from "./outcome-card";
import { RootCauseCard } from "./root-cause-card";
import { RouteMetricsCard } from "./route-metrics-card";

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="t-12 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="t-12 min-w-0 truncate text-right text-foreground/85 tabular-nums">
        {children}
      </dd>
    </div>
  );
}

export function IncidentDetailView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: incident, isLoading, error } = useIncident(id);
  const setStatus = useSetIncidentStatus(id);
  const mute = useMuteRoute(id);
  const del = useDeleteIncident();

  if (isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-10" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!incident) {
    return (
      <Empty className="py-24">
        <EmptyHeader>
          <EmptyTitle>
            {error instanceof ApiError && error.status === 404
              ? "Incident not found"
              : "Couldn't load incident"}
          </EmptyTitle>
          <EmptyDescription>
            <Link href="/incidents" className="text-mint">
              Back to incidents
            </Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const latest = incident.latestEvent;
  // While a fix waits on a decision, the outcome card holds the one primary action;
  // resolving by hand moves to the overflow menu.
  const fixPending =
    incident.status === "open" &&
    !!incident.fix &&
    ["ready", "failed", "pr_open"].includes(incident.fix.status);

  return (
    <div className="mx-auto grid w-full max-w-[1320px] gap-10 px-6 pt-7 pb-20 xl:grid-cols-[minmax(0,1fr)_288px]">
      <div className="min-w-0">
        <header>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="t-12 mr-1 font-mono text-muted-foreground">{incident.shortId}</span>
              <QuietSeverity severity={incident.severity} muted={incident.status !== "open"} />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <AgentHandoff incident={incident} />
              {fixPending ? null : incident.status === "open" ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStatus.mutate("resolved")}
                  disabled={setStatus.isPending}
                >
                  <CheckCircleIcon aria-hidden />{" "}
                  {incident.stage === "merged" ? "Close incident" : "Resolve"}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStatus.mutate("open")}
                  disabled={setStatus.isPending}
                >
                  <ArrowCounterClockwiseIcon /> Reopen
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="More actions">
                    <DotsThreeVerticalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {incident.kind !== "error" && incident.route && incident.status !== "ignored" && (
                    <DropdownMenuItem onSelect={() => mute.mutate()}>
                      <SpeakerSlashIcon /> Mute this route
                    </DropdownMenuItem>
                  )}
                  {fixPending && (
                    <DropdownMenuItem onSelect={() => setStatus.mutate("resolved")}>
                      <CheckCircleIcon aria-hidden /> Resolve
                    </DropdownMenuItem>
                  )}
                  {incident.status !== "ignored" && (
                    <DropdownMenuItem onSelect={() => setStatus.mutate("ignored")}>
                      <EyeSlashIcon /> Ignore future events
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() =>
                      del.mutate(incident.id, { onSuccess: () => router.push("/incidents") })
                    }
                  >
                    <TrashIcon /> Delete incident
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="mt-4">
            <div className="min-w-0">
              <h1 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.022em] break-words">
                {plainDashes(incident.title)}
              </h1>
              <p
                className={cn(
                  "mt-2 max-w-[80ch] text-pretty text-muted-foreground",
                  // Error messages are code-ish; metric incidents describe themselves in prose.
                  incident.kind === "error"
                    ? "font-mono text-[12.5px] break-words"
                    : "t-14 leading-relaxed",
                )}
              >
                {incident.errorType && (
                  <span
                    className={
                      incident.status === "open" ? "text-destructive/85" : "text-muted-foreground"
                    }
                  >
                    {incident.errorType}:{" "}
                  </span>
                )}
                {incident.message.split("\n").find((l) => l.trim()) ?? ""}
              </p>
            </div>
          </div>
        </header>

        {/* Sections after the status card are separated by hairlines, not boxes. */}
        <div className="mt-5 space-y-5 [&>section:not(:first-of-type)]:border-t [&>section:not(:first-of-type)]:border-white/[0.06] [&>section:not(:first-of-type)]:pt-4">
          {incident.fingerprint.startsWith("sample:") && (
            <p className="text-sm text-muted-foreground">
              Sample error sent from Connect. This shows the pipeline and usually ends with a
              diagnosis and no pull request.
            </p>
          )}
          <OutcomeCard incident={incident} />
          <RouteMetricsCard incident={incident} />
          <RootCauseCard incident={incident} />
          <FixCard incident={incident} />
          {incident.kind === "error" && <EventPanels incident={incident} />}
          <IncidentChat incident={incident} />
        </div>
      </div>
      <aside className="space-y-4 self-start xl:sticky xl:top-[68px] xl:pt-1">
        <section className="rounded-lg border border-white/[0.07] bg-white/[0.015] px-4 py-3">
          <h2 className="t-12 mb-1 font-medium text-muted-foreground">Details</h2>
          <dl>
            <DetailRow label="Project">
              <Link href={`/projects/${incident.projectId}`} className="hover:text-foreground">
                {incident.projectName}
              </Link>
            </DetailRow>
            <DetailRow label="Environment">
              {incident.environment ?? <span className="text-faint">Not set</span>}
            </DetailRow>
            <DetailRow label="Events">{compactNumber(incident.occurrences)}</DetailRow>
            <DetailRow label="Last seen">{timeAgo(incident.lastSeenAt)}</DetailRow>
          </dl>
          <details className="group mt-1">
            <summary className="t-12 flex cursor-pointer list-none items-center gap-1 py-1.5 text-muted-foreground transition-colors duration-150 hover:text-foreground">
              <CaretRightIcon
                aria-hidden
                className="size-3 transition-transform duration-150 group-open:rotate-90"
              />
              More details
            </summary>
            <dl>
              <DetailRow label="First seen">{timeAgo(incident.firstSeenAt)}</DetailRow>
              <DetailRow label="Source">
                {latest?.source ?? <span className="text-faint">Unknown</span>}
              </DetailRow>
              {latest?.release && (
                <DetailRow label="Release">
                  <span className="font-mono">{latest.release.slice(0, 12)}</span>
                </DetailRow>
              )}
              <DetailRow label="Repo">
                {incident.repo.owner}/{incident.repo.name}
              </DetailRow>
              <DetailRow label="Fingerprint">
                <span className="inline-flex items-center gap-1 font-mono">
                  {incident.fingerprint.slice(0, 12)}
                  <CopyButton
                    value={incident.fingerprint}
                    size="icon-xs"
                    label="Copy fingerprint"
                  />
                </span>
              </DetailRow>
              {incident.culprit && (
                <div className="py-1.5">
                  <dt className="t-12 text-muted-foreground">Culprit</dt>
                  <dd className="t-12 mt-0.5 font-mono break-words text-foreground/85">
                    {incident.culprit}
                  </dd>
                </div>
              )}
            </dl>
          </details>
        </section>
        {incident.related.length > 0 && (
          <section className="rounded-lg border border-white/[0.07] bg-white/[0.015] px-4 py-3">
            <h2 className="t-12 mb-1.5 font-medium text-muted-foreground">Same route, same time</h2>
            <ul className="space-y-1.5">
              {incident.related.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/incidents/${r.id}`}
                    className="group flex min-w-0 items-start gap-2 text-[13px]"
                  >
                    <span className="shrink-0 font-mono text-faint">{r.shortId}</span>
                    <span className="min-w-0 flex-1 break-words group-hover:text-mint">
                      {plainDashes(r.title)}
                    </span>
                    <StageBadge stage={r.stage} className="shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="rounded-lg border border-white/[0.07] bg-white/[0.015]">
          <h2 className="t-12 px-4 pt-3 font-medium text-muted-foreground">Activity</h2>
          <div className="max-h-[520px] overflow-y-auto px-4 pt-2 pb-4 scrollbar-thin">
            <ActivityTimeline activity={incident.activity} />
          </div>
        </section>
      </aside>
    </div>
  );
}
