import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const queued: string[] = [];
vi.mock("@/lib/queue", () => ({ enqueueWebhookEvent: async (id: string) => void queued.push(id) }));
const emails: { to: string[]; subject: string; text: string }[] = [];
vi.mock("@/lib/notify", () => ({ sendEmail: async (to: string[], subject: string, text: string) => void emails.push({ to, subject, text }) }));

import { POST } from "@/app/api/webhooks/whatsapp/route";
import { db } from "@/lib/db";
import { processWebhookEvent } from "@/lib/events";
import { signForTest } from "@/lib/meta/signature";
import { transferLead } from "@/lib/leads/transfer";
import { sendWindowWarnings } from "@/lib/leads/window-warnings";
import { setSetting } from "@/lib/settings";
import { createTestBrand, resetDb } from "../helpers/db";
import { mediaMessage, textMessage } from "./fixtures";

const FROM = "923007778899";
const H = 3_600_000;

async function deliver(body: object) {
  const raw = JSON.stringify(body);
  const res = await POST(
    new NextRequest("http://localhost/api/webhooks/whatsapp", {
      method: "POST", body: raw, headers: { "x-hub-signature-256": signForTest(raw, process.env.META_APP_SECRET!) },
    }),
  );
  expect(res.status).toBe(200);
  while (queued.length) await processWebhookEvent(queued.shift()!);
}
const lead = () => db.lead.findFirstOrThrow({ where: { waNumber: FROM } });
const outbound = () => db.message.findMany({ where: { direction: "OUTBOUND" }, orderBy: { createdAt: "asc" } });
const agent = () =>
  db.user.create({ data: { name: "Usama", email: "usama@example.com", passwordHash: "x", alertEmail: "usama.alerts@example.com" } });

beforeEach(async () => {
  queued.length = 0;
  emails.length = 0;
  await resetDb();
  const brand = await createTestBrand();
  // Ask the name, then 2 documents, then (auto) transfer
  await db.botStep.createMany({
    data: [
      { brandId: brand.id, key: "nm", position: 0, type: "QUESTION", label: "Name", question: "Your name?", answerType: "FREE_TEXT", options: [], saveTo: "name" },
      { brandId: brand.id, key: "docs", position: 1, type: "DOCUMENTS", label: "Documents", question: "Please send your passport and bank statement.", options: ["photos", "files"], minFiles: 2, autoTransfer: true },
    ],
  });
});

describe("automatic transfer after the Documents step", () => {
  it("collects the files, qualifies, moves the chat to the auto number and tells the client", async () => {
    await setSetting("autoTransferNumber", "923211234567");
    await deliver(textMessage(FROM, "hello"));
    await deliver(textMessage(FROM, "Ali Raza"));
    expect((await outbound()).at(-1)?.body).toContain("passport and bank statement");

    await deliver(mediaMessage(FROM, "image", { id: "MEDIA_1", mime_type: "image/jpeg" }));
    expect((await outbound()).at(-1)?.body).toContain("1 of 2");
    expect((await lead()).status).not.toBe("TRANSFERRED");

    await deliver(mediaMessage(FROM, "document", { id: "MEDIA_2", mime_type: "application/pdf", filename: "bank.pdf" }));
    const l = await lead();
    expect(l).toMatchObject({ status: "TRANSFERRED", transferNumber: "923211234567", botPaused: true, assignedAgentId: null });
    expect(l.answers).toMatchObject({ Documents: "2 files received" });
    const out = await outbound();
    expect(out.at(-2)?.body).toContain("received your documents");
    expect(out.at(-1)?.body).toContain("+92 321 1234567");
    expect(out.at(-1)?.body).toContain("https://wa.me/923211234567");

    const t = await db.chatTransfer.findFirstOrThrow();
    expect(t).toMatchObject({ auto: true, byUserId: null, ownerId: null, toNumber: "923211234567", clientTold: true });
    expect(t.reason).toContain("Documents");

    // The bot stays quiet afterwards
    const n = (await outbound()).length;
    await deliver(textMessage(FROM, "thanks"));
    expect((await outbound()).length).toBe(n);
  });

  it("without an auto-transfer number the chat stays and a person is asked to take it", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(textMessage(FROM, "Ali Raza"));
    await deliver(mediaMessage(FROM, "image", { id: "M1", mime_type: "image/jpeg" }));
    await deliver(mediaMessage(FROM, "image", { id: "M2", mime_type: "image/jpeg" }));
    expect((await lead()).status).toBe("QUALIFIED");
    expect(await db.chatTransfer.count()).toBe(0);
    expect(await db.task.count({ where: { type: "HUMAN_HANDOFF" } })).toBe(1);
  });
});

