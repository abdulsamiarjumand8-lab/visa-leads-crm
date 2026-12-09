-- AlterEnum
ALTER TYPE "BotStepType" ADD VALUE 'DOCUMENTS';

-- AlterEnum
ALTER TYPE "LeadStatus" ADD VALUE 'TRANSFERRED';

-- AlterTable
ALTER TABLE "BotStep" ADD COLUMN     "autoTransfer" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "minFiles" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "docsReceived" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "transferNumber" TEXT,
ADD COLUMN     "transferredAt" TIMESTAMP(3),
ADD COLUMN     "windowWarnLevel" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "alertEmail" TEXT;

-- CreateTable
CREATE TABLE "TransferNumber" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "label" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransferNumber_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatTransfer" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "toNumber" TEXT NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "byUserId" TEXT,
    "reason" TEXT NOT NULL,
    "clientTold" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TransferNumber_userId_number_key" ON "TransferNumber"("userId", "number");

-- CreateIndex
CREATE INDEX "ChatTransfer_createdAt_idx" ON "ChatTransfer"("createdAt");

-- CreateIndex
CREATE INDEX "ChatTransfer_byUserId_createdAt_idx" ON "ChatTransfer"("byUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "TransferNumber" ADD CONSTRAINT "TransferNumber_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatTransfer" ADD CONSTRAINT "ChatTransfer_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatTransfer" ADD CONSTRAINT "ChatTransfer_byUserId_fkey" FOREIGN KEY ("byUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

