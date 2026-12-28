-- When each person last had the CRM open. Only adds an empty column.
ALTER TABLE "User" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
