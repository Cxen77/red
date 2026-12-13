"use client";

import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  CaretDownIcon,
  CheckCircleIcon,
  CircleIcon,
  GithubLogoIcon,
  TerminalIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/common/logo";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { HOSTED } from "@/lib/hosted";
import { cn } from "@/lib/utils";
import { BrandLogo, type BrandName } from "@/modules/marketing/components/brand-logo";
import { DOCS_URL, GITHUB_URL } from "@/modules/marketing/constants";
import { CreateProjectDialog } from "@/modules/projects/components/create-project-dialog";
import { useProjects } from "@/modules/projects/hooks/use-projects";
import { GithubSettings } from "@/modules/settings/components/github-settings";
import { LlmSettings } from "@/modules/settings/components/llm-settings";
import { SettingsCardBare } from "@/modules/settings/components/settings-card";
import { useSetupSteps } from "./setup-checklist";

type StepKey = "llm" | "github" | "project" | "events" | "notify";

/** Logos around the IncidentLens mark: what the step connects to. */
const ART: Record<StepKey, BrandName[]> = {
  llm: ["claude", "openai", "openrouter", "ollama"],
  github: ["github", "node", "docker", "postgres"],
  project: ["github", "vercel", "kubernetes", "docker"],
  events: ["vercel", "sentry", "docker", "node"],
  notify: ["telegram", "slack", "discord", "github"],
};

/** Positions of the four satellite tiles, around a center tile (Axiom's integrations cluster). */
const SPOTS = [
  "left-[6px] top-[38px]",
  "right-[2px] top-[10px]",
  "left-[34px] bottom-[6px]",
  "right-[18px] bottom-[18px]",
];

function Constellation({ step }: { step: StepKey }) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative hidden h-[150px] w-[210px] shrink-0 [mask-image:radial-gradient(closest-side,black_70%,transparent)] sm:block",
      )}
    >
      <svg
        aria-hidden
        className="absolute inset-0 size-full text-white/[0.06]"
        viewBox="0 0 210 150"
        fill="none"
      >
        <path
          d="M0 75h210M105 0v150M30 20c40 0 40 55 75 55s35-55 75-55M30 130c40 0 40-55 75-55s35 55 75 55"
          stroke="currentColor"
        />
      </svg>
      <span className="absolute top-1/2 left-1/2 flex size-[64px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-[#0d0d10] shadow-[0_0_0_1px_rgb(255_255_255/0.1),0_8px_24px_rgb(0_0_0/0.5)]">
        <LogoMark className="size-8 text-foreground" />
      </span>
      {ART[step].map((name, i) => (
        <span
          key={name}
          className={cn(
            "absolute flex size-10 items-center justify-center rounded-xl bg-[#111114] shadow-[0_0_0_1px_rgb(255_255_255/0.08)]",
            SPOTS[i],
          )}
        >
          <BrandLogo name={name} className="size-5 grayscale-[0.35]" />
        </span>
      ))}
    </div>
  );
}

function StepRow({
  title,
  done,
  open,
  onToggle,
  children,
}: {
  title: string;
  done: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="group flex w-full items-center gap-3.5 px-6 py-5 text-left transition-colors duration-150 hover:bg-white/[0.015]"
      >
        {done ? (
          <CheckCircleIcon
            aria-hidden
            weight="fill"
            className="size-[18px] shrink-0 text-mint/80"
          />
        ) : (
          <CircleIcon aria-hidden className="size-[18px] shrink-0 text-faint" />
        )}
        <span
          className={cn(
            "flex-1 text-[18px] leading-tight tracking-[-0.015em]",
            open
              ? "font-semibold text-foreground"
              : done
                ? "text-muted-foreground"
                : "text-foreground/90",
          )}
        >
          {title}
        </span>
        {!open && (
          <span className="flex size-6 items-center justify-center rounded-md text-faint transition-colors duration-150 group-hover:bg-white/[0.06] group-hover:text-foreground">
            <CaretDownIcon aria-hidden className="size-3.5" />
          </span>
        )}
      </button>
      {open && (
        <div className="px-6 pb-6 pl-[58px] animate-in fade-in-0 slide-in-from-top-1 duration-200 ease-(--ease-out)">
          {children}
        </div>
      )}
    </div>
  );
}

