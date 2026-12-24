// Resets the TEST database, seeds it, and prepares two known leads for the tests.
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { config } from "dotenv";

export default async function globalSetup() {
  config({ quiet: true });
  const url = process.env.TEST_DATABASE_URL;
  if (!url?.includes("test")) throw new Error("TEST_DATABASE_URL must point at a test database");
  const env = { ...process.env, DATABASE_URL: url };
  execSync("npx prisma migrate deploy", { env, stdio: "ignore" });

  const db = new PrismaClient({ datasources: { db: { url } } });
  // Empty the test database's tables (never touches the real database: URL checked above)
  await db.$executeRawUnsafe(
    `TRUNCATE "Message","Note","Task","FollowUp","Touchpoint","Lead","UserBrand","User","BotText","MessageTemplate","Brand","AuditLog","WebhookEvent","QueueItem","AppSetting","TransferNumber" CASCADE`,
  );
  execSync("npx tsx prisma/seed.ts", { env, stdio: "ignore" });

  const velvet = await db.brand.findUniqueOrThrow({ where: { slug: "velvetsky" } });
  // Lead inside the 24h window (free-form reply allowed)
  const openLead = await db.lead.update({
    where: { brandId_waNumber: { brandId: velvet.id, waNumber: "923000010001" } },
    data: { name: "E2E Open Window", status: "NEW", optedOut: false, botPaused: false, lastInboundAt: new Date(), lastMessageAt: new Date() },
  });
  // A call-back task, so the Tasks page has a row
  await db.task.create({ data: { leadId: openLead.id, type: "CONSULTATION_CALLBACK", preferredSlot: "Evening", dueAt: new Date() } });
  // Lead outside the 24h window (templates only)
  const old = new Date(Date.now() - 3 * 86_400_000);
  await db.lead.update({
    where: { brandId_waNumber: { brandId: velvet.id, waNumber: "923000010002" } },
    data: { name: "E2E Closed Window", optedOut: false, lastInboundAt: old, lastMessageAt: old },
  });
  // Lead that sent a photo and a document (media bubbles, file access)
  const mediaLead = await db.lead.update({
    where: { brandId_waNumber: { brandId: velvet.id, waNumber: "923000010003" } },
    data: { name: "E2E Media", optedOut: false, botPaused: true, lastInboundAt: new Date(), lastMessageAt: new Date() },
  });
  // A real 64x48 green PNG so the browser can draw it
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAYklEQVR4nO3PQQkAMAzAwIqfl9msiD2OQSACLjP3/J0XNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa8NYCMJ8E0yrZ7HoAAAAASUVORK5CYII=",
    "base64",
  );
  for (const [kind, mimeType, fileName, data, body] of [
    ["image", "image/png", null, png, "Photo from the client"],
    ["document", "application/pdf", "Brochure.pdf", Buffer.from("%PDF-1.4 e2e"), "📄 Document"],
  ] as const) {
    const file = await db.mediaFile.create({
      data: { leadId: mediaLead.id, kind, mimeType, fileName, size: data.length, data: new Uint8Array(data) },
    });
    await db.message.create({
      data: { leadId: mediaLead.id, direction: "INBOUND", type: kind, body, status: "RECEIVED", mediaId: file.id },
    });
  }
  // Lead whose 24-hour window closes in about 90 minutes, handled by Agent One
  const agent1 = await db.user.findUniqueOrThrow({ where: { email: "agent1@example.com" } });
  const t = new Date(Date.now() - 22.5 * 3_600_000);
  await db.lead.update({
    where: { brandId_waNumber: { brandId: velvet.id, waNumber: "923000010004" } },
    data: { name: "E2E Closing Soon", status: "CONTACTED", optedOut: false, assignedAgentId: agent1.id, lastInboundAt: t, lastMessageAt: t },
  });
  await db.$disconnect();
}
