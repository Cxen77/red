-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('error', 'spike', 'slow');

-- AlterTable
ALTER TABLE "Incident" ADD COLUMN     "calmSince" TIMESTAMP(3),
ADD COLUMN     "kind" "IncidentKind" NOT NULL DEFAULT 'error';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "alertSensitivity" TEXT NOT NULL DEFAULT 'normal',
ADD COLUMN     "lastDetectAt" TIMESTAMP(3),
ADD COLUMN     "mutedRoutes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "RouteMetric" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "minute" TIMESTAMP(3) NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "errors5xx" INTEGER NOT NULL DEFAULT 0,
    "timed" INTEGER NOT NULL DEFAULT 0,
    "latency" INTEGER[] DEFAULT ARRAY[]::INTEGER[],

    CONSTRAINT "RouteMetric_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RouteMetric_minute_idx" ON "RouteMetric"("minute");

-- CreateIndex
CREATE UNIQUE INDEX "RouteMetric_projectId_route_minute_key" ON "RouteMetric"("projectId", "route", "minute");

-- AddForeignKey
ALTER TABLE "RouteMetric" ADD CONSTRAINT "RouteMetric_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

