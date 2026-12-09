-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "workingAt" TIMESTAMP(3),
ADD COLUMN     "workingById" TEXT;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_workingById_fkey" FOREIGN KEY ("workingById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
