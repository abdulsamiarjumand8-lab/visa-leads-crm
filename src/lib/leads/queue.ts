// The agent queue. An admin switches it on or off on the Team page.
// Queue off: nobody takes leads by hand. Every new lead goes straight to an online agent of
// its brand, in turn (shareNewLead). Leads that found nobody online are shared out later, up
// to the batch size per agent (shareWaiting). Setting a status finishes a lead.
// Queue on: two modes, chosen by each agent:
//  - Manual: each click on "Get next 5 leads" adds the next batch, even if earlier leads
//    are still open. Done takes a lead off the list.
//  - Auto: the agent always has up to 5 leads. Setting a lead's status by hand (anything
//    but New) finishes it and the next waiting lead comes in straight away.
// Unfinished leads go back to the pool at midnight in both modes.

import { Prisma, type LeadStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { pktDayStart } from "@/lib/labels";
import { onlineSince } from "@/lib/online";
import { getQueueBatchSize, isQueueOn } from "@/lib/settings";

export class QueueError extends Error {}

const OPEN = { doneAt: null, releasedAt: null } as const;
const CLOSED = ["CLIENT", "NOT_INTERESTED", "TRANSFERRED"] satisfies LeadStatus[];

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
    status: { notIn: CLOSED },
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

/** The agent's brands, or an error if they can't take leads. */
async function agentBrands(userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { brands: { select: { brandId: true } } },
  });
  if (!user || !user.active) throw new QueueError("Your account is not active.");
  const brandIds = user.brands.map((b) => b.brandId);
  if (brandIds.length === 0) throw new QueueError("You aren't assigned to any brand yet. Ask an admin.");
  return { user, brandIds };
}

/**
 * The next waiting leads of these brands, locked for this transaction.
 * Order: leads who asked for a person first, then booked consultations, then oldest first.
 * SKIP LOCKED: leads another agent is taking at this moment are passed over.
 */
function nextWaiting(tx: Prisma.TransactionClient, brandIds: string[], count: number, leadId?: string) {
  return tx.$queryRaw<WaitingLead[]>`
      SELECT l.id, l."brandId", l."botPaused", (l.status = 'CONSULTATION_BOOKED') AS booked, l."createdAt" FROM "Lead" l
      WHERE l."brandId" = ANY(${brandIds}::text[])
        AND (${leadId ?? null}::text IS NULL OR l.id = ${leadId ?? null}::text)
        AND l."assignedAgentId" IS NULL
        AND l."optedOut" = false
        AND l.status NOT IN ('CLIENT', 'NOT_INTERESTED', 'TRANSFERRED')
        AND NOT EXISTS (
          SELECT 1 FROM "QueueItem" q
          WHERE q."leadId" = l.id AND q."doneAt" IS NULL AND q."releasedAt" IS NULL
        )
      ORDER BY l."botPaused" DESC, (l.status = 'CONSULTATION_BOOKED') DESC, l."createdAt" ASC
      LIMIT ${count}
      FOR UPDATE SKIP LOCKED`;
}
type WaitingLead = { id: string; brandId: string; botPaused: boolean; booked: boolean; createdAt: Date };

/**
 * Hands up to `count` waiting leads from the agent's brands to the agent.
 * Row locks (see nextWaiting) make sure two agents clicking at the same moment never get the same lead.
 * `batch` reuses the given number (Auto mode tops up one running batch) or starts a new one.
 */
async function takeLeads(userId: string, brandIds: string[], count: number, batch?: number): Promise<number> {
  if (count <= 0) return 0;
  return db.$transaction(async (tx) => {
    const rows = await nextWaiting(tx, brandIds, count);
    if (rows.length === 0) return 0;

    if (batch === undefined) {
      const batchesToday = await tx.queueItem.findMany({
        where: { userId, assignedAt: { gte: startOfTodayPkt() } },
        distinct: ["batch"],
        select: { batch: true },
      });
      batch = batchesToday.length + 1;
    }

    const ids = rows.map((r) => r.id);
    await tx.queueItem.createMany({ data: ids.map((leadId) => ({ userId, leadId, batch: batch! })) });
    await tx.lead.updateMany({ where: { id: { in: ids } }, data: { assignedAgentId: userId } });
    await tx.task.updateMany({ where: { leadId: { in: ids }, completedAt: null }, data: { assignedToId: userId } });
    await tx.auditLog.create({
      data: { actorId: userId, action: "queue.pulled", entity: "QueueItem", meta: { count: ids.length, batch } },
    });
    return ids.length;
  });
}

// ───────── queue off: leads are shared out by themselves ─────────

/** Gives a lead that just arrived to the online agent whose turn it is. No limit per agent. */
export async function shareNewLead(leadId: string): Promise<{ shared: number }> {
  return (await isQueueOn()) ? { shared: 0 } : share(leadId);
}

/** Shares waiting leads among online agents, until each has the batch size open. */
export async function shareWaiting(): Promise<{ shared: number }> {
  if (await isQueueOn()) return { shared: 0 };
  if (!(await db.lead.findFirst({ where: poolWhere(), select: { id: true } }))) return { shared: 0 };
  return share();
}

