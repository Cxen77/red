"use client";

import type { AlertSensitivity, ProjectDTO, UpdateProjectInput } from "@hotfix/shared";
import { ArrowsClockwiseIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDeleteProject, useRotateIngestKey, useUpdateProject } from "../hooks/use-projects";

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <FieldSet className="grid gap-6 py-8 md:grid-cols-[240px_1fr]">
      <div>
        <FieldLegend className="t-14 font-medium text-foreground">{title}</FieldLegend>
        <p className="t-13 mt-1 text-pretty text-muted-foreground">{description}</p>
      </div>
      <FieldGroup className="max-w-xl">{children}</FieldGroup>
    </FieldSet>
  );
}

function ToggleRow({
  id,
  title,
  description,
  checked,
  onChange,
}: {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Field orientation="horizontal" className="px-4 py-3.5">
      <FieldContent>
        <FieldTitle>
          <label htmlFor={id}>{title}</label>
        </FieldTitle>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </Field>
  );
}

const SENSITIVITY_HELP: Record<AlertSensitivity, string> = {
  low: "Only big jumps: 5× the usual error rate, or 3× slower.",
  normal: "3× the usual error rate with at least 20 errors, or 2× slower for 10 minutes.",
  high: "Early warning: 2× the usual error rate, or 1.5× slower. Expect more alerts.",
};

