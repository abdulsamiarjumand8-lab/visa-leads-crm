-- Transfer numbers become one shared list; each number can be given to any number of team members.

-- CreateTable
CREATE TABLE "UserTransferNumber" (
    "userId" TEXT NOT NULL,
    "numberId" TEXT NOT NULL,

    CONSTRAINT "UserTransferNumber_pkey" PRIMARY KEY ("userId","numberId")
);

-- Keep who has which number. If several people had the same number, the oldest row becomes the shared one.
INSERT INTO "UserTransferNumber" ("userId", "numberId")
SELECT t."userId", k."id"
FROM "TransferNumber" t
JOIN (SELECT DISTINCT ON ("number") "id", "number" FROM "TransferNumber" ORDER BY "number", "createdAt", "id") k ON k."number" = t."number"
WHERE t."active"
ON CONFLICT DO NOTHING;

UPDATE "TransferNumber" k
SET "active" = true,
    "label" = COALESCE(k."label", (SELECT d."label" FROM "TransferNumber" d WHERE d."number" = k."number" AND d."label" IS NOT NULL ORDER BY d."createdAt" LIMIT 1))
WHERE k."id" IN (SELECT "numberId" FROM "UserTransferNumber");

DELETE FROM "TransferNumber" WHERE "id" NOT IN (SELECT "numberId" FROM "UserTransferNumber");

-- DropForeignKey
ALTER TABLE "TransferNumber" DROP CONSTRAINT "TransferNumber_userId_fkey";

-- DropIndex
DROP INDEX "TransferNumber_userId_number_key";

-- AlterTable
ALTER TABLE "TransferNumber" DROP COLUMN "active", DROP COLUMN "userId";

-- CreateIndex
CREATE UNIQUE INDEX "TransferNumber_number_key" ON "TransferNumber"("number");

-- AddForeignKey
ALTER TABLE "UserTransferNumber" ADD CONSTRAINT "UserTransferNumber_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserTransferNumber" ADD CONSTRAINT "UserTransferNumber_numberId_fkey" FOREIGN KEY ("numberId") REFERENCES "TransferNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE;
