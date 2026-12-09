-- CreateEnum
CREATE TYPE "BotStepType" AS ENUM ('QUESTION', 'CHECKLIST', 'BOOKING');

-- CreateEnum
CREATE TYPE "AnswerType" AS ENUM ('BUTTONS', 'FREE_TEXT');

-- AlterTable
ALTER TABLE "Brand" ADD COLUMN     "botEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "answers" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "BotStep" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "type" "BotStepType" NOT NULL,
    "label" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answerType" "AnswerType" NOT NULL DEFAULT 'FREE_TEXT',
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "saveTo" TEXT NOT NULL DEFAULT 'custom',
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "BotStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotFaq" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "keywords" TEXT[],
    "answer" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "BotFaq_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BotStep_brandId_position_idx" ON "BotStep"("brandId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "BotStep_brandId_key_key" ON "BotStep"("brandId", "key");

-- CreateIndex
CREATE INDEX "BotFaq_brandId_position_idx" ON "BotFaq"("brandId", "position");

-- AddForeignKey
ALTER TABLE "BotStep" ADD CONSTRAINT "BotStep_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotFaq" ADD CONSTRAINT "BotFaq_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
