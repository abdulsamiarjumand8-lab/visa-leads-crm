// Background worker: processes webhook events (runs the bot and sends replies).
// Phase 2 adds follow-ups here; Phase 4 adds the 9 PM daily report.
// Start locally with: npm run worker

import "dotenv/config";
import { db } from "@/lib/db";
import { processWebhookEvent } from "@/lib/events";
import { releaseUnfinished } from "@/lib/leads/queue";
import { sendWindowWarnings } from "@/lib/leads/window-warnings";
import { getBoss, QUEUES } from "@/lib/queue";

async function main() {
  const boss = await getBoss();

  // One event at a time, so two quick messages from the same person
  // can't race each other through the bot.
  await boss.work<{ eventId: string }>(
    QUEUES.webhookEvent,
    { batchSize: 1, pollingIntervalSeconds: 0.5 },
    async ([job]) => {
      await processWebhookEvent(job.data.eventId);
    },
  );

  // Safety net: every minute, pick up events that were saved but never queued/processed.
  await boss.schedule(QUEUES.sweep, "* * * * *", {}, { tz: "Asia/Karachi" });
  await boss.work(QUEUES.sweep, async () => {
    const stuck = await db.webhookEvent.findMany({
      where: { processedAt: null, receivedAt: { lt: new Date(Date.now() - 60_000) } },
      orderBy: { receivedAt: "asc" },
      take: 50,
      select: { id: true },
    });
    for (const e of stuck) {
      await processWebhookEvent(e.id).catch((err) => console.error("[sweep]", e.id, err));
    }
    // 22 and 23 hours after a client's last message: warn the person handling the chat
    await sendWindowWarnings().catch((err) => console.error("[window-warnings]", err));
    // Privacy: raw webhook copies are only needed for debugging; keep them 30 days.
    await db.webhookEvent.deleteMany({
      where: { processedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } },
    });
  });

  // Midnight (Pakistan time): unfinished queue leads go back to the waiting pool.
  await boss.schedule(QUEUES.releaseQueues, "0 0 * * *", {}, { tz: "Asia/Karachi" });
  await boss.work(QUEUES.releaseQueues, async () => {
    const { released } = await releaseUnfinished();
    if (released) console.log(`[queue] released ${released} unfinished queue lead(s) back to the pool`);
  });

  console.log("Worker running. Press Ctrl+C to stop.");
  const stop = async () => {
    await boss.stop({ graceful: true });
    await db.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
