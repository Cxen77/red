ALTER TYPE "IncidentStage" ADD VALUE 'reproducing';
ALTER TYPE "IncidentStage" ADD VALUE 'recovered';

ALTER TABLE "Project" ADD COLUMN "requireCi" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Fix" ADD COLUMN "mergeSha" TEXT,
ADD COLUMN "deployedRelease" TEXT,
ADD COLUMN "deployedAt" TIMESTAMP(3),
ADD COLUMN "testPath" TEXT,
ADD COLUMN "testContent" TEXT,
ADD COLUMN "reproduction" JSONB,
ADD COLUMN "autoOpen" BOOLEAN NOT NULL DEFAULT false;
