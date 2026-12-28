import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The queue is replaced with an in-memory list; tests process events directly.
const queued: string[] = [];
vi.mock("@/lib/queue", () => ({ enqueueWebhookEvent: async (id: string) => void queued.push(id) }));

import { GET, POST } from "@/app/api/webhooks/whatsapp/route";
import { db } from "@/lib/db";
import { processWebhookEvent } from "@/lib/events";
import { sendToLead, SendBlockedError } from "@/lib/leads/outbound";
import { signForTest } from "@/lib/meta/signature";
import { createTestBrand, resetDb } from "../helpers/db";
import { buttonReply, imageMessage, listReply, statusUpdate, textMessage } from "./fixtures";

const FROM = "923001112233";

function post(body: object, signature?: string) {
  const raw = JSON.stringify(body);
  return POST(
    new NextRequest("http://localhost/api/webhooks/whatsapp", {
      method: "POST",
      body: raw,
      headers: { "x-hub-signature-256": signature ?? signForTest(raw, process.env.META_APP_SECRET!) },
    }),
  );
}

/** Posts a webhook and processes the queued events, like the worker would. */
async function deliver(body: object) {
  const res = await post(body);
  expect(res.status).toBe(200);
  while (queued.length) await processWebhookEvent(queued.shift()!);
}

const lead = () => db.lead.findFirstOrThrow({ where: { waNumber: FROM } });
const outbound = async () =>
  db.message.findMany({ where: { direction: "OUTBOUND" }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  queued.length = 0;
  await resetDb();
  await createTestBrand();
});

