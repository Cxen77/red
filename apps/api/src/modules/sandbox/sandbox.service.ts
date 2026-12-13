import { prisma } from "@hotfix/db";
import { env } from "../../config/env";
import { decrypt } from "../../lib/crypto";
import { logger } from "../../lib/logger";
import type { GithubClient } from "../github/github.client";
import { TarballTooLargeError } from "../github/github.client";
import { DockerRunner } from "./docker";
import { E2BRunner } from "./e2b";
import { maxTarballBytes, type SandboxResult, type SandboxRunner } from "./runner";

type RunnerFactory = (workspaceId: string) => Promise<SandboxRunner | null>;

/**
 * A local Docker container when SANDBOX_RUNNER=docker, else E2B with the workspace's own key,
 * else nothing (the default: rely on the repo's CI, and no reproduction).
 */
let factory: RunnerFactory = async (workspaceId) => {
  if (env.SANDBOX_RUNNER === "docker") return new DockerRunner({ image: env.SANDBOX_DOCKER_IMAGE });
  const row = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  return row?.e2bApiKeyEnc ? new E2BRunner(decrypt(row.e2bApiKeyEnc)) : null;
};

/** For tests: swap the runner. */
export function setSandboxRunnerFactory(f: RunnerFactory) {
  factory = f;
}

export function sandboxRunnerFor(workspaceId: string) {
  return factory(workspaceId);
}

/**
 * Run the project's check commands against the PR's head commit. Null when the workspace has
 * no sandbox or the project has no commands.
 */
export async function runSandboxChecks(
  fix: {
    id: string;
    headSha: string | null;
    edits: unknown;
    incident: {
      workspaceId: string;
      project: {
        repoOwner: string;
        repoName: string;
        checkInstall: string | null;
        checkBuild: string | null;
        checkTest: string | null;
      };
    };
  },
  gh: GithubClient,
): Promise<{ runner: string; result: SandboxResult } | null> {
  const { project } = fix.incident;
  if (!fix.headSha || (!project.checkBuild && !project.checkTest)) return null;
  const runner = await factory(fix.incident.workspaceId);
  if (!runner) return null;
  // Downloaded here, with the installation token; the token never goes into the sandbox.
  let tarball: ArrayBuffer;
  try {
    tarball = await gh.downloadTarball(
      project.repoOwner,
      project.repoName,
      fix.headSha,
      maxTarballBytes(),
    );
  } catch (err) {
    if (!(err instanceof TarballTooLargeError)) throw err;
    return {
      runner: runner.name,
      result: { status: "error", steps: [], error: err.message, durationMs: 0 },
    };
  }
  const changedFiles = [
    ...new Set(((fix.edits as { path: string }[] | null) ?? []).map((e) => e.path)),
  ];
  logger.info("running sandbox checks", { fixId: fix.id, runner: runner.name });
  const result = await runner.run({
    tarball,
    changedFiles,
    commands: {
      install: project.checkInstall,
      build: project.checkBuild,
      test: project.checkTest,
    },
  });
  return { runner: runner.name, result };
}

/** Sandbox steps in the same shape as CI checks, for the fix card. */
export function sandboxViews(r: SandboxResult) {
  return r.steps.map((s) => ({
    name: `Sandbox: ${s.name}`,
    state: s.exitCode === 0 ? "passed" : "failed",
    url: null,
    details: s.exitCode === 0 ? null : s.output.slice(-500),
  }));
}
