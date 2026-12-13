"use client";

import { GitBranchIcon, GithubLogoIcon, WarningIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Notice } from "@/components/app/primitives";
import { HeaderTabs, PageBody, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { replaceUrl } from "@/lib/shallow-url";
import { cn } from "@/lib/utils";
import {
  INCIDENT_LIST,
  IncidentListHeader,
  IncidentRow,
} from "@/modules/incidents/components/incident-row";
import { useIncidents } from "@/modules/incidents/hooks/use-incidents";
import { useProject } from "../hooks/use-projects";
import { IngestSetup } from "./ingest-setup";
import { ProjectSettingsForm } from "./project-settings-form";

function ProjectIncidents({ projectId }: { projectId: string }) {
  const query = useIncidents({ projectId });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  if (query.isLoading) return <Skeleton className="h-40" />;
  if (!items.length) {
    return (
      <Empty className="border border-dashed border-border py-14">
        <EmptyHeader>
          <EmptyTitle>No incidents for this project</EmptyTitle>
          <EmptyDescription>
            Connect a source in the “Connect” tab or send a test error.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className={INCIDENT_LIST}>
      <IncidentListHeader />
      {items.map((i) => (
        <IncidentRow key={i.id} incident={i} showProject={false} />
      ))}
    </div>
  );
}

export function ProjectDetailView() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const { data: project, isLoading } = useProject(id);
  const raw = params.get("tab");
  const tab = raw === "connect" || raw === "settings" ? raw : "incidents";

  if (isLoading) return <Skeleton className="m-6 h-64" />;
  if (!project) {
    return (
      <Empty className="py-24">
        <EmptyHeader>
          <EmptyTitle>Project not found</EmptyTitle>
          <EmptyDescription>
            <Link href="/projects" className="text-mint">
              Back to projects
            </Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      <PageHeader
        title={project.name}
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
            <a
              href={`https://github.com/${project.repoOwner}/${project.repoName}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <GithubLogoIcon /> {project.repoOwner}/{project.repoName}
            </a>
            <span className="inline-flex items-center gap-1.5">
              <GitBranchIcon /> {project.defaultBranch}
            </span>
            {project.pathPrefix && <span>root: {project.pathPrefix}</span>}
          </span>
        }
      >
        <HeaderTabs
          value={tab}
          onChange={(t) => replaceUrl(`/projects/${project.id}?tab=${t}`)}
          tabs={[
            { key: "incidents", label: "Incidents", count: project.openIncidents },
            { key: "connect", label: "Connect" },
            { key: "settings", label: "Settings" },
          ]}
        />
      </PageHeader>
      <PageBody>
        {/* Forms read best at a measure; the incident table uses the full width. */}
        <div className={cn("grid gap-6", tab !== "incidents" && "max-w-[880px]")}>
          {!project.githubConnected && (
            <Notice
              tone="warning"
              icon={<WarningIcon weight="fill" />}
              title="IncidentLens can't reach this repository."
              action={
                <Button asChild variant="outline" size="sm">
                  <Link href="/settings?tab=github">Open GitHub settings</Link>
                </Button>
              }
            >
              Install the GitHub App on it, then save the project settings to reconnect.
            </Notice>
          )}
          {tab === "incidents" && <ProjectIncidents projectId={project.id} />}
          {tab === "connect" && <IngestSetup project={project} />}
          {tab === "settings" && <ProjectSettingsForm key={project.id} project={project} />}
        </div>
      </PageBody>
    </>
  );
}
