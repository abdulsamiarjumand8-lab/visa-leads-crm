/*
  Warnings:

  - You are about to drop the column `refCode` on the `Lead` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Lead_refCode_key";

-- AlterTable
ALTER TABLE "Lead" DROP COLUMN "refCode";
