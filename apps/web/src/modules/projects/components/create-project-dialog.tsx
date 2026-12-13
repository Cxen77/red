"use client";

import { GithubLogoIcon, LockSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useGithubInstallations } from "@/modules/settings/hooks/use-settings";
import { useCreateProject } from "../hooks/use-projects";

/** Accepts "owner/repo", "github.com/owner/repo" or a full clone URL. */
export function parseRepo(input: string): { owner: string; repo: string } | null {
  const m = /(?:github\.com[/:])?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
    input.trim(),
  );
  return m ? { owner: m[1]!, repo: m[2]! } : null;
}

export function selectedRepository<T extends { owner: string; name: string }>(
  repos: T[],
  selected: string,
) {
  return repos.length === 1 ? repos[0] : repos.find((r) => `${r.owner}/${r.name}` === selected);
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  trigger = true,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: boolean;
}) {
  const router = useRouter();
  const create = useCreateProject();
  const installs = useGithubInstallations();
  const [name, setName] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [filter, setFilter] = useState("");
  const all = (installs.data?.installations ?? []).flatMap((i) => i.repos);
  const selected = selectedRepository(all, repo);
  const shown = all.filter((r) =>
    `${r.owner}/${r.name}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  function pick(r: { owner: string; name: string; defaultBranch: string }) {
    setRepo(`${r.owner}/${r.name}`);
    setBranch("");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    create.mutate(
      {
        name: name.trim() || selected.name,
        repoOwner: selected.owner,
        repoName: selected.name,
        defaultBranch: branch.trim() || selected.defaultBranch,
      },
      {
        onSuccess: (project) => {
          onOpenChange?.(false);
          router.push(`/projects/${project.id}?tab=connect`);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && (
        <DialogTrigger asChild>
          <Button size="sm">
            <PlusIcon /> New project
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              A project links one deployed app to the GitHub repo IncidentLens should fix.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="my-6">
            {create.isError && (
              <Alert variant="destructive">
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            )}
            <Field>
              <FieldLabel htmlFor="repo-filter">Repository</FieldLabel>
              {installs.isPending ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner className="size-3" /> Loading your repositories…
                </div>
              ) : installs.isError ? (
                <p className="text-sm text-warning">{errorMessage(installs.error)}</p>
              ) : all.length === 0 ? (
                <div className="grid gap-3 rounded-lg bg-white/[0.03] p-4 text-sm text-muted-foreground shadow-[0_0_0_1px_rgb(255_255_255/0.05)]">
                  Install IncidentLens's GitHub App on the repository you want it to watch. You need write
                  access to it. You'll come back here after.
                  {installs.data?.installUrl && (
                    <Button asChild size="sm" className="w-fit">
                      <a href={installs.data.installUrl}>
                        <GithubLogoIcon /> Install on GitHub
                      </a>
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  {all.length > 6 && (
                    <Input
                      id="repo-filter"
                      placeholder="Search repositories"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      autoFocus
                    />
                  )}
                  <div className="grid max-h-56 gap-1 overflow-y-auto">
                    {shown.map((r) => {
                      const full = `${r.owner}/${r.name}`;
                      return (
                        <label
                          key={full}
                          className={cn(
                            "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-highlight has-focus-visible:bg-highlight",
                            selected === r &&
                              "bg-mint/10 outline outline-1 -outline-offset-1 outline-mint",
                          )}
                        >
                          <input
                            type="radio"
                            name="repository"
                            checked={selected === r}
                            onChange={() => pick(r)}
                            className="accent-mint"
                          />
                          <span className="inline-flex items-center gap-2 font-mono text-[13px]">
                            {r.private && <LockSimpleIcon className="size-3.5 text-faint" />}
                            {full}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <FieldDescription>
                    Only repositories you can push to are listed. Not there?{" "}
                    {installs.data?.installUrl && (
                      <a href={installs.data.installUrl} className="text-mint hover:underline">
                        Install the app on more repositories
                      </a>
                    )}
                    .
                  </FieldDescription>
                </>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="name">Display name</FieldLabel>
                <Input
                  id="name"
                  placeholder={selected?.name ?? "acme-web"}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="branch">Base branch</FieldLabel>
                <Input
                  id="branch"
                  placeholder={selected?.defaultBranch || "Repository default"}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                />
              </Field>
            </div>
          </FieldGroup>
          <DialogFooter>
            {!selected && (
              <span className="self-center text-xs text-muted-foreground">Pick a repository</span>
            )}
            <Button type="submit" disabled={!selected || create.isPending}>
              {create.isPending && <Spinner />} Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
