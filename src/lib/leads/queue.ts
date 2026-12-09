// The agent queue: an agent clicks "Get next 5 leads", works them, presses Done on each,
// and only then can take the next batch. Unfinished leads go back to the pool at midnight.

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { pktDayStart } from "@/lib/labels";
import { getQueueBatchSize } from "@/lib/settings";

export class QueueError extends Error {}

const OPEN = { doneAt: null, releasedAt: null } as const;

/** Midnight today in Pakistan time (as a UTC Date). */
export function startOfTodayPkt(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now);
  return pktDayStart(ymd);
}

/** Leads waiting to be taken: not assigned, not closed, not opted out, not in anyone's queue. */
export function poolWhere(brandIds?: string[]): Prisma.LeadWhereInput {
  return {
    ...(brandIds ? { brandId: { in: brandIds } } : {}), // no list = every brand (admin view)
    assignedAgentId: null,
    optedOut: false,
    status: { notIn: ["CLIENT", "NOT_INTERESTED", "TRANSFERRED"] },
    queueItems: { none: OPEN },
  };
}

export async function poolCount(brandIds: string[]): Promise<number> {
  return db.lead.count({ where: poolWhere(brandIds) });
}

/** The agent's current (open) batch plus today's progress. */
export async function getMyQueue(userId: string) {
  const items = await db.queueItem.findMany({
    where: { userId, ...OPEN },
    orderBy: { assignedAt: "asc" },
    include: {
      lead: {
        select: {
          id: true, name: true, profileName: true, waNumber: true, status: true, botPaused: true,
          brand: { select: { name: true } },
        },
      },
    },
  });
  return items;
}

/**
 * Gives the agent the next batch of waiting leads from their brands.
 * Order: leads who asked for a person first, then booked consultations, then oldest first.
 * Uses row locks (SKIP LOCKED) so two agents clicking at the same moment never get the same lead.
 */
export async function pullNextBatch(userId: string): Promise<{ taken: number }> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { brands: { select: { brandId: true } } },
  });
  if (!user || !user.active) throw new QueueError("Your account is not active.");
  const brandIds = user.brands.map((b) => b.brandId);
  if (brandIds.length === 0) throw new QueueError("You aren't assigned to any brand yet. Ask an admin.");

  const open = await db.queueItem.count({ where: { userId, ...OPEN } });
  if (open > 0) throw new QueueError(`Finish your current ${open} lead${open === 1 ? "" : "s"} first.`);

  const size = await getQueueBatchSize();
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT l.id FROM "Lead" l
      WHERE l."brandId" = ANY(${brandIds}::text[])
        AND l."assignedAgentId" IS NULL
        AND l."optedOut" = false
        AND l.status NOT IN ('CLIENT', 'NOT_INTERESTED', 'TRANSFERRED')
        AND NOT EXISTS (
          SELECT 1 FROM "QueueItem" q
          WHERE q."leadId" = l.id AND q."doneAt" IS NULL AND q."releasedAt" IS NULL
        )
      ORDER BY l."botPaused" DESC, (l.status = 'CONSULTATION_BOOKED') DESC, l."createdAt" ASC
      LIMIT ${size}
      FOR UPDATE SKIP LOCKED`;
    if (rows.length === 0) return { taken: 0 };

    const batchesToday = await tx.queueItem.findMany({
      where: { userId, assignedAt: { gte: startOfTodayPkt() } },
      distinct: ["batch"],
      select: { batch: true },
    });
    const batch = batchesToday.length + 1;

    const ids = rows.map((r) => r.id);
    await tx.queueItem.createMany({ data: ids.map((leadId) => ({ userId, leadId, batch })) });
    await tx.lead.updateMany({ where: { id: { in: ids } }, data: { assignedAgentId: userId } });
    await tx.task.updateMany({ where: { leadId: { in: ids }, completedAt: null }, data: { assignedToId: userId } });
    await tx.auditLog.create({
      data: { actorId: userId, action: "queue.pulled", entity: "QueueItem", meta: { count: ids.length, batch } },
    });
    return { taken: ids.length };
  });
}

/** Marks one queue lead as done. The lead's status must have been moved on from "New". */
export async function markDone(userId: string, leadId: string): Promise<void> {
  const item = await db.queueItem.findFirst({ where: { userId, leadId, ...OPEN }, include: { lead: true } });
  if (!item) throw new QueueError("This lead isn't in your queue.");
  if (item.lead.status === "NEW") {
    throw new QueueError("Change the lead's status first (for example to Contacted), then press Done.");
  }
  await db.queueItem.update({ where: { id: item.id }, data: { doneAt: new Date() } });
  await db.auditLog.create({
    data: { actorId: userId, action: "queue.done", entity: "Lead", entityId: leadId, meta: { status: item.lead.status } },
  });
}

/**
 * Midnight job: puts every unfinished queue lead back in the waiting pool.
 * Leads still on "New" (nobody really worked them) are also un-assigned so anyone can take them.
 */
export async function releaseUnfinished(now = new Date(), userId?: string): Promise<{ released: number }> {
  const open = await db.queueItem.findMany({
    where: { ...OPEN, ...(userId ? { userId } : {}) }, // one agent (admin "Release" button) or everyone (midnight)
    include: { lead: { select: { status: true } } },
  });
  if (open.length === 0) return { released: 0 };
  const untouched = open.filter((i) => i.lead.status === "NEW").map((i) => i.leadId);
  await db.$transaction([
    db.queueItem.updateMany({ where: { id: { in: open.map((i) => i.id) } }, data: { releasedAt: now } }),
    db.lead.updateMany({ where: { id: { in: untouched } }, data: { assignedAgentId: null } }),
    db.task.updateMany({ where: { leadId: { in: untouched }, completedAt: null }, data: { assignedToId: null } }),
    db.auditLog.create({ data: { action: "queue.released", entity: "QueueItem", meta: { count: open.length } } }),
  ]);
  return { released: open.length };
}

/** For the admin Team page: each agent's open batch progress today. */
export async function teamQueueProgress() {
  const items = await db.queueItem.findMany({
    where: { assignedAt: { gte: startOfTodayPkt() } },
    select: { userId: true, doneAt: true, releasedAt: true },
  });
  const byUser = new Map<string, { open: number; doneToday: number }>();
  for (const i of items) {
    const s = byUser.get(i.userId) ?? { open: 0, doneToday: 0 };
    if (i.doneAt) s.doneToday++;
    else if (!i.releasedAt) s.open++;
    byUser.set(i.userId, s);
  }
  return byUser;
}
