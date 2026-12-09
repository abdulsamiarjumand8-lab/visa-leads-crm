// Background job queue (pg-boss) stored in the same PostgreSQL database,
// so no extra service (like Redis) is needed.

import PgBoss from "pg-boss";

export const QUEUES = {
  webhookEvent: "webhook-event",
  sweep: "sweep-unprocessed-events",
  releaseQueues: "release-unfinished-queues",
} as const;

const g = globalThis as unknown as { boss?: Promise<PgBoss> };

export function getBoss(): Promise<PgBoss> {
  g.boss ??= (async () => {
    const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schema: "pgboss" });
    boss.on("error", (e) => console.error("[queue]", e));
    await boss.start();
    for (const q of Object.values(QUEUES)) await boss.createQueue(q);
    return boss;
  })().catch((e) => {
    g.boss = undefined;
    throw e;
  });
  return g.boss;
}

export async function enqueueWebhookEvent(eventId: string): Promise<void> {
  const boss = await getBoss();
  await boss.send(QUEUES.webhookEvent, { eventId }, { retryLimit: 3, retryDelay: 15, retryBackoff: true });
}
