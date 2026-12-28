-- Speeds up the chat list, which is sorted by newest message first (chats without messages last).
-- Only adds an index: no data is changed.
CREATE INDEX "Lead_lastMessageAt_createdAt_idx" ON "Lead"("lastMessageAt" DESC NULLS LAST, "createdAt" DESC);