function Resource({
  href,
  icon,
  title,
  body,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  const external = href.startsWith("http");
  return (
    <Link
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      className="group flex items-center gap-3.5 px-4 py-3 transition-colors duration-150 hover:bg-white/[0.02]"
    >
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="t-13 block font-medium text-foreground">{title}</span>
        <span className="t-12 block text-muted-foreground">{body}</span>
      </span>
      <ArrowUpRightIcon
        aria-hidden
        className="size-3.5 text-faint transition-colors duration-150 group-hover:text-foreground"
      />
    </Link>
  );
}

export function OnboardingView() {
  const projects = useProjects();
  const [creating, setCreating] = useState(false);
  const first = projects.data?.[0];
  const setup = useSetupSteps();
  const complete = !setup.loading && setup.done === setup.steps.length;
  const firstOpen = setup.steps.find((s) => !s.done)?.key as StepKey | undefined;
  const [open, setOpen] = useState<StepKey | null>(null);
  // Open the first unfinished step once the data is in; after that the person decides.
  useEffect(() => {
    if (!setup.loading && open === null) setOpen(firstOpen ?? null);
  }, [setup.loading, firstOpen, open]);

  const body = (key: StepKey, text: string) => {
    switch (key) {
      case "llm":
        return (
          <SettingsCardBare.Provider value>
            <p className="t-14 -mt-1 mb-5 max-w-[56ch] text-pretty text-muted-foreground">{text}</p>
            <div className="[&_form]:gap-4">
              <LlmSettings />
            </div>
          </SettingsCardBare.Provider>
        );
      case "github":
        return (
          <SettingsCardBare.Provider value>
            <p className="t-14 -mt-1 mb-5 max-w-[56ch] text-pretty text-muted-foreground">{text}</p>
            <div className="[&_form]:gap-4">
              <GithubSettings />
            </div>
          </SettingsCardBare.Provider>
        );
      default:
        return (
          <div className="flex items-center justify-between gap-6">
            <div className="min-w-0">
              <p className="t-14 max-w-[48ch] text-pretty text-muted-foreground">{text}</p>
              <div className="mt-5 flex items-center gap-2">
                {key === "project" && !first ? (
                  <CreateProjectDialog open={creating} onOpenChange={setCreating} />
                ) : key === "project" || key === "events" ? (
                  <Button asChild size="sm">
                    <Link href={first ? `/projects/${first.id}?tab=connect` : "/projects"}>
                      {key === "project" ? "Open project" : "Connect a source"}
                    </Link>
                  </Button>
                ) : (
                  <Button asChild size="sm">
                    <Link href="/settings?tab=notifications">Add a channel</Link>
                  </Button>
                )}
                <Button asChild variant="ghost" size="sm">
                  <Link href={DOCS_URL} target="_blank" rel="noreferrer">
                    <BookOpenIcon /> Learn more
                  </Link>
                </Button>
              </div>
            </div>
            <Constellation step={key} />
          </div>
        );
    }
  };

  return (
    <>
      <PageHeader
        narrow
        title={complete ? "IncidentLens is on call" : "Welcome to IncidentLens"}
        description={
          complete
            ? "Everything is connected. New errors get diagnosed, proven and fixed where it's safe, as they come in."
            : "IncidentLens catches production errors, finds the cause in your code, proves a fix with a failing test and opens the PR. Five steps and it's on call."
        }
        actions={
          complete ? (
            <Button asChild size="sm">
              <Link href="/overview">
                Go to overview <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          ) : (
            <Button asChild variant="ghost" size="sm">
              <Link href="/overview">
                Skip remaining steps <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          )
        }
      />
      <PageBody narrow>
        {!setup.loading && (
          <div className="mb-3 flex items-center gap-3">
            <span className="t-12 text-muted-foreground tabular-nums">
              {setup.done} of {setup.steps.length} done
            </span>
            <span className="h-1 w-24 overflow-hidden rounded-full bg-white/[0.06]">
              <span
                className="block h-full rounded-full bg-foreground/70"
                style={{ width: `${(setup.done / setup.steps.length) * 100}%` }}
              />
            </span>
          </div>
        )}
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
          {setup.steps.map((s) => (
            <StepRow
              key={s.key}
              title={s.title}
              done={s.done}
              open={open === s.key}
              onToggle={() => setOpen(open === s.key ? null : (s.key as StepKey))}
            >
              {body(s.key as StepKey, s.body)}
            </StepRow>
          ))}
        </div>

        <h2 className="t-13 mt-10 mb-3 font-medium text-foreground">Resources</h2>
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
          <Resource
            href={DOCS_URL}
            icon={<BookOpenIcon />}
            title="Documentation"
            body="How diagnosis, reproduction and recovery work."
          />
          <Resource
            href="https://www.npmjs.com/package/hotfix-cli"
            icon={<TerminalIcon />}
            title="IncidentLens CLI"
            body="Wrap any command or pipe logs to report crashes."
          />
          <Resource
            href={GITHUB_URL}
            icon={<GithubLogoIcon />}
            title="Source on GitHub"
            body={
              HOSTED
                ? "Open source. Self-host it whenever you like. Issues and ideas welcome."
                : "Open source and self-hosted. Issues and ideas welcome."
            }
          />
        </div>
      </PageBody>
    </>
  );
}
