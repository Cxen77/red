-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "checkBuild" TEXT,
ADD COLUMN     "checkInstall" TEXT,
ADD COLUMN     "checkTest" TEXT;

-- AlterTable
ALTER TABLE "WorkspaceSettings" ADD COLUMN     "e2bApiKeyEnc" TEXT,
ADD COLUMN     "e2bApiKeyHint" TEXT;