async function share(newLeadId?: string): Promise<{ shared: number }> {
  const limit = newLeadId ? Infinity : await getQueueBatchSize();
  return db.$transaction(async (tx) => {
    // One at a time, so turns stay fair when several leads arrive together (web app and worker)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724001)`;

    const online = await tx.user.findMany({
      where: { role: "AGENT", active: true, lastSeenAt: { gt: onlineSince() }, brands: { some: {} } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        brands: { select: { brandId: true } },
        queueItems: { orderBy: { assignedAt: "desc" }, take: 1, select: { assignedAt: true } },
        // Chats that were closed some other way (e.g. moved by the bot) don't use up a place
        _count: { select: { queueItems: { where: { ...OPEN, lead: { status: { notIn: CLOSED } } } } } },
      },
    });
    const agents = online
      .map((u) => ({
        id: u.id,
        brandIds: u.brands.map((b) => b.brandId),
        last: u.queueItems[0]?.assignedAt.getTime() ?? 0,
        free: limit - u._count.queueItems,
        got: [] as { leadId: string; assignedAt: Date }[],
      }))
      .filter((a) => a.free > 0);
    if (agents.length === 0) return { shared: 0 };

    const waiting: WaitingLead[] = [];
    for (const brandId of new Set(agents.flatMap((a) => a.brandIds))) {
      const places = agents.reduce((sum, a) => sum + (a.brandIds.includes(brandId) ? a.free : 0), 0);
      waiting.push(...(await nextWaiting(tx, [brandId], newLeadId ? 1 : places, newLeadId)));
    }
    waiting.sort((a, b) =>
      Number(b.botPaused) - Number(a.botPaused) || Number(b.booked) - Number(a.booked) || a.createdAt.getTime() - b.createdAt.getTime());

    // Each lead goes to the agent who has waited longest since their last one
    let at = Math.max(Date.now(), ...agents.map((a) => a.last + 1));
    for (const lead of waiting) {
      const next = agents
        .filter((a) => a.free > 0 && a.brandIds.includes(lead.brandId))
        .sort((a, b) => a.last - b.last)[0];
      if (!next) continue;
      next.got.push({ leadId: lead.id, assignedAt: new Date(at) });
      next.last = at++;
      next.free--;
    }

    let shared = 0;
    for (const a of agents) {
      if (a.got.length === 0) continue;
      const ids = a.got.map((g) => g.leadId);
      await tx.queueItem.createMany({ data: a.got.map((g) => ({ ...g, userId: a.id, batch: 1 })) });
      await tx.lead.updateMany({ where: { id: { in: ids } }, data: { assignedAgentId: a.id } });
      await tx.task.updateMany({ where: { leadId: { in: ids }, completedAt: null }, data: { assignedToId: a.id } });
      await tx.auditLog.create({ data: { action: "queue.shared", entity: "User", entityId: a.id, meta: { leadIds: ids } } });
      shared += ids.length;
    }
    return { shared };
  }, { maxWait: 10_000, timeout: 20_000 });
}

// ───────── queue on: agents take leads ─────────

/** Manual mode: gives the agent the next batch. Leads they already have stay in their queue. */
export async function pullNextBatch(userId: string): Promise<{ taken: number }> {
  const { brandIds } = await agentBrands(userId);
  if (!(await isQueueOn())) throw new QueueError("The queue is off: new leads come to you by themselves.");
  return { taken: await takeLeads(userId, brandIds, await getQueueBatchSize()) };
}

/** Auto mode: fills the agent's queue back up to the batch size. Does nothing in Manual mode. */
export async function topUpQueue(userId: string): Promise<{ taken: number }> {
  const { user, brandIds } = await agentBrands(userId);
  if (!user.queueAuto || !(await isQueueOn())) return { taken: 0 };
  const open = await db.queueItem.findMany({ where: { userId, ...OPEN }, select: { batch: true }, orderBy: { assignedAt: "desc" } });
  const missing = (await getQueueBatchSize()) - open.length;
  return { taken: await takeLeads(userId, brandIds, missing, open[0]?.batch) };
}

/** Switches the agent between Manual and Auto. Turning Auto on fills the queue at once. */
export async function setQueueAuto(userId: string, auto: boolean): Promise<{ taken: number }> {
  await db.user.update({ where: { id: userId }, data: { queueAuto: auto } });
  await db.auditLog.create({ data: { actorId: userId, action: "queue.mode", entity: "User", entityId: userId, meta: { auto } } });
  return auto ? topUpQueue(userId) : { taken: 0 };
}

/**
 * Auto mode, or queue off: called after the agent sets a lead's status by hand (or transfers the chat).
 * If the lead is in their queue and has moved on from New, it's finished and the next lead comes in.
 * The automatic "Contacted" set by sending a reply does not count, so it never calls this.
 */
export async function autoAdvance(userId: string, leadId: string): Promise<{ finished: boolean; taken: number }> {
  const queueOn = await isQueueOn();
  const user = await db.user.findUnique({ where: { id: userId }, select: { queueAuto: true } });
  if (queueOn && !user?.queueAuto) return { finished: false, taken: 0 };
  const item = await db.queueItem.findFirst({ where: { userId, leadId, ...OPEN }, include: { lead: { select: { status: true } } } });
  if (!item || item.lead.status === "NEW") return { finished: false, taken: 0 };
  await db.queueItem.update({ where: { id: item.id }, data: { doneAt: new Date() } });
  await db.auditLog.create({
    data: { actorId: userId, action: "queue.done", entity: "Lead", entityId: leadId, meta: { status: item.lead.status, auto: true } },
  });
  if (!queueOn) {
    await shareWaiting(); // a place is free: hand out leads still waiting
    return { finished: true, taken: 0 };
  }
  return { finished: true, ...(await topUpQueue(userId)) };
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
