import { test } from "bun:test";
import { type Prisma, type Project, prisma } from "@hotfix/db";
import { testDatabaseUrl } from "./test-url";

export async function resetDb() {
  const expected = new URL(testDatabaseUrl(process.env.TEST_DATABASE_URL!)).pathname.slice(1);
  await prisma.$transaction(async (tx) => {
    const [actual] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (actual?.name !== expected) throw new Error("Unexpected database connection");
    const tables = await tx.$queryRaw<{ name: string }[]>`
      SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await tx.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => t.name).join(", ")} RESTART IDENTITY CASCADE`,
    );
  });
}

export function race(name: string, run: (iteration: number) => Promise<void>) {
  test(name, async () => {
    for (let i = 0; i < 20; i++) {
      await resetDb();
      await run(i);
    }
  }, 60000);
}

export function workspace() {
  return prisma.workspace.create({ data: { name: "Test workspace" } });
}

export async function project(autoAnalyze = false) {
  return prisma.project.create({
    data: {
      workspaceId: (await workspace()).id,
      name: "App",
      slug: "app",
      repoOwner: "team",
      repoName: "app",
      ingestKey: crypto.randomUUID(),
      githubInstallationId: 1,
      autoAnalyze,
    },
  });
}

export function incident(p: Project, overrides: Partial<Prisma.IncidentUncheckedCreateInput> = {}) {
  return prisma.incident.create({
    data: {
      workspaceId: p.workspaceId,
      projectId: p.id,
      seq: 1,
      fingerprint: "fp",
      title: "Error",
      message: "error",
      ...overrides,
    },
  });
}

export async function fix(
  overrides: Partial<Prisma.FixUncheckedCreateInput> = {},
  incidentId?: string,
) {
  return prisma.fix.create({
    data: {
      incidentId: incidentId ?? (await incident(await project())).id,
      status: "pr_open",
      prNumber: 1,
      headSha: "A",
      branch: "fix",
      ciSha: "A",
      ciStatus: "passed",
      ...overrides,
    },
  });
}

export function job() {
  return prisma.job.create({
    data: { type: "notify", payload: { incidentId: "incident", kind: "new" } },
  });
}

export function jobs() {
  return prisma.job.findMany({ select: { type: true, payload: true }, orderBy: { type: "asc" } });
}
