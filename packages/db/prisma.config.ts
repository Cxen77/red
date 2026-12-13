import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "prisma/config";

// The monorepo keeps a single .env at the root. Load it if present (no-op in Docker/CI).
for (const file of [
  resolve(import.meta.dirname, "../../.env"),
  resolve(import.meta.dirname, ".env"),
]) {
  if (existsSync(file) && !process.env.DATABASE_URL) process.loadEnvFile(file);
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "bun prisma/seed.ts",
  },
  datasource: {
    // `prisma generate` doesn't need a live database, so fall back to a placeholder.
    url: process.env.DATABASE_URL ?? "postgresql://hotfix:hotfix@localhost:5432/hotfix",
  },
});
