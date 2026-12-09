-- DropIndex
DROP INDEX "ChatTransfer_byUserId_createdAt_idx";

-- AlterTable
ALTER TABLE "ChatTransfer" ADD COLUMN     "ownerId" TEXT;

-- CreateIndex
CREATE INDEX "ChatTransfer_ownerId_createdAt_idx" ON "ChatTransfer"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatTransfer_leadId_idx" ON "ChatTransfer"("leadId");

-- AddForeignKey
ALTER TABLE "ChatTransfer" ADD CONSTRAINT "ChatTransfer_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

