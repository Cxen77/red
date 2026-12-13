-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN "dodoCustomerId" TEXT,
ADD COLUMN "subscriptionId" TEXT,
ADD COLUMN "subscriptionStatus" TEXT,
ADD COLUMN "subscriptionPlan" TEXT,
ADD COLUMN "currentPeriodEnd" TIMESTAMP(3),
ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "subscriptionEventAt" TIMESTAMP(3),
ADD COLUMN "subscribedAt" TIMESTAMP(3),
ADD COLUMN "lapsedAt" TIMESTAMP(3),
ADD COLUMN "dataClearedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "BillingEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "workspaceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillingEvent_createdAt_idx" ON "BillingEvent"("createdAt");

-- CreateIndex
CREATE INDEX "Workspace_dodoCustomerId_idx" ON "Workspace"("dodoCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_subscriptionId_key" ON "Workspace"("subscriptionId");
