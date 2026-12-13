"use client";

import { INCIDENT_STATUSES, SEVERITIES } from "@hotfix/shared";
import { MagnifyingGlassIcon, SirenIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProjects } from "@/modules/projects/hooks/use-projects";
import { useIncidentFilters } from "@/stores/incident-filters-store";
import { useIncidents } from "../hooks/use-incidents";
import { INCIDENT_LIST, IncidentListHeader, IncidentRow } from "./incident-row";

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function IncidentsView() {
  const f = useIncidentFilters();
  const projects = useProjects();
  const q = useDebounced(f.q);
  const query = useIncidents({
    status: f.status === "all" ? undefined : f.status,
    severity: f.severity === "all" ? undefined : f.severity,
    projectId: f.projectId === "all" ? undefined : f.projectId,
    q: q || undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = f.status !== "open" || f.severity !== "all" || f.projectId !== "all" || !!f.q;

  return (
    <>
      <PageHeader
        title="Incidents"
        description="Every error, grouped by fingerprint, with its diagnosis and fix."
      />
      <PageBody className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <Tabs value={f.status} onValueChange={(v) => f.setStatus(v as typeof f.status)}>
            <TabsList>
              {INCIDENT_STATUSES.map((s) => (
                <TabsTrigger key={s} value={s} className="capitalize">
                  {s}
                </TabsTrigger>
              ))}
              <TabsTrigger value="all">All</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex flex-1 flex-wrap gap-2 lg:justify-end">
            <InputGroup className="w-full sm:w-72">
              <InputGroupAddon>
                <MagnifyingGlassIcon />
              </InputGroupAddon>
              <InputGroupInput
                placeholder="Search title, message, HF-id…"
                value={f.q}
                onChange={(e) => f.setQuery(e.target.value)}
              />
            </InputGroup>
            <Select value={f.severity} onValueChange={(v) => f.setSeverity(v as typeof f.severity)}>
              <SelectTrigger className="w-36">
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any severity</SelectItem>
                {SEVERITIES.map((s) => (
                  <SelectItem key={s} value={s} className="capitalize">
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={f.projectId} onValueChange={f.setProjectId}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder="Project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {projects.data?.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {filtered && (
              <Button variant="ghost" size="sm" onClick={f.reset}>
                Reset
              </Button>
            )}
          </div>
        </div>

        <div className={INCIDENT_LIST}>
          <IncidentListHeader />
          {query.isLoading ? (
            // Same box as a real row, so the list doesn't resize when the rows arrive.
            <div>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="px-3 py-3">
                  <Skeleton className="h-[42px]" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <Empty className="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SirenIcon />
                </EmptyMedia>
                <EmptyTitle>
                  {filtered ? "Nothing matches these filters" : "No open incidents"}
                </EmptyTitle>
                <EmptyDescription>
                  {filtered
                    ? "Try a different status or clear the search."
                    : "Your production is healthy, or nothing is sending errors yet."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            items.map((i) => <IncidentRow key={i.id} incident={i} />)
          )}
        </div>
        {query.hasNextPage && (
          <div className="flex justify-center">
            <Button
              variant="outline"
              onClick={() => query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
            >
              {query.isFetchingNextPage && <Spinner />} Load more
            </Button>
          </div>
        )}
      </PageBody>
    </>
  );
}
