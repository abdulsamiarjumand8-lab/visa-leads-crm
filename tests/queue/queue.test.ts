import { beforeEach, describe, expect, it } from "vitest";
import type { LeadStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { autoAdvance, getMyQueue, markDone, pullNextBatch, QueueError, releaseUnfinished, setQueueAuto, shareNewLead, shareWaiting, topUpQueue } from "@/lib/leads/queue";
import { setSetting } from "@/lib/settings";
import { createTestBrand, resetDb } from "../helpers/db";

let brandId: string;
let otherBrandId: string;
let n = 0;

async function agent(name: string, brands: string[]) {
  return db.user.create({
    data: {
      name,
      email: `${name.toLowerCase().replace(/\s/g, "")}@test.local`,
      passwordHash: "x",
      role: "AGENT",
      brands: { create: brands.map((b) => ({ brandId: b })) },
    },
  });
}

async function lead(over: Partial<{ brandId: string; status: LeadStatus; botPaused: boolean; optedOut: boolean; assignedAgentId: string; createdAt: Date; name: string }> = {}) {
  n++;
  return db.lead.create({
    data: {
      brandId: over.brandId ?? brandId,
      waNumber: `92300${String(n).padStart(7, "0")}`,
      name: over.name ?? `Lead ${n}`,
      status: over.status ?? "NEW",
      botPaused: over.botPaused ?? false,
      optedOut: over.optedOut ?? false,
      assignedAgentId: over.assignedAgentId,
      createdAt: over.createdAt ?? new Date(Date.now() - (1000 - n) * 60_000),
    },
  });
}

beforeEach(async () => {
  await resetDb();
  brandId = (await createTestBrand()).id;
  otherBrandId = (await db.brand.create({ data: { slug: "other", name: "Other Brand", officeHours: {} } })).id;
  await setSetting("queueBatchSize", 3);
});

describe("get next leads", () => {
  it("gives the batch size, people-who-asked-for-a-person first, then booked calls, then oldest", async () => {
    const a = await agent("Agent A", [brandId]);
    const oldest = await lead({ createdAt: new Date("2026-01-01") });
    await lead({ createdAt: new Date("2026-02-01") });
    const booked = await lead({ status: "CONSULTATION_BOOKED", createdAt: new Date("2026-03-01") });
    const wantsPerson = await lead({ botPaused: true, createdAt: new Date("2026-04-01") });

    expect(await pullNextBatch(a.id)).toEqual({ taken: 3 });
    const q = await getMyQueue(a.id);
    expect(q.map((i) => i.leadId)).toEqual(expect.arrayContaining([wantsPerson.id, booked.id, oldest.id]));
    expect(q).toHaveLength(3);
    // taken leads are now assigned to the agent
    expect((await db.lead.findUniqueOrThrow({ where: { id: oldest.id } })).assignedAgentId).toBe(a.id);
  });

  it("only takes waiting leads from the agent's own brands", async () => {
    const a = await agent("Agent A", [brandId]);
    const other = await agent("Agent B", [brandId]);
    await lead({ brandId: otherBrandId });
    await lead({ optedOut: true });
    await lead({ status: "CLIENT" });
    await lead({ status: "NOT_INTERESTED" });
    await lead({ assignedAgentId: other.id });
    const good = await lead();
    expect(await pullNextBatch(a.id)).toEqual({ taken: 1 });
    expect((await getMyQueue(a.id))[0].leadId).toBe(good.id);
  });

  it("gives another batch on every click, keeping the unfinished leads", async () => {
    await setSetting("queueBatchSize", 2);
    const a = await agent("Agent A", [brandId]);
    const all = [await lead(), await lead(), await lead(), await lead(), await lead()];
    expect(await pullNextBatch(a.id)).toEqual({ taken: 2 });
    expect(await pullNextBatch(a.id)).toEqual({ taken: 2 });
    expect(await pullNextBatch(a.id)).toEqual({ taken: 1 });
    expect(await pullNextBatch(a.id)).toEqual({ taken: 0 });
    const items = await getMyQueue(a.id);
    expect(items.map((i) => i.leadId).sort()).toEqual(all.map((l) => l.id).sort());
    expect(new Set(items.map((i) => i.batch))).toEqual(new Set([1, 2, 3]));
  });

  it("returns 0 when nothing is waiting", async () => {
    const a = await agent("Agent A", [brandId]);
    expect(await pullNextBatch(a.id)).toEqual({ taken: 0 });
  });

  it("an agent with no brands gets a clear message", async () => {
    const a = await agent("Agent A", []);
    await expect(pullNextBatch(a.id)).rejects.toBeInstanceOf(QueueError);
  });

  it("two agents clicking at the same moment never get the same lead", async () => {
    await setSetting("queueBatchSize", 5);
    const a = await agent("Agent A", [brandId]);
    const b = await agent("Agent B", [brandId]);
    for (let i = 0; i < 6; i++) await lead();
    const [ra, rb] = await Promise.all([pullNextBatch(a.id), pullNextBatch(b.id)]);
    expect(ra.taken + rb.taken).toBe(6);
    const ids = [...(await getMyQueue(a.id)), ...(await getMyQueue(b.id))].map((i) => i.leadId);
    expect(new Set(ids).size).toBe(6);
  });
});

describe("done", () => {
  it("requires the status to be changed from New", async () => {
    const a = await agent("Agent A", [brandId]);
    const l = await lead();
    await pullNextBatch(a.id);
    await expect(markDone(a.id, l.id)).rejects.toThrow(/Change the lead's status first/);
    await db.lead.update({ where: { id: l.id }, data: { status: "CONTACTED" } });
    await markDone(a.id, l.id);
    expect(await getMyQueue(a.id)).toHaveLength(0);
  });

  it("can't mark someone else's queue lead", async () => {
    const a = await agent("Agent A", [brandId]);
    const b = await agent("Agent B", [brandId]);
    const l = await lead({ status: "CONTACTED" });
    await pullNextBatch(a.id);
    await expect(markDone(b.id, l.id)).rejects.toThrow(/isn't in your queue/);
  });

  it("finished leads leave the queue and don't come back in the next batch", async () => {
    const a = await agent("Agent A", [brandId]);
    const first = [await lead(), await lead(), await lead()];
    await lead();
    await pullNextBatch(a.id);
    for (const l of first) {
      await db.lead.update({ where: { id: l.id }, data: { status: "QUALIFIED" } });
      await markDone(a.id, l.id);
    }
    expect(await pullNextBatch(a.id)).toEqual({ taken: 1 });
    expect((await getMyQueue(a.id))[0].batch).toBe(2);
  });
});

describe("midnight release", () => {
  it("puts unfinished leads back; untouched ones become unassigned, worked ones stay with the agent", async () => {
    const a = await agent("Agent A", [brandId]);
    const untouched = await lead({ createdAt: new Date("2026-01-01") });
    const worked = await lead({ createdAt: new Date("2026-01-02") });
    await pullNextBatch(a.id);
    await db.lead.update({ where: { id: worked.id }, data: { status: "CONTACTED" } });

    expect(await releaseUnfinished()).toEqual({ released: 2 });
    expect(await getMyQueue(a.id)).toHaveLength(0);
    expect((await db.lead.findUniqueOrThrow({ where: { id: untouched.id } })).assignedAgentId).toBeNull();
    expect((await db.lead.findUniqueOrThrow({ where: { id: worked.id } })).assignedAgentId).toBe(a.id);

    // the untouched lead is back in the pool for anyone
    const b = await agent("Agent B", [brandId]);
    expect(await pullNextBatch(b.id)).toEqual({ taken: 1 });
  });

  it("can release just one agent (admin Release button)", async () => {
    await setSetting("queueBatchSize", 1);
    const a = await agent("Agent A", [brandId]);
    const b = await agent("Agent B", [brandId]);
    await lead();
    await lead();
    await pullNextBatch(a.id);
    await pullNextBatch(b.id);
    expect(await releaseUnfinished(new Date(), a.id)).toEqual({ released: 1 });
    expect(await getMyQueue(a.id)).toHaveLength(0);
    expect(await getMyQueue(b.id)).toHaveLength(1);
  });
});

describe("Auto mode", () => {
  it("turning Auto on fills the queue to the batch size", async () => {
    const a = await agent("Agent A", [brandId]);
    for (let i = 0; i < 5; i++) await lead();
    expect(await setQueueAuto(a.id, true)).toEqual({ taken: 3 });
    expect(await getMyQueue(a.id)).toHaveLength(3);
  });

  it("setting a status finishes the lead and brings exactly one new lead in", async () => {
    const a = await agent("Agent A", [brandId]);
    for (let i = 0; i < 5; i++) await lead();
    await setQueueAuto(a.id, true);
    const [first] = await getMyQueue(a.id);
    await db.lead.update({ where: { id: first.leadId }, data: { status: "NOT_INTERESTED" } });

    expect(await autoAdvance(a.id, first.leadId)).toEqual({ finished: true, taken: 1 });
    const q = await getMyQueue(a.id);
    expect(q).toHaveLength(3);
    expect(q.map((i) => i.leadId)).not.toContain(first.leadId);
    expect(await db.queueItem.count({ where: { userId: a.id, doneAt: { not: null } } })).toBe(1);
  });

  it("a lead still on New stays in the queue", async () => {
    const a = await agent("Agent A", [brandId]);
    await lead();
    await setQueueAuto(a.id, true);
    const [first] = await getMyQueue(a.id);
    expect(await autoAdvance(a.id, first.leadId)).toEqual({ finished: false, taken: 0 });
    expect(await getMyQueue(a.id)).toHaveLength(1);
  });

  it("does nothing in Manual mode", async () => {
    const a = await agent("Agent A", [brandId]);
    for (let i = 0; i < 4; i++) await lead();
    await pullNextBatch(a.id);
    const [first] = await getMyQueue(a.id);
    await db.lead.update({ where: { id: first.leadId }, data: { status: "CLIENT" } });
    expect(await autoAdvance(a.id, first.leadId)).toEqual({ finished: false, taken: 0 });
    expect(await topUpQueue(a.id)).toEqual({ taken: 0 });
    expect(await getMyQueue(a.id)).toHaveLength(3);
  });

  it("new leads arriving later fill free places", async () => {
    const a = await agent("Agent A", [brandId]);
    await lead();
    await setQueueAuto(a.id, true);
    expect(await getMyQueue(a.id)).toHaveLength(1);
    await lead();
    await lead();
    await lead();
    expect(await topUpQueue(a.id)).toEqual({ taken: 2 });
    expect(await getMyQueue(a.id)).toHaveLength(3);
  });
});

describe("queue switched off: leads are shared among online agents", () => {
  const seen = (id: string, msAgo: number | null) =>
    db.user.update({ where: { id }, data: { lastSeenAt: msAgo === null ? null : new Date(Date.now() - msAgo) } });
  const owner = async (id: string) => (await db.lead.findUniqueOrThrow({ where: { id } })).assignedAgentId;
  async function online(name: string, brands = [brandId]) {
    const a = await agent(name, brands);
    await seen(a.id, 0);
    return a;
  }
  beforeEach(() => setSetting("newLeadAssignment", "round_robin"));

  it("gives new leads one by one, in turn, with no limit", async () => {
    await setSetting("queueBatchSize", 1);
    const [a, b, c] = [await online("A"), await online("B"), await online("C")];
    const got: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      const l = await lead();
      expect(await shareNewLead(l.id)).toEqual({ shared: 1 });
      got.push(await owner(l.id));
    }
    expect(got).toEqual([a.id, b.id, c.id, a.id, b.id, c.id]);
    expect(await getMyQueue(a.id)).toHaveLength(2);
  });

  it("skips agents who are offline, signed out, inactive or on another brand, and admins", async () => {
    const away = await online("Away");
    await seen(away.id, 4 * 60_000);
    await seen((await online("Out")).id, null);
    await db.user.update({ where: { id: (await online("Inactive")).id }, data: { active: false } });
    await db.user.update({ where: { id: (await online("Boss")).id }, data: { role: "ADMIN" } });
    await online("Other brand", [otherBrandId]);
    const l = await lead();
    expect(await shareNewLead(l.id)).toEqual({ shared: 0 });
    expect(await owner(l.id)).toBeNull();

    const here = await online("Here");
    await shareNewLead(l.id);
    expect(await owner(l.id)).toBe(here.id);
  });

  it("shares leads that waited evenly, up to the batch size each, and more as leads are finished", async () => {
    const [a, b] = [await online("A"), await online("B")]; // batch size is 3
    for (let i = 0; i < 8; i++) await lead();
    expect(await shareWaiting()).toEqual({ shared: 6 });
    expect(await shareWaiting()).toEqual({ shared: 0 });
    const mine = await getMyQueue(a.id);
    expect(mine).toHaveLength(3);
    expect(await getMyQueue(b.id)).toHaveLength(3);

    // Finishing one (no Auto mode needed) brings in the next
    await db.lead.update({ where: { id: mine[0].leadId }, data: { status: "CONTACTED" } });
    expect(await autoAdvance(a.id, mine[0].leadId)).toMatchObject({ finished: true });
    expect(await getMyQueue(a.id)).toHaveLength(3);
    expect(await db.lead.count({ where: { assignedAgentId: null } })).toBe(1);
  });

  it("a chat the bot closed doesn't use up a place", async () => {
    await setSetting("queueBatchSize", 1);
    const a = await online("A");
    const first = await lead();
    await shareNewLead(first.id);
    const next = await lead();
    expect(await shareWaiting()).toEqual({ shared: 0 });
    await db.lead.update({ where: { id: first.id }, data: { status: "TRANSFERRED" } });
    expect(await shareWaiting()).toEqual({ shared: 1 });
    expect(await owner(next.id)).toBe(a.id);
  });

  it("many leads at the same moment are shared fairly, each to one agent", async () => {
    const [a, b] = [await online("A"), await online("B")];
    const leads = [];
    for (let i = 0; i < 8; i++) leads.push(await lead());
    await Promise.all([...leads.map((l) => shareNewLead(l.id)), shareWaiting()]);
    expect(await getMyQueue(a.id)).toHaveLength(4);
    expect(await getMyQueue(b.id)).toHaveLength(4);
    expect(await db.queueItem.count()).toBe(8);
  });

  it("agents can't take leads by hand; with the queue on nothing is shared", async () => {
    const a = await online("A");
    const l = await lead();
    await expect(pullNextBatch(a.id)).rejects.toBeInstanceOf(QueueError);
    await setSetting("newLeadAssignment", "queue");
    expect(await shareNewLead(l.id)).toEqual({ shared: 0 });
    expect(await shareWaiting()).toEqual({ shared: 0 });
    expect(await owner(l.id)).toBeNull();
    expect(await pullNextBatch(a.id)).toEqual({ taken: 1 });
  });
});
