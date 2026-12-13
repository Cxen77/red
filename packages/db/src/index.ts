import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export * from "./generated/prisma/client";

const globalForPrisma = globalThis as unknown as { __hotfixPrisma?: PrismaClient };

export function createPrismaClient(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

/** Process-wide Prisma client (re-used across hot reloads in dev). */
export const prisma: PrismaClient = globalForPrisma.__hotfixPrisma ?? createPrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.__hotfixPrisma = prisma;
