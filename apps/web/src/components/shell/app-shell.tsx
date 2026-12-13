"use client";

import type { IncidentDetailDTO, ProjectDTO } from "@hotfix/shared";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { skipToken, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { AnalyticsIdentity } from "@/components/analytics";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { qk } from "@/lib/query-keys";
import { useHydrated } from "@/lib/use-hydrated";
import { useOverview } from "@/modules/overview/hooks/use-overview";
import { useUiStore } from "@/stores/ui-store";
import { AppSidebar } from "./app-sidebar";
import { CommandMenu } from "./command-menu";

const LABELS: Record<string, string> = {
  overview: "Overview",
  incidents: "Incidents",
  projects: "Projects",
  settings: "Settings",
  onboarding: "Get started",
  billing: "Billing",
};

/** Show "IL-001" / the project name instead of a raw id, using whatever is already in the query cache. */
function SegmentLabel({ parent, part }: { parent?: string; part: string }) {
  const incident = useQuery<IncidentDetailDTO>({ queryKey: qk.incident(part), queryFn: skipToken });
  const project = useQuery<ProjectDTO>({ queryKey: qk.project(part), queryFn: skipToken });
  if (LABELS[part]) return <>{LABELS[part]}</>;
  if (parent === "incidents" && incident.data) return <>{incident.data.shortId}</>;
  if (parent === "projects" && project.data)
    return <span className="normal-case">{project.data.name}</span>;
  return <>{part.length > 12 ? `${part.slice(0, 8)}…` : part}</>;
}

/** Shown only while IncidentLens is actively working on something. */
function LiveTag() {
  const { data } = useOverview();
  const path = usePathname();
  // An incident page says where that incident stands; a workspace-wide "Working" would contradict it.
  if (!data?.workingCount || /^\/incidents\/[^/]+/.test(path)) return null;
  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11.5px] font-medium text-muted-foreground">
      <span className="size-1.5 rounded-full bg-foreground/70 motion-safe:animate-pulse" />
      Working
    </span>
  );
}

function Crumbs() {
  const parts = usePathname().split("/").filter(Boolean);
  return (
    <Breadcrumb>
      <BreadcrumbList className="gap-1.5 text-[13.5px] sm:gap-1.5">
        {parts.map((part, i) => {
          const href = `/${parts.slice(0, i + 1).join("/")}`;
          const label = <SegmentLabel parent={parts[i - 1]} part={part} />;
          const last = i === parts.length - 1;
          return (
            <Fragment key={href}>
              {i > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem>
                {last ? (
                  <BreadcrumbPage className="font-medium">{label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild className="text-faint hover:text-foreground">
                    <Link href={href}>{label}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const setCommandOpen = useUiStore((s) => s.setCommandOpen);
  const hydrated = useHydrated();
  // Everything in the app is per-user client data (behind auth, no SEO), so render it after hydration.
  // Before hydration, draw the shell's frame (sidebar and top bar) so the first paint isn't a
  // blank page that then snaps into the app.
  if (!hydrated) {
    return (
      <div className="flex min-h-screen bg-background" aria-busy="true">
        <div className="hidden w-[15rem] shrink-0 border-r border-sidebar-border bg-sidebar md:block" />
        <div className="h-[52px] flex-1 border-b border-border/70" />
      </div>
    );
  }
  return (
    <SidebarProvider>
      <AnalyticsIdentity />
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-[52px] shrink-0 items-center gap-2 border-b border-border/70 bg-background/85 px-3 backdrop-blur-xl">
          <SidebarTrigger className="size-8 rounded-lg text-faint hover:text-foreground" />
          <span className="h-4 w-px bg-border" aria-hidden />
          <div className="ml-1 flex min-w-0 items-center gap-2.5">
            <Crumbs />
            <LiveTag />
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="press hidden h-8 w-60 items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 text-[13px] text-faint shadow-[0_0_0_1px_rgb(255_255_255/0.06)] hover:bg-white/[0.06] hover:text-muted-foreground sm:flex"
            >
              <MagnifyingGlassIcon className="size-4" />
              <span>Search incidents…</span>
              <Kbd className="ml-auto">⌘K</Kbd>
            </button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCommandOpen(true)}
              className="sm:hidden"
              aria-label="Search"
            >
              <MagnifyingGlassIcon />
            </Button>
          </div>
        </header>
        <div className="flex-1">{children}</div>
      </SidebarInset>
      <CommandMenu />
    </SidebarProvider>
  );
}
