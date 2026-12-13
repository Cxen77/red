"use client";

import { plainDashes } from "@hotfix/shared";
import {
  BellIcon,
  ChartLineIcon,
  CpuIcon,
  FolderIcon,
  GearIcon,
  GithubLogoIcon,
  PlusIcon,
  SirenIcon,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { SeverityDot } from "@/modules/incidents/components/badges";
import { useIncidents } from "@/modules/incidents/hooks/use-incidents";
import { useProjects } from "@/modules/projects/hooks/use-projects";
import { useUiStore } from "@/stores/ui-store";

export function CommandMenu() {
  const router = useRouter();
  const open = useUiStore((s) => s.commandOpen);
  const setOpen = useUiStore((s) => s.setCommandOpen);
  const [search, setSearch] = useState("");
  const incidents = useIncidents({ q: search || undefined }, { limit: 8 });
  const projects = useProjects();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!useUiStore.getState().commandOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  function go(href: string) {
    setOpen(false);
    setSearch("");
    router.push(href);
  }

  const items = incidents.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Search IncidentLens"
      description="Jump to incidents, projects and settings"
      className="sm:max-w-[600px] [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:text-faint [&_[cmdk-group]]:px-1.5 [&_[cmdk-item]]:gap-2.5 [&_[cmdk-item]]:px-2.5 [&_[cmdk-item]]:py-2 [&_[cmdk-item]]:text-[13px] [&_[cmdk-list]]:max-h-[min(420px,60vh)] [&_[cmdk-list]]:py-1.5"
    >
      <CommandInput
        placeholder="Search incidents (HF-012, TypeError…) or jump to…"
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty className="py-8 text-[13px] text-faint">
          No incidents or pages match “{search}”.
        </CommandEmpty>
        {items.length > 0 && (
          <CommandGroup heading="Incidents">
            {items.map((i) => (
              <CommandItem
                key={i.id}
                value={`${i.shortId} ${i.title}`}
                onSelect={() => go(`/incidents/${i.id}`)}
              >
                <SeverityDot severity={i.severity} />
                <span className="shrink-0 font-mono text-xs text-faint">{i.shortId}</span>
                <span className="truncate">{plainDashes(i.title)}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandSeparator />
        <CommandGroup heading="Go to">
          <CommandItem onSelect={() => go("/overview")}>
            <ChartLineIcon /> Overview
          </CommandItem>
          <CommandItem onSelect={() => go("/incidents")}>
            <SirenIcon /> Incidents
          </CommandItem>
          <CommandItem onSelect={() => go("/projects")}>
            <FolderIcon /> Projects
          </CommandItem>
          <CommandItem onSelect={() => go("/projects?new=1")}>
            <PlusIcon /> New project
          </CommandItem>
          <CommandItem onSelect={() => go("/settings")}>
            <GearIcon /> Settings
          </CommandItem>
          <CommandItem
            value="settings ai provider model key"
            onSelect={() => go("/settings?tab=ai")}
          >
            <CpuIcon /> AI provider
          </CommandItem>
          <CommandItem
            value="settings github app repositories"
            onSelect={() => go("/settings?tab=github")}
          >
            <GithubLogoIcon /> GitHub
          </CommandItem>
          <CommandItem
            value="settings notifications telegram slack discord"
            onSelect={() => go("/settings?tab=notifications")}
          >
            <BellIcon /> Notifications
          </CommandItem>
          {projects.data?.map((p) => (
            <CommandItem
              key={p.id}
              value={`project ${p.name}`}
              onSelect={() => go(`/projects/${p.id}`)}
            >
              <FolderIcon /> {p.name}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
