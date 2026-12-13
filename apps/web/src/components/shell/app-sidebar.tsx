"use client";

import {
  ArrowUpRightIcon,
  BookOpenIcon,
  BugIcon,
  CaretUpDownIcon,
  CreditCardIcon,
  FolderIcon,
  GearIcon,
  GithubLogoIcon,
  HouseIcon,
  PlusIcon,
  SignOutIcon,
  SirenIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/common/logo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { HOSTED } from "@/lib/hosted";
import { openIssue } from "@/lib/report-issue";
import { cn } from "@/lib/utils";
import { useLogout, useMe } from "@/modules/auth/hooks/use-auth";
import { DOCS_URL, GITHUB_URL } from "@/modules/marketing/constants";
import { useOverview } from "@/modules/overview/hooks/use-overview";
import { useProjects } from "@/modules/projects/hooks/use-projects";

const groupLabel = "h-7 px-2 font-mono text-[11px] tracking-normal text-faint";

function initials(name?: string) {
  return (
    name
      ?.split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() ?? "··"
  );
}

function WorkspaceHeader() {
  const me = useMe();
  return (
    <Link
      href="/overview"
      className="flex h-10 items-center gap-2.5 rounded-lg px-1.5 transition-colors duration-150 hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-mint/10 shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_0_0_1px_rgb(249_115_22/0.15)]">
        <LogoMark className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-tight group-data-[collapsible=icon]:hidden">
        <span className="text-[11.5px] text-faint">IncidentLens</span>
        <span className="truncate text-[13.5px] font-medium text-foreground">
          {me.data?.workspaceName ?? "…"}
        </span>
      </span>
    </Link>
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  const me = useMe();
  const logout = useLogout();
  const overview = useOverview();
  const projects = useProjects();
  const is = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // Inside a project, the project row is the highlight; "Projects" is only the list itself.
  const active = (href: string) => (href === "/projects" ? pathname === href : is(href));

  const main = [
    { href: "/overview", label: "Overview", icon: HouseIcon, badge: null },
    {
      href: "/incidents",
      label: "Incidents",
      icon: SirenIcon,
      badge: overview.data?.openIncidents ? String(overview.data.openIncidents) : null,
    },
    { href: "/projects", label: "Projects", icon: FolderIcon, badge: null },
  ];

  return (
    <Sidebar collapsible="icon" className="border-sidebar-border">
      <SidebarHeader className="h-[52px] shrink-0 justify-center px-2 py-0">
        <WorkspaceHeader />
      </SidebarHeader>

      <SidebarContent className="gap-1 px-1 group-data-[collapsible=icon]:px-0">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {main.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton asChild isActive={active(item.href)} tooltip={item.label}>
                    <Link href={item.href}>
                      <item.icon weight={active(item.href) ? "fill" : "regular"} />
                      <span>{item.label}</span>
                    </Link>
                  </SidebarMenuButton>
                  {item.badge && (
                    <SidebarMenuBadge className="rounded-md bg-destructive/12 px-1.5 text-[11px] font-medium text-destructive tabular-nums">
                      {item.badge}
                    </SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel className={groupLabel}>Projects</SidebarGroupLabel>
          <SidebarGroupAction
            asChild
            title="New project"
            // Centered on the label's line (group padding 8 + half of its 28px row = 22px), with a
            // 12px glyph to match the 11px label instead of a 16px one towering over it.
            className="top-3 rounded-md text-faint hover:text-foreground [&>svg]:size-3"
          >
            <Link href="/projects?new=1">
              <PlusIcon weight="bold" />
            </Link>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {projects.data?.map((p) => (
                <SidebarMenuItem key={p.id}>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === `/projects/${p.id}`}
                    tooltip={p.name}
                  >
                    <Link href={`/projects/${p.id}`}>
                      <span className="flex size-4 shrink-0 items-center justify-center">
                        <span
                          className={cn(
                            "size-2 rounded-full",
                            p.openIncidents ? "bg-destructive" : "bg-mint",
                          )}
                        />
                      </span>
                      <span className="truncate">{p.name}</span>
                    </Link>
                  </SidebarMenuButton>
                  {p.openIncidents > 0 && (
                    <SidebarMenuBadge className="text-[11px] text-faint tabular-nums">
                      {p.openIncidents}
                    </SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Settings has its own tabs, so the sidebar links to it once instead of repeating them. */}
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={pathname === "/settings"} tooltip="Settings">
                  <Link href="/settings">
                    <GearIcon weight={pathname === "/settings" ? "fill" : "regular"} />
                    <span>Settings</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {HOSTED && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={pathname === "/billing"} tooltip="Billing">
                    <Link href="/billing">
                      <CreditCardIcon weight={pathname === "/billing" ? "fill" : "regular"} />
                      <span>Billing</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
              <SidebarMenuItem>
                <SidebarMenuButton asChild tooltip="Docs">
                  <a href={DOCS_URL} target="_blank" rel="noreferrer">
                    <BookOpenIcon />
                    <span>Docs</span>
                    <ArrowUpRightIcon className="ml-auto size-3 text-faint" />
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-2 px-2 pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="h-12 data-[state=open]:bg-sidebar-accent">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[12px] font-semibold text-foreground">
                    {initials(me.data?.name)}
                  </span>
                  <span className="grid min-w-0 flex-1 text-left leading-tight">
                    <span className="truncate text-[13px] font-medium text-foreground">
                      {me.data?.name ?? "…"}
                    </span>
                    <span className="truncate text-[11.5px] text-faint">{me.data?.email}</span>
                  </span>
                  <CaretUpDownIcon className="ml-auto size-3.5 text-faint" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                sideOffset={8}
                className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
              >
                <DropdownMenuLabel className="text-[12px] font-normal text-muted-foreground">
                  Signed in as {me.data?.email}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings?tab=account">
                    <GearIcon /> Settings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={GITHUB_URL} target="_blank" rel="noreferrer">
                    <GithubLogoIcon /> Star on GitHub
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openIssue()}>
                  <BugIcon /> Report an issue
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => logout.mutate()}>
                  <SignOutIcon /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
