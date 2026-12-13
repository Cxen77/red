-- CreateTable
CREATE TABLE "Deploy" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "release" TEXT NOT NULL,
    "sha" TEXT,
    "previousRelease" TEXT,
    "previousSha" TEXT,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deploy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Deploy_projectId_at_idx" ON "Deploy"("projectId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Deploy_projectId_release_key" ON "Deploy"("projectId", "release");

-- AddForeignKey
ALTER TABLE "Deploy" ADD CONSTRAINT "Deploy_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