export function ProjectSettingsForm({ project }: { project: ProjectDTO }) {
  const router = useRouter();
  const update = useUpdateProject(project.id);
  const rotate = useRotateIngestKey(project.id);
  const del = useDeleteProject();
  const [initial, setInitial] = useState(() => ({
    name: project.name,
    repoOwner: project.repoOwner,
    repoName: project.repoName,
    defaultBranch: project.defaultBranch,
    pathPrefix: project.pathPrefix,
    environments: project.environments.join(", "),
    ignorePatterns: project.ignorePatterns.join("\n"),
    vercelVerifyToken: project.vercelVerifyToken ?? "",
    vercelSecret: "",
    sentrySecret: "",
    checkInstall: project.checkInstall ?? "",
    checkBuild: project.checkBuild ?? "",
    checkTest: project.checkTest ?? "",
  }));
  const [form, setForm] = useState(initial);
  const dirty = (Object.keys(form) as (keyof typeof form)[]).some((k) => form[k] !== initial[k]);
  const set =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (patch: UpdateProjectInput) => update.mutate(patch);

  function save(e: React.FormEvent) {
    e.preventDefault();
    update.mutate(
      {
        name: form.name,
        repoOwner: form.repoOwner,
        repoName: form.repoName,
        defaultBranch: form.defaultBranch,
        pathPrefix: form.pathPrefix,
        environments: form.environments
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        ignorePatterns: form.ignorePatterns
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        vercelVerifyToken: form.vercelVerifyToken,
        ...(form.vercelSecret ? { vercelSecret: form.vercelSecret } : {}),
        ...(form.sentrySecret ? { sentrySecret: form.sentrySecret } : {}),
        checkInstall: form.checkInstall,
        checkBuild: form.checkBuild,
        checkTest: form.checkTest,
      },
      {
        onSuccess: () => {
          // Secrets are write-only: once saved, the fields go back to empty.
          const next = { ...form, vercelSecret: "", sentrySecret: "" };
          setInitial(next);
          setForm(next);
        },
      },
    );
  }

  return (
    <div className="divide-y divide-border/60 [&>*:first-child]:pt-0">
      <Section
        title="Automation"
        description="What IncidentLens does on its own when a new incident arrives."
      >
        <div className="divide-y divide-white/[0.05] rounded-lg bg-card shadow-[0_0_0_1px_rgb(255_255_255/0.06)]">
          <ToggleRow
            id="autoAnalyze"
            title="Auto-analyze new incidents"
            description="Run root-cause analysis with your AI key as soon as a new error shows up."
            checked={project.autoAnalyze}
            onChange={(v) => toggle({ autoAnalyze: v })}
          />
          <ToggleRow
            id="autoOpenPr"
            title="Open pull requests automatically"
            description="When a patch validates, push it to a hotfix/* branch and open a PR. Off = you click “Open PR”."
            checked={project.autoOpenPr}
            onChange={(v) => toggle({ autoOpenPr: v })}
          />
          <ToggleRow
            id="requireCi"
            title="Require passing CI before merge"
            description="Merge is offered only after the repo's CI passed. Off = a PR with no CI results can be merged with “Merge without CI results”."
            checked={project.requireCi}
            onChange={(v) => toggle({ requireCi: v })}
          />
          <ToggleRow
            id="draftPr"
            title="Open as draft"
            description="Draft PRs are marked ready automatically when you hit Merge."
            checked={project.draftPr}
            onChange={(v) => toggle({ draftPr: v })}
          />
        </div>
      </Section>

      <Section
        title="Alerts"
        description="IncidentLens also watches every route for error-rate spikes and slowdowns, compared with what's normal for that route at that time of day."
      >
        <Field>
          <FieldLabel>Alert sensitivity</FieldLabel>
          <ToggleGroup
            type="single"
            variant="outline"
            value={project.alertSensitivity}
            onValueChange={(v) => v && toggle({ alertSensitivity: v as AlertSensitivity })}
            className="w-full sm:w-auto"
          >
            {(["low", "normal", "high"] as const).map((v) => (
              <ToggleGroupItem key={v} value={v} className="flex-1 px-4 capitalize sm:flex-none">
                {v}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>{SENSITIVITY_HELP[project.alertSensitivity]}</FieldDescription>
        </Field>
        {project.mutedRoutes.length > 0 && (
          <Field>
            <FieldLabel>Muted routes</FieldLabel>
            <ul className="flex flex-wrap gap-1.5">
              {project.mutedRoutes.map((r) => (
                <li
                  key={r}
                  className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] py-0.5 pr-0.5 pl-2 font-mono text-xs"
                >
                  {r}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Unmute ${r}`}
                    onClick={() =>
                      toggle({ mutedRoutes: project.mutedRoutes.filter((x) => x !== r) })
                    }
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
            <FieldDescription>
              No spike or slowdown alerts for these. Errors with a stack trace still come through.
            </FieldDescription>
          </Field>
        )}
      </Section>

      <form onSubmit={save} className="divide-y divide-border/60">
        <Section title="Repository" description="Where IncidentLens reads code and opens pull requests.">
          <Field>
            <FieldLabel htmlFor="p-name">Display name</FieldLabel>
            <Input id="p-name" value={form.name} onChange={set("name")} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="p-owner">Owner</FieldLabel>
              <Input id="p-owner" value={form.repoOwner} onChange={set("repoOwner")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="p-repo">Repository</FieldLabel>
              <Input id="p-repo" value={form.repoName} onChange={set("repoName")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="p-branch">Base branch</FieldLabel>
              <Input id="p-branch" value={form.defaultBranch} onChange={set("defaultBranch")} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="p-prefix">App root (monorepos)</FieldLabel>
            <Input
              id="p-prefix"
              placeholder="apps/web"
              value={form.pathPrefix}
              onChange={set("pathPrefix")}
            />
            <FieldDescription>
              Folder the deployed app lives in. Helps map stack frames to the right files.
            </FieldDescription>
          </Field>
        </Section>

        <Section title="Filters" description="Keep noise out before it becomes an incident.">
          <Field>
            <FieldLabel htmlFor="p-envs">Environments</FieldLabel>
            <Input
              id="p-envs"
              placeholder="production, preview"
              value={form.environments}
              onChange={set("environments")}
            />
            <FieldDescription>Comma separated. Empty accepts every environment.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="p-ignore">Ignore patterns</FieldLabel>
            <Textarea
              id="p-ignore"
              rows={4}
              className="font-mono text-xs"
              placeholder={"ResizeObserver loop\n/ECONNRESET|socket hang up/"}
              value={form.ignorePatterns}
              onChange={set("ignorePatterns")}
            />
            <FieldDescription>
              One per line. Plain text matches substrings; wrap in /slashes/ for a regex.
            </FieldDescription>
          </Field>
        </Section>

        <Section
          title="Sandbox"
          description="Commands IncidentLens runs to prove a fix: the regression test must fail on the production revision and pass with the patch. The AI never writes these."
        >
          <Field>
            <FieldLabel htmlFor="p-install">Install</FieldLabel>
            <Input
              id="p-install"
              className="font-mono text-xs"
              placeholder="bun install --frozen-lockfile"
              value={form.checkInstall}
              onChange={set("checkInstall")}
            />
            <FieldDescription>
              Runs with network access. Everything after it runs offline.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="p-build">Typecheck or build</FieldLabel>
            <Input
              id="p-build"
              className="font-mono text-xs"
              placeholder="bunx tsc --noEmit"
              value={form.checkBuild}
              onChange={set("checkBuild")}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="p-test">Tests</FieldLabel>
            <Input
              id="p-test"
              className="font-mono text-xs"
              placeholder="bun test"
              value={form.checkTest}
              onChange={set("checkTest")}
            />
            <FieldDescription>
              Use <code className="font-mono">{"{files}"}</code> for the files to test (the
              regression test when reproducing), e.g.{" "}
              <code className="font-mono">{"vitest run {files}"}</code>.
            </FieldDescription>
          </Field>
        </Section>

        <Section
          title="Webhook security"
          description="Optional secrets to verify that events really come from Vercel or Sentry."
        >
          <Field>
            <FieldLabel htmlFor="p-vverify">Vercel verify token</FieldLabel>
            <Input
              id="p-vverify"
              className="font-mono"
              value={form.vercelVerifyToken}
              onChange={set("vercelVerifyToken")}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="p-vsecret">Vercel drain secret</FieldLabel>
            <Input
              id="p-vsecret"
              type="password"
              placeholder={project.hasVercelSecret ? "Saved. Type to replace it" : "Not set"}
              value={form.vercelSecret}
              onChange={set("vercelSecret")}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="p-ssecret">Sentry client secret</FieldLabel>
            <Input
              id="p-ssecret"
              type="password"
              placeholder={project.hasSentrySecret ? "Saved. Type to replace it" : "Not set"}
              value={form.sentrySecret}
              onChange={set("sentrySecret")}
            />
          </Field>
        </Section>
        {/* Only shows up when there's something to save, and stays in reach while scrolling. */}
        {dirty && (
          <div className="sticky bottom-4 z-10 border-0! py-0!">
            <div className="flex items-center gap-3 rounded-xl bg-popover px-4 py-2.5 shadow-[0_0_0_1px_rgb(255_255_255/0.08),0_8px_24px_-6px_rgb(0_0_0/0.6)] animate-in fade-in-0 slide-in-from-bottom-2 duration-200 ease-(--ease-out)">
              <span className="t-13 flex-1 text-muted-foreground">You have unsaved changes</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setForm(initial)}>
                Discard
              </Button>
              <Button type="submit" size="sm" disabled={update.isPending}>
                {update.isPending && <Spinner />} Save changes
              </Button>
            </div>
          </div>
        )}
      </form>

      <Section
        title="Danger zone"
        description="Rotate the ingest key if it leaked, or delete the project and its incidents."
      >
        <div className="flex flex-wrap gap-3">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={rotate.isPending}>
                <ArrowsClockwiseIcon /> Rotate ingest key
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Rotate the ingest key?</AlertDialogTitle>
                <AlertDialogDescription>
                  Existing drains, webhooks and CLI configs stop working until you update them with
                  the new URL.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => rotate.mutate()}>Rotate</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">
                <TrashIcon /> Delete project
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {project.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  All incidents, events, analyses and fixes for this project are deleted. Open PRs
                  on GitHub are left alone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-white hover:bg-destructive/90"
                  onClick={() =>
                    del.mutate(project.id, { onSuccess: () => router.push("/projects") })
                  }
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </Section>
    </div>
  );
}
