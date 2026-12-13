"use client";

import { ArrowRightIcon, CheckIcon, XIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useProjects } from "@/modules/projects/hooks/use-projects";
import {
  useChannels,
  useGithubInstallations,
  useSettings,
} from "@/modules/settings/hooks/use-settings";
import { useUiStore } from "@/stores/ui-store";

export function useSetupSteps() {
  const settings = useSettings();
  const installs = useGithubInstallations();
  const projects = useProjects();
  const channels = useChannels();
  const firstProject = projects.data?.[0];
  const steps = [
    {
      key: "llm",
      title: "Add your AI key",
      body: "Claude, GPT, OpenRouter or a local model. It diagnoses incidents and writes the fixes.",
      done: !!settings.data?.llm.provider,
      href: "/settings?tab=ai",
    },
    {
      key: "github",
      title: "Install on GitHub",
      body: "Pick the repositories IncidentLens may read and open PRs on.",
      done: (installs.data?.installations ?? []).some((i) => i.repos.length > 0),
      href: "/settings?tab=github",
    },
    {
      key: "project",
      title: "Create a project",
      body: "Link a repository and get your ingest URLs.",
      done: !!projects.data?.length,
      href: "/projects?new=1",
    },
    {
      key: "events",
      title: "Send your first error",
      body: "Point a Vercel drain, Sentry webhook or the CLI at your project.",
      done: !!projects.data?.some((p) => p.lastEventAt),
      href: firstProject ? `/projects/${firstProject.id}` : "/projects",
    },
    {
      key: "notify",
      title: "Set up notifications",
      body: "Optional. Telegram and Slack get one-tap Merge buttons; Discord and webhooks get links.",
      done: !!channels.data?.length,
      href: "/settings?tab=notifications",
    },
  ];
  const loading =
    settings.isLoading || projects.isLoading || channels.isLoading || installs.isLoading;
  return { steps, loading, done: steps.filter((s) => s.done).length };
}

export function SetupChecklist({ force = false }: { force?: boolean }) {
  const { steps, loading, done } = useSetupSteps();
  const dismissed = useUiStore((s) => s.checklistDismissed);
  const dismiss = useUiStore((s) => s.dismissChecklist);
  if (loading || (!force && (dismissed || done === steps.length))) return null;
  const next = steps.find((s) => !s.done);

  return (
    <div className="surface-card">
      <div className="flex items-center gap-4 border-b border-border px-5 py-4">
        <div className="flex-1">
          <div className="text-[15px] font-medium tracking-tight">
            {done === steps.length ? "Setup complete" : "Finish setting up IncidentLens"}
          </div>
          <div className="mt-0.5 text-xs text-faint">
            {done} / {steps.length} complete
          </div>
        </div>
        <Progress value={(done / steps.length) * 100} className="hidden w-40 sm:block" />
        {!force && (
          <Button variant="ghost" size="icon-sm" onClick={dismiss} aria-label="Dismiss checklist">
            <XIcon />
          </Button>
        )}
      </div>
      <ol className="grid md:grid-cols-5">
        {steps.map((s, i) => (
          <li
            key={s.key}
            className="border-b border-border md:border-r md:border-b-0 md:last:border-r-0"
          >
            <Link
              href={s.href}
              className={cn(
                "flex h-full flex-col gap-2 p-4 transition-colors hover:bg-muted/60",
                s.key === next?.key && "bg-mint/[0.06]",
              )}
            >
              <div className="flex items-start gap-2">
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px]",
                    s.done
                      ? "bg-mint text-primary-foreground"
                      : "bg-white/[0.06] text-muted-foreground",
                  )}
                >
                  {s.done ? <CheckIcon className="size-3" weight="bold" /> : i + 1}
                </span>
                <span
                  className={cn("text-sm", s.done ? "text-muted-foreground" : "text-foreground")}
                >
                  {s.title}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-faint">{s.body}</p>
              {s.key === next?.key && (
                <span className="mt-auto inline-flex items-center gap-1 text-xs text-mint">
                  Do this next <ArrowRightIcon className="size-3" />
                </span>
              )}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One quiet line instead of a wall of steps: what's next, and how far along you are. */
export function SetupBanner() {
  const { steps, loading, done } = useSetupSteps();
  const dismissed = useUiStore((s) => s.checklistDismissed);
  const dismiss = useUiStore((s) => s.dismissChecklist);
  if (loading || dismissed || done === steps.length) return null;
  const next = steps.find((s) => !s.done)!;
  return (
    <div className="surface-card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="flex gap-1" aria-hidden>
          {steps.map((s) => (
            <span
              key={s.key}
              className={cn("h-1 w-4 rounded-full", s.done ? "bg-mint" : "bg-white/[0.08]")}
            />
          ))}
        </div>
        <span className="t-13 tabular-nums text-faint">
          {done} of {steps.length}
        </span>
      </div>
      <p className="t-13 min-w-0 flex-1 text-muted-foreground">
        <span className="font-medium text-foreground">Next: {next.title}.</span> {next.body}
      </p>
      <div className="flex items-center gap-1">
        <Button asChild size="sm">
          <Link href={next.href}>
            Continue <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={dismiss} aria-label="Hide setup guide">
          <XIcon />
        </Button>
      </div>
    </div>
  );
}
