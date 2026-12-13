-- A random id per install for anonymous usage stats (self-hosted only; see telemetry.ts).
CREATE TABLE "Instance" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "telemetryId" TEXT NOT NULL,
    "lastHeartbeatAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Instance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Instance_telemetryId_key" ON "Instance"("telemetryId");