describe("manual transfer", () => {
  it("moves the chat to the member's number and makes it their lead", async () => {
    const u = await agent();
    await deliver(textMessage(FROM, "hello"));
    const r = await transferLead((await lead()).id, { toNumber: "923331112222", byUserId: u.id, ownerId: u.id, auto: false, reason: "Transferred by Usama" });
    expect(r).toMatchObject({ ok: true, clientTold: true });
    expect(await lead()).toMatchObject({ status: "TRANSFERRED", transferNumber: "923331112222", assignedAgentId: u.id });
    expect((await outbound()).at(-1)?.sentByUserId).toBe(u.id);
    const again = await transferLead((await lead()).id, { toNumber: "923331112222", byUserId: u.id, ownerId: u.id, auto: false, reason: "x" });
    expect(again.ok).toBe(false); // already there
  });

  it("outside the 24-hour window uses the chosen template, or reports that the client wasn't told", async () => {
    await deliver(textMessage(FROM, "hello"));
    const l = await lead();
    await db.lead.update({ where: { id: l.id }, data: { lastInboundAt: new Date(Date.now() - 30 * H) } });

    const noTpl = await transferLead(l.id, { toNumber: "923331112222", byUserId: null, ownerId: null, auto: true, reason: "test" });
    expect(noTpl).toMatchObject({ ok: true, clientTold: false });
    expect(noTpl.ok && noTpl.note).toMatch(/no transfer template/);

    const tpl = await db.messageTemplate.create({
      data: { name: "chat_transfer", language: "en", category: "UTILITY", preview: "Hi {{1}}, {{2}} will continue on {{3}}", paramCount: 3 },
    });
    await setSetting("transferTemplateId", tpl.id);
    const withTpl = await transferLead(l.id, { toNumber: "923004445555", byUserId: null, ownerId: null, auto: true, reason: "test" });
    expect(withTpl).toMatchObject({ ok: true, clientTold: true });
    expect((await outbound()).at(-1)?.body).toContain("[Template: chat_transfer] Hi");
    expect((await outbound()).at(-1)?.body).toContain("wa.me/923004445555");
  });
});

describe("24-hour window warnings", () => {
  it("warns the handler at 22h and 23h, once each, and starts over when the client writes", async () => {
    const u = await agent();
    await deliver(textMessage(FROM, "hello"));
    const l = await lead();
    await db.lead.update({ where: { id: l.id }, data: { assignedAgentId: u.id, name: "Ali Raza" } });
    const t0 = l.lastInboundAt!.getTime();

    expect((await sendWindowWarnings(new Date(t0 + 21 * H))).warned).toBe(0);
    expect((await sendWindowWarnings(new Date(t0 + 22.2 * H))).warned).toBe(1);
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toEqual(["usama.alerts@example.com"]);
    expect(emails[0].text).toContain("Ali Raza");
    expect(emails[0].text).toMatch(/1h 4\dm left/);
    expect((await sendWindowWarnings(new Date(t0 + 22.5 * H))).warned).toBe(0); // not twice
    expect((await sendWindowWarnings(new Date(t0 + 23.1 * H))).warned).toBe(1);
    expect(emails).toHaveLength(2);
    expect((await sendWindowWarnings(new Date(t0 + 25 * H))).warned).toBe(0); // window closed

    await deliver(textMessage(FROM, "still there?"));
    expect((await lead()).windowWarnLevel).toBe(0);
  });

  it("goes to the admins when nobody has the lead, and skips transferred chats", async () => {
    await db.user.create({ data: { name: "Boss", email: "boss@example.com", passwordHash: "x", role: "ADMIN" } });
    await deliver(textMessage(FROM, "hello"));
    const t0 = (await lead()).lastInboundAt!.getTime();
    await sendWindowWarnings(new Date(t0 + 22.1 * H));
    expect(emails[0].to).toEqual(["boss@example.com"]);

    await db.lead.updateMany({ data: { status: "TRANSFERRED" } });
    expect((await sendWindowWarnings(new Date(t0 + 23.1 * H))).warned).toBe(0);
  });
});