describe("webhook verification", () => {
  it("answers Meta's challenge with the right verify token", async () => {
    const res = await GET(
      new NextRequest(
        "http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=12345",
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("12345");
  });

  it("rejects a wrong verify token", async () => {
    const res = await GET(
      new NextRequest("http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1"),
    );
    expect(res.status).toBe(403);
  });

  it("rejects a POST with a bad or missing signature and saves nothing", async () => {
    expect((await post(textMessage(FROM, "hi"), "sha256=deadbeef")).status).toBe(401);
    expect((await post(textMessage(FROM, "hi"), "")).status).toBe(401);
    expect(await db.webhookEvent.count()).toBe(0);
  });
});

describe("conversation through the webhook", () => {
  it("creates the lead, detects the ad source, greets and asks visa type", async () => {
    await deliver(textMessage(FROM, "Hi, I saw your student visa ad"));
    const l = await lead();
    expect(l).toMatchObject({ sourceChannel: "AD", sourceDetail: "student visa ad", botStep: "visa", profileName: "Test User" });
    expect(l.consentAt).not.toBeNull();
    const out = await outbound();
    expect(out[0].body).toContain("Test Brand Immigration");
    expect(out[0].body).toMatch(/not legal advice/);
    expect(out.every((m) => m.status === "SENT" && m.metaMessageId?.startsWith("dryrun."))).toBe(true);
    expect(l.firstResponseAt).not.toBeNull();
  });

  it("runs the full flow to a booked consultation", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(listReply(FROM, "visa:0", "Student visa"));
    await deliver(listReply(FROM, "timeline:0", "Within 3 months"));
    await deliver(textMessage(FROM, "ayesha malik"));
    await deliver(textMessage(FROM, "islamabad"));
    let l = await lead();
    expect(l).toMatchObject({ visaType: "STUDENT", timeline: "WITHIN_3_MONTHS", name: "Ayesha Malik", city: "Islamabad", status: "QUALIFIED" });
    expect((await outbound()).some((m) => m.type === "document")).toBe(true);

    await deliver(buttonReply(FROM, "book", "Book a call"));
    await deliver(buttonReply(FROM, "booking:slot:0", "Morning"));
    l = await lead();
    expect(l.status).toBe("CONSULTATION_BOOKED");
    const task = await db.task.findFirstOrThrow({ where: { leadId: l.id } });
    expect(task).toMatchObject({ type: "CONSULTATION_CALLBACK", preferredSlot: "Morning" });
    expect(await db.message.count({ where: { leadId: l.id, direction: "INBOUND" } })).toBe(7);
  });

  it("ignores Meta's duplicate delivery of the same message", async () => {
    const body = textMessage(FROM, "hello");
    await deliver(body);
    const before = await db.message.count();
    await deliver(body);
    expect(await db.message.count()).toBe(before);
    expect(await db.webhookEvent.count()).toBe(1);
  });

  it("'Talk to a person' pauses the bot and creates a handoff task", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(listReply(FROM, "human", "Talk to a person"));
    const l = await lead();
    expect(l.botPaused).toBe(true);
    expect(await db.task.count({ where: { leadId: l.id, type: "HUMAN_HANDOFF" } })).toBe(1);
    const n = (await outbound()).length;
    await deliver(textMessage(FROM, "are you there?"));
    expect((await outbound()).length).toBe(n); // bot stays silent
  });

  it("STOP opts out and nothing is sent afterwards", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(textMessage(FROM, "STOP"));
    const l = await lead();
    expect(l.optedOut).toBe(true);
    expect(l.optedOutAt).not.toBeNull();
    const n = (await outbound()).length;
    await deliver(textMessage(FROM, "hello again"));
    expect((await outbound()).length).toBe(n);
    await expect(sendToLead(l, await db.brand.findFirstOrThrow(), { type: "text", text: "hi" })).rejects.toBeInstanceOf(SendBlockedError);
  });

  it("handles images politely, even when the file can't be downloaded", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(imageMessage(FROM)); // no token in tests, so the download fails
    const out = await outbound();
    expect(out.at(-2)?.body).toMatch(/received it/);
    expect(out.at(-1)?.body).toMatch(/Which US visa/); // and asks the question again
    const img = await db.message.findFirstOrThrow({ where: { direction: "INBOUND", type: "image" } });
    expect(img).toMatchObject({ body: "📷 Photo", mediaId: null });
    expect(img.error).toMatch(/Couldn't download/);
  });

  it("updates delivery status from status webhooks, never backwards", async () => {
    await deliver(textMessage(FROM, "hello"));
    const m = (await outbound())[0];
    await deliver(statusUpdate(m.metaMessageId!, "read"));
    await deliver(statusUpdate(m.metaMessageId!, "delivered"));
    expect((await db.message.findUniqueOrThrow({ where: { id: m.id } })).status).toBe("READ");
  });

  it("skips messages to an unknown phone number id", async () => {
    await db.brand.deleteMany();
    await deliver(textMessage(FROM, "hello"));
    expect(await db.lead.count()).toBe(0);
    expect((await db.webhookEvent.findFirstOrThrow()).error).toMatch(/No active brand/);
  });
});

describe("office hours", () => {
  it("sends the away message once and still saves the lead", async () => {
    const brand = await db.brand.findFirstOrThrow();
    await db.brand.update({ where: { id: brand.id }, data: { officeHours: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } } });
    await deliver(textMessage(FROM, "hello"));
    await deliver(listReply(FROM, "visa:2", "Work visa"));
    const away = (await outbound()).filter((m) => /office is closed/.test(m.body));
    expect(away).toHaveLength(1);
    expect((await lead()).visaType).toBe("WORK");
  });
});

describe("24-hour window", () => {
  it("blocks free-form messages when the window is closed but allows templates", async () => {
    await deliver(textMessage(FROM, "hello"));
    const l = await db.lead.update({
      where: { id: (await lead()).id },
      data: { lastInboundAt: new Date(Date.now() - 25 * 3600 * 1000) },
    });
    const brand = await db.brand.findFirstOrThrow();
    await expect(sendToLead(l, brand, { type: "text", text: "hi" })).rejects.toThrow(/24-hour window/);
    await expect(sendToLead(l, brand, { type: "template", name: "lead_reconnect", language: "en", bodyParams: ["A", "B"] })).resolves.toBeTruthy();
  });
});

