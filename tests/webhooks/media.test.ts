import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const queued: string[] = [];
vi.mock("@/lib/queue", () => ({ enqueueWebhookEvent: async (id: string) => void queued.push(id) }));

import { POST } from "@/app/api/webhooks/whatsapp/route";
import { db } from "@/lib/db";
import { processWebhookEvent } from "@/lib/events";
import { sendKindFor } from "@/lib/media/types";
import { toVoiceNote } from "@/lib/media/voice";
import { buildPayload } from "@/lib/meta/whatsapp-client";
import { SIM_MEDIA_DIR } from "@/lib/meta/whatsapp-media";
import { signForTest } from "@/lib/meta/signature";
import { sendToLead, SendBlockedError } from "@/lib/leads/outbound";
import { createTestBrand, resetDb } from "../helpers/db";
import { mediaMessage, textMessage } from "./fixtures";

const FROM = "923004445566";
const written: string[] = [];

async function deliver(body: object) {
  const raw = JSON.stringify(body);
  const res = await POST(
    new NextRequest("http://localhost/api/webhooks/whatsapp", {
      method: "POST",
      body: raw,
      headers: { "x-hub-signature-256": signForTest(raw, process.env.META_APP_SECRET!) },
    }),
  );
  expect(res.status).toBe(200);
  while (queued.length) await processWebhookEvent(queued.shift()!);
}

/** Puts a file where the dry-run downloader finds it, like scripts/simulate-whatsapp.mjs does. */
async function simFile(name: string, data: Buffer) {
  await fs.mkdir(SIM_MEDIA_DIR, { recursive: true });
  const file = `test-${Date.now()}-${name}`;
  await fs.writeFile(path.join(SIM_MEDIA_DIR, file), data);
  written.push(file);
  return `sim-${file}`;
}

/** One second of silence as a WAV file (what a browser recording turns into after decoding). */
function wav(seconds = 1, rate = 8000) {
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

const outbound = () => db.message.findMany({ where: { direction: "OUTBOUND" }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  queued.length = 0;
  await resetDb();
  await createTestBrand();
});
afterAll(async () => {
  await Promise.all(written.map((f) => fs.rm(path.join(SIM_MEDIA_DIR, f), { force: true })));
});

describe("receiving media", () => {
  it("stores a photo with its caption and the bot acknowledges it", async () => {
    await deliver(textMessage(FROM, "hello"));
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    await deliver(mediaMessage(FROM, "image", { id: await simFile("a.jpg", jpg), mime_type: "image/jpeg", caption: "My old visa" }));

    const msg = await db.message.findFirstOrThrow({ where: { type: "image" }, include: { media: true } });
    expect(msg.body).toBe("My old visa");
    expect(msg.media).toMatchObject({ kind: "image", mimeType: "image/jpeg", size: jpg.length, voice: false });
    expect(Buffer.from(msg.media!.data).equals(jpg)).toBe(true);
    const out = await outbound();
    expect(out.at(-2)?.body).toMatch(/received it/);
  });

  it("stores a document with its file name", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(mediaMessage(FROM, "document", { id: await simFile("cv.pdf", Buffer.from("%PDF-1.4 cv")), mime_type: "application/pdf", filename: "My CV.pdf" }));
    const msg = await db.message.findFirstOrThrow({ where: { type: "document" }, include: { media: true } });
    expect(msg.body).toBe("📄 Document");
    expect(msg.media).toMatchObject({ fileName: "My CV.pdf", mimeType: "application/pdf" });
  });

  it("a voice note asks the team to listen: task + message, and the bot carries on", async () => {
    await deliver(textMessage(FROM, "hello"));
    await deliver(mediaMessage(FROM, "audio", { id: await simFile("v.ogg", Buffer.from("OggS fake")), mime_type: "audio/ogg; codecs=opus", voice: true }));
    const msg = await db.message.findFirstOrThrow({ where: { type: "audio" }, include: { media: true } });
    expect(msg.body).toBe("🎤 Voice message");
    expect(msg.media).toMatchObject({ voice: true, mimeType: "audio/ogg" });
    expect(await db.task.count({ where: { type: "HUMAN_HANDOFF" } })).toBe(1);
    const out = await outbound();
    expect(out.at(-2)?.body).toMatch(/voice message/);
    expect(out.at(-1)?.body).toMatch(/Which US visa/);
    expect((await db.lead.findFirstOrThrow()).botPaused).toBe(false);
  });

  it("shows locations as text with a map link", async () => {
    await deliver(mediaMessage(FROM, "location", { latitude: 31.5, longitude: 74.3, name: "Office" }));
    const msg = await db.message.findFirstOrThrow({ where: { type: "location" } });
    expect(msg.body).toContain("📍 Location: Office");
    expect(msg.body).toContain("maps.google.com/?q=31.5,74.3");
  });

  it("deleting the lead deletes its files", async () => {
    await deliver(mediaMessage(FROM, "image", { id: await simFile("b.png", Buffer.from("png")), mime_type: "image/png" }));
    expect(await db.mediaFile.count()).toBe(1);
    await db.lead.deleteMany();
    expect(await db.mediaFile.count()).toBe(0);
  });
});

