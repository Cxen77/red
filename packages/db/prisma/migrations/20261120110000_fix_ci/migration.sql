-- AlterEnum
ALTER TYPE "IncidentStage" ADD VALUE 'needs_human';

-- AlterTable
ALTER TABLE "Fix" ADD COLUMN     "ciAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ciChecks" JSONB,
ADD COLUMN     "ciStartedAt" TIMESTAMP(3),
ADD COLUMN     "ciStatus" TEXT,
ADD COLUMN     "ciSummary" TEXT;

