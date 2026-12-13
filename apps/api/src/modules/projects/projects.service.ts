import { type Project, prisma } from "@hotfix/db";
import {
  type CreateProjectInput,
  type ProjectDTO,
  slugify,
  type UpdateProjectInput,
} from "@hotfix/shared";
import { capture } from "../../lib/analytics";
import { randomToken } from "../../lib/crypto";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { MAX_REGEX_PATTERNS, unsupportedRegexReason } from "../../lib/safe-regex";
import { githubUserToken } from "../auth/better-auth";
import { resolveInstallationForUser } from "../github/github.app";
import { assertCanAddProject } from "../quotas/quotas";

export function toProjectDTO(p: Project, openIncidents = 0): ProjectDTO {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    repoOwner: p.repoOwner,
    repoName: p.repoName,
    defaultBranch: p.defaultBranch,
    githubConnected: p.githubInstallationId !== null,
    ingestKey: p.ingestKey,
    autoAnalyze: p.autoAnalyze,
    autoOpenPr: p.autoOpenPr,
    requireCi: p.requireCi,
    draftPr: p.draftPr,
    environments: p.environments,
    ignorePatterns: p.ignorePatterns,
    alertSensitivity: (p.alertSensitivity as ProjectDTO["alertSensitivity"]) ?? "normal",
    mutedRoutes: p.mutedRoutes,
    checkInstall: p.checkInstall,
    checkBuild: p.checkBuild,
    checkTest: p.checkTest,
    pathPrefix: p.pathPrefix,
    vercelVerifyToken: p.vercelVerifyToken,
    hasVercelSecret: !!p.vercelSecret,
    hasSentrySecret: !!p.sentrySecret,
    createdAt: p.createdAt.toISOString(),
    openIncidents,
    lastEventAt: p.lastEventAt?.toISOString() ?? null,
  };
}

const newIngestKey = () => `hf_${randomToken(24)}`;

async function uniqueSlug(workspaceId: string, name: string, excludeId?: string) {
  const base = slugify(name);
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const taken = await prisma.project.findFirst({
      where: { workspaceId, slug, NOT: excludeId ? { id: excludeId } : undefined },
    });
    if (!taken) return slug;
  }
  return `${base}-${randomToken(3).toLowerCase()}`;
}

async function openCounts(projectIds: string[]) {
  const rows = await prisma.incident.groupBy({
    by: ["projectId"],
    where: { projectId: { in: projectIds }, status: "open" },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.projectId, r._count._all]));
}

export async function listProjects(workspaceId: string): Promise<ProjectDTO[]> {
  const projects = await prisma.project.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "asc" },
  });
  const counts = await openCounts(projects.map((p) => p.id));
  return projects.map((p) => toProjectDTO(p, counts.get(p.id) ?? 0));
}

export async function getProject(workspaceId: string, id: string): Promise<Project> {
  const project = await prisma.project.findFirst({ where: { id, workspaceId } });
  if (!project) throw notFound("Project");
  return project;
}

export async function getProjectDTO(workspaceId: string, id: string): Promise<ProjectDTO> {
  const project = await getProject(workspaceId, id);
  const counts = await openCounts([project.id]);
  return toProjectDTO(project, counts.get(project.id) ?? 0);
}

/**
 * Which installation of our GitHub App reaches owner/repo, checked with the signed-in user's own
 * GitHub token. This is what stops one workspace from pointing a project at another's repo.
 */
async function verifyRepoAccess(userId: string, owner: string, repo: string) {
  return resolveInstallationForUser(await githubUserToken(userId), owner, repo);
}

const isRegexPattern = (p: string) => p.length > 2 && p.startsWith("/") && p.endsWith("/");

/** /regex/ patterns must compile with RE2, the linear-time engine ingest runs them on. */
function validateIgnorePatterns(patterns: string[] | undefined) {
  const regexes = (patterns ?? []).filter(isRegexPattern);
  if (regexes.length > MAX_REGEX_PATTERNS)
    throw badRequest(`Use at most ${MAX_REGEX_PATTERNS} regular expressions in ignore patterns`);
  for (const pattern of regexes) {
    const reason = unsupportedRegexReason(pattern.slice(1, -1));
    if (reason) throw badRequest(`Ignore pattern ${pattern} isn't supported: ${reason}`);
  }
}

export async function createProject(
  workspaceId: string,
  userId: string,
  input: CreateProjectInput,
): Promise<ProjectDTO> {
  await assertCanAddProject(workspaceId);
  const access = await verifyRepoAccess(userId, input.repoOwner, input.repoName);
  const dup = await prisma.project.findFirst({
    where: { workspaceId, repoOwner: input.repoOwner, repoName: input.repoName },
  });
  if (dup)
    throw conflict(`${input.repoOwner}/${input.repoName} is already connected as "${dup.name}"`);
  const project = await prisma.project.create({
    data: {
      workspaceId,
      name: input.name,
      slug: await uniqueSlug(workspaceId, input.name),
      repoOwner: input.repoOwner,
      repoName: input.repoName,
      defaultBranch: input.defaultBranch ?? access.defaultBranch,
      githubInstallationId: access.installationId,
      ingestKey: newIngestKey(),
    },
  });
  capture(userId, "project_created", { workspace_id: workspaceId });
  return toProjectDTO(project);
}

export async function updateProject(
  workspaceId: string,
  userId: string,
  id: string,
  input: UpdateProjectInput,
): Promise<ProjectDTO> {
  validateIgnorePatterns(input.ignorePatterns);
  const existing = await getProject(workspaceId, id);
  const owner = input.repoOwner ?? existing.repoOwner;
  const repo = input.repoName ?? existing.repoName;
  const repoChanged = owner !== existing.repoOwner || repo !== existing.repoName;
  // Re-check access whenever the repo changes (or wasn't connected yet).
  const installationId =
    repoChanged || existing.githubInstallationId === null
      ? (await verifyRepoAccess(userId, owner, repo)).installationId
      : existing.githubInstallationId;
  const project = await prisma.project.update({
    where: { id: existing.id },
    data: {
      ...input,
      githubInstallationId: installationId,
      slug:
        input.name && input.name !== existing.name
          ? await uniqueSlug(workspaceId, input.name, id)
          : undefined,
      pathPrefix: input.pathPrefix?.replace(/^\/+|\/+$/g, ""),
      vercelVerifyToken: input.vercelVerifyToken === "" ? null : input.vercelVerifyToken,
      vercelSecret: input.vercelSecret === "" ? null : input.vercelSecret,
      sentrySecret: input.sentrySecret === "" ? null : input.sentrySecret,
      checkInstall: input.checkInstall === "" ? null : input.checkInstall,
      checkBuild: input.checkBuild === "" ? null : input.checkBuild,
      checkTest: input.checkTest === "" ? null : input.checkTest,
    },
  });
  return getProjectDTO(workspaceId, project.id);
}

export async function rotateIngestKey(workspaceId: string, id: string): Promise<ProjectDTO> {
  await getProject(workspaceId, id);
  await prisma.project.update({ where: { id }, data: { ingestKey: newIngestKey() } });
  return getProjectDTO(workspaceId, id);
}

export async function deleteProject(workspaceId: string, id: string) {
  await getProject(workspaceId, id);
  await prisma.project.delete({ where: { id } });
}