describe("sending media", () => {
  it("builds WhatsApp's payload for each kind (no caption on audio)", () => {
    expect(buildPayload("92300", { type: "media", kind: "image", mediaId: "M1", caption: "Fees" })).toMatchObject({
      type: "image", image: { id: "M1", caption: "Fees" },
    });
    expect(buildPayload("92300", { type: "media", kind: "document", mediaId: "M2", filename: "a.pdf" })).toMatchObject({
      type: "document", document: { id: "M2", filename: "a.pdf" },
    });
    const audio = buildPayload("92300", { type: "media", kind: "audio", mediaId: "M3", caption: "x" });
    expect(audio).toMatchObject({ type: "audio", audio: { id: "M3" } });
    expect((audio.audio as object)).not.toHaveProperty("caption");
  });

  it("knows what WhatsApp accepts", () => {
    expect(sendKindFor("image/jpeg")).toBe("image");
    expect(sendKindFor("video/mp4")).toBe("video");
    expect(sendKindFor("audio/ogg; codecs=opus")).toBe("audio");
    expect(sendKindFor("application/pdf")).toBe("document");
    expect(sendKindFor("image/heic")).toBeNull();
    expect(sendKindFor("text/html")).toBeNull();
  });

  it("records the file on the message, and respects the 24-hour window", async () => {
    await deliver(textMessage(FROM, "hello"));
    const lead = await db.lead.findFirstOrThrow();
    const brand = await db.brand.findFirstOrThrow();
    const file = await db.mediaFile.create({
      data: { leadId: lead.id, kind: "document", mimeType: "application/pdf", fileName: "Fees.pdf", size: 3, data: new Uint8Array([1, 2, 3]) },
    });
    const sent = await sendToLead(lead, brand, { type: "media", kind: "document", mediaId: "M", filename: "Fees.pdf" }, { mediaFileId: file.id });
    expect(sent).toMatchObject({ type: "document", body: "📄 Fees.pdf", mediaId: file.id, status: "SENT" });

    const old = { ...lead, lastInboundAt: new Date(Date.now() - 25 * 3600 * 1000) };
    await expect(sendToLead(old, brand, { type: "media", kind: "image", mediaId: "M" })).rejects.toBeInstanceOf(SendBlockedError);
  });

  it("converts a recording into a WhatsApp voice note (OGG/Opus)", async () => {
    const ogg = await toVoiceNote(wav());
    expect(ogg.subarray(0, 4).toString()).toBe("OggS");
    expect(ogg.includes(Buffer.from("OpusHead"))).toBe(true);
  }, 30_000);

  it("refuses something that isn't audio", async () => {
    await expect(toVoiceNote(Buffer.from("not audio at all"))).rejects.toThrow(/convert/);
  }, 30_000);
});