describe("brand bot settings", () => {
  it("uses the brand's saved script and stores every answer on the lead", async () => {
    const brand = await db.brand.findFirstOrThrow();
    await db.botStep.createMany({
      data: [
        { brandId: brand.id, key: "edu", position: 0, type: "QUESTION", label: "Education", question: "Your highest education?", answerType: "BUTTONS", options: ["Matric", "Bachelors", "Masters"], saveTo: "custom" },
        { brandId: brand.id, key: "nm", position: 1, type: "QUESTION", label: "Name", question: "Your name?", answerType: "FREE_TEXT", options: [], saveTo: "name" },
        { brandId: brand.id, key: "off", position: 2, type: "QUESTION", label: "Skipped", question: "Never asked", answerType: "FREE_TEXT", options: [], saveTo: "custom", enabled: false },
      ],
    });
    await deliver(textMessage(FROM, "hello"));
    expect((await outbound()).at(-1)?.body).toContain("Your highest education?");
    await deliver(buttonReply(FROM, "edu:2", "Masters"));
    await deliver(textMessage(FROM, "zainab butt"));
    const l = await lead();
    expect(l.answers).toEqual({ Education: "Masters", Name: "Zainab Butt" });
    expect(l).toMatchObject({ name: "Zainab Butt", status: "QUALIFIED", botStep: "HUMAN", botPaused: true });
    expect((await outbound()).some((m) => m.body.includes("Never asked"))).toBe(false);
  });

  it("when the bot is switched off, messages are saved but nothing is sent (STOP still works)", async () => {
    await db.brand.updateMany({ data: { botEnabled: false } });
    await deliver(textMessage(FROM, "hello"));
    expect(await db.message.count({ where: { direction: "INBOUND" } })).toBe(1);
    expect(await outbound()).toHaveLength(0);
    await deliver(textMessage(FROM, "STOP"));
    expect((await lead()).optedOut).toBe(true);
  });
});

describe("who gets a new lead", () => {
  async function onlineAgent() {
    const brand = await db.brand.findFirstOrThrow();
    return db.user.create({
      data: { name: "On", email: "on@test.local", passwordHash: "x", role: "AGENT", lastSeenAt: new Date(), brands: { create: { brandId: brand.id } } },
    });
  }

  it("queue on: waits in the pool", async () => {
    await onlineAgent();
    await deliver(textMessage(FROM, "Hi"));
    expect((await lead()).assignedAgentId).toBeNull();
  });

  it("queue off: goes to the online agent, and the bot still answers", async () => {
    await db.appSetting.create({ data: { key: "newLeadAssignment", value: "round_robin" } });
    const a = await onlineAgent();
    await deliver(textMessage(FROM, "Hi"));
    expect((await lead()).assignedAgentId).toBe(a.id);
    expect(await db.queueItem.count({ where: { userId: a.id } })).toBe(1);
    expect((await outbound()).length).toBeGreaterThan(0);
  });
});

it("no disclaimer and every step off: only the greeting and the handover message are sent", async () => {
  const brand = await db.brand.findFirstOrThrow();
  await db.botText.create({ data: { brandId: brand.id, locale: "en", key: "disclaimer", body: "" } });
  await db.botStep.create({
    data: { brandId: brand.id, key: "visa", position: 0, type: "QUESTION", label: "Visa", question: "Which visa?", answerType: "FREE_TEXT", options: [], saveTo: "custom", enabled: false },
  });
  await deliver(textMessage(FROM, "Hi"));
  const sent = await outbound();
  expect(sent).toHaveLength(2);
  expect(sent[0].body).not.toMatch(/legal advice/i);
  expect(sent[1].body).toContain("human agent");
  expect(await lead()).toMatchObject({ status: "NEW", botPaused: true });
});
