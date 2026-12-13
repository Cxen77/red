"use client";

import { ArrowSquareOutIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { HOSTED } from "@/lib/hosted";
import { useSettings, useUpdateSandbox } from "../hooks/use-settings";
import { SettingsCard } from "./settings-card";

/** Optional: run a project's own checks in an E2B micro-VM when its repo has no CI. */
export function SandboxSettings() {
  const { data } = useSettings();
  const update = useUpdateSandbox();
  const [key, setKey] = useState("");
  const sandbox = data?.sandbox;
  const docker = sandbox?.provider === "docker";

  return (
    <SettingsCard
      title="Sandbox"
      description="IncidentLens proves each fix in a throwaway sandbox before it opens a PR. Without one, fixes stay unverified and their PRs never open on their own."
      badge={docker ? "Local Docker" : sandbox?.hasApiKey ? "E2B connected" : "Not configured"}
      ok={docker || !!sandbox?.hasApiKey}
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate(key.trim(), { onSuccess: () => setKey("") });
        }}
      >
        {docker ? (
          <p className="t-13 text-muted-foreground">
            This server runs sandboxes in local Docker containers (
            <code className="font-mono">SANDBOX_RUNNER=docker</code>), so no E2B key is needed. If
            reproductions fail to start, check the worker's log for a Docker error.
          </p>
        ) : (
          <>
            <Field>
              <FieldLabel htmlFor="e2b-key">E2B API key</FieldLabel>
              <Input
                id="e2b-key"
                type="password"
                autoComplete="off"
                className="font-mono"
                placeholder={
                  sandbox?.hasApiKey ? `${sandbox.apiKeyPreview} (saved, type to replace)` : "e2b_…"
                }
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <FieldDescription>
                Use your own E2B key.{" "}
                <a
                  href="https://e2b.dev/dashboard?tab=keys"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-foreground underline decoration-white/30 underline-offset-2 hover:decoration-white"
                >
                  Get a key <ArrowSquareOutIcon className="size-3" />
                </a>
              </FieldDescription>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!key.trim() || update.isPending}>
                {update.isPending && <Spinner />} Save key
              </Button>
              {sandbox?.hasApiKey && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={update.isPending}
                  onClick={() => update.mutate("")}
                >
                  Remove
                </Button>
              )}
            </div>
          </>
        )}
        <details className="group">
          <summary className="t-12 flex cursor-pointer list-none items-center gap-1 text-muted-foreground transition-colors duration-150 hover:text-foreground">
            <CaretRightIcon
              aria-hidden
              className="size-3 transition-transform duration-150 group-open:rotate-90"
            />
            How it works
          </summary>
          <ul className="t-12 mt-2 grid list-disc gap-1 pl-8 text-muted-foreground marker:text-faint">
            <li>
              The model's regression test runs on the commit production ran, where it must fail with
              the production error, then with the patch, where it must pass.
            </li>
            <li>
              Only your project's own install and test commands run, never commands from the AI.
            </li>
            <li>
              Only the repository goes in, no IncidentLens secrets. The network is cut after install, and
              the sandbox is destroyed afterwards.
            </li>
            <li>
              Repos without CI also get their checks run against the PR.
              {!HOSTED && (
                <>
                  {" "}
                  Self-hosted instances can use a local container with{" "}
                  <code className="font-mono">SANDBOX_RUNNER=docker</code>.
                </>
              )}
            </li>
          </ul>
        </details>
      </form>
    </SettingsCard>
  );
}
