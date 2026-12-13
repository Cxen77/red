"use client";

import {
  CaretRightIcon,
  FolderIcon,
  GitBranchIcon,
  GithubLogoIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo } from "@/lib/format";
import { replaceUrl } from "@/lib/shallow-url";
import { cn } from "@/lib/utils";
import { useProjects } from "../hooks/use-projects";
import { CreateProjectDialog } from "./create-project-dialog";

/** Open incidents, or healthy, as a neutral pill with a small dot. */
function ProjectHealth({ open, seen }: { open: number; seen: boolean }) {
  const [dot, label] = open
    ? ["bg-destructive", `${open} open`]
    : seen
      ? ["bg-mint", "Healthy"]
      : // No events yet says nothing about health, so don't claim it.
        ["bg-faint", "Waiting for events"];
  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11.5px] font-medium whitespace-nowrap text-foreground/85 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04)]">
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      <span className="cap-trim">{label}</span>
    </span>
  );
}

export function ProjectsView() {
  const projects = useProjects();
  const params = useSearchParams();
  // GitHub sends people back with ?installed=1 after they install the app: pick the repo next.
  const isNew = params.get("new") === "1" || params.get("installed") === "1";
  const setNew = (open: boolean) => replaceUrl(open ? "/projects?new=1" : "/projects");

  return (
    <>
      <PageHeader
        narrow
        title="Projects"
        description="Each project connects a deployed app's errors to the repository IncidentLens should fix."
        actions={<CreateProjectDialog open={isNew} onOpenChange={setNew} />}
      />
      <PageBody narrow>
        {projects.isLoading ? (
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
            {[0, 1].map((i) => (
              <div key={i} className="px-5 py-4">
                <Skeleton className="h-10" />
              </div>
            ))}
          </div>
        ) : !projects.data?.length ? (
          <Empty className="surface-card py-20">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderIcon />
              </EmptyMedia>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>
                Create one to get ingest URLs for Vercel, Sentry, Docker or the CLI.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {/* Opens the header's dialog; a second dialog here would stack on top of it. */}
              <Button size="sm" onClick={() => setNew(true)}>
                <PlusIcon /> New project
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]">
            {projects.data.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/projects/${p.id}`}
                  className="group flex items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-white/[0.02]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="t-14 block truncate font-medium text-foreground">
                      {p.name}
                    </span>
                    <span className="t-12 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px]">
                        <GithubLogoIcon aria-hidden className="size-3.5" />
                        {p.repoOwner}/{p.repoName}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11.5px]">
                        <GitBranchIcon aria-hidden className="size-3.5" /> {p.defaultBranch}
                      </span>
                      <span>
                        {p.autoOpenPr ? "Auto PRs" : p.autoAnalyze ? "Diagnose only" : "Manual"}
                      </span>
                    </span>
                  </span>
                  <span className="t-12 hidden shrink-0 text-muted-foreground sm:block">
                    {p.lastEventAt ? `Last event ${timeAgo(p.lastEventAt)}` : "No events yet"}
                  </span>
                  <span className="flex w-[150px] shrink-0 justify-end">
                    <ProjectHealth open={p.openIncidents} seen={!!p.lastEventAt} />
                  </span>
                  <CaretRightIcon
                    aria-hidden
                    className="size-3.5 shrink-0 text-faint transition-colors duration-150 group-hover:text-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}
