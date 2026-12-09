-- Agent queue mode: Manual (default) or Auto
ALTER TABLE "User" ADD COLUMN "queueAuto" BOOLEAN NOT NULL DEFAULT false;

-- How many unusable answers the lead has typed for the current bot question
ALTER TABLE "Lead" ADD COLUMN "botTries" INTEGER NOT NULL DEFAULT 0;
