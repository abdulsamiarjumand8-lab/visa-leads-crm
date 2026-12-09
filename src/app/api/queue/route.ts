// The signed-in agent's queue: current batch, progress and how many leads are waiting.
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getMyQueue, poolCount, QueueError, startOfTodayPkt, topUpQueue } from "@/lib/leads/queue";
import { getQueueBatchSize } from "@/lib/settings";

export const dynamic = "force-dynamic";

export interface QueueResponse {
  /** true = Auto mode (a new lead comes in as each one is finished) */
  auto: boolean;
  batchSize: number;
  batchTotal: number;
  batchDone: number;
  waiting: number;
  doneToday: number;
  items: { leadId: string; name: string; brand: string; status: string; needsPerson: boolean; batch: number }[];
}

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "AGENT") return NextResponse.json({ error: "Agents only" }, { status: 403 });

  // Auto mode: new leads that arrived since the last look fill any free places
  const me = await db.user.findUnique({ where: { id: user.id }, select: { queueAuto: true } });
  const auto = !!me?.queueAuto;
  if (auto) await topUpQueue(user.id).catch((e) => { if (!(e instanceof QueueError)) throw e; });

  const [items, batchSize, waiting, doneToday] = await Promise.all([
    getMyQueue(user.id),
    getQueueBatchSize(),
    poolCount(user.brandIds),
    db.queueItem.count({ where: { userId: user.id, doneAt: { gte: startOfTodayPkt() } } }),
  ]);
  // Progress within the current batch (a batch can be smaller than the batch size if few leads were waiting)
  let batchTotal = 0;
  let batchDone = 0;
  if (items.length) {
    const where = { userId: user.id, batch: items[0].batch, assignedAt: { gte: startOfTodayPkt() } };
    [batchTotal, batchDone] = await Promise.all([
      db.queueItem.count({ where }),
      db.queueItem.count({ where: { ...where, doneAt: { not: null } } }),
    ]);
  }
  const body: QueueResponse = {
    auto,
    batchSize,
    batchTotal,
    batchDone,
    waiting,
    doneToday,
    // Same priority as "Get next": wants a person, then booked consultation, then oldest
    items: [...items]
      .sort((a, b) =>
        Number(b.lead.botPaused) - Number(a.lead.botPaused) ||
        Number(b.lead.status === "CONSULTATION_BOOKED") - Number(a.lead.status === "CONSULTATION_BOOKED"))
      .map((i) => ({
      leadId: i.leadId,
      name: i.lead.name ?? i.lead.profileName ?? `+${i.lead.waNumber}`,
      brand: i.lead.brand.name,
      status: i.lead.status,
      needsPerson: i.lead.botPaused,
      batch: i.batch,
    })),
  };
  return NextResponse.json(body);
}
