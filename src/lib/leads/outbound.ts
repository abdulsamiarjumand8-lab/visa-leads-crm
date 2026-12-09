import type { Brand, Lead } from "@prisma/client";
import { db } from "@/lib/db";
import { mediaLabel } from "@/lib/media/types";
import { sendWhatsApp, type OutgoingMessage } from "@/lib/meta/whatsapp-client";
import { isWindowOpen } from "./window";

export class SendBlockedError extends Error {}

function describe(msg: OutgoingMessage): { type: string; body: string } {
  switch (msg.type) {
    case "text":
      return { type: "text", body: msg.text };
    case "buttons":
      return { type: "interactive", body: `${msg.text}\n[${msg.buttons.map((b) => b.title).join("] [")}]` };
    case "list":
      return { type: "interactive", body: `${msg.text}\n[${msg.rows.map((r) => r.title).join("] [")}]` };
    case "document":
      return { type: "document", body: `📄 ${msg.filename}${msg.caption ? `\n${msg.caption}` : ""}` };
    case "media":
      return { type: msg.kind, body: msg.caption || (msg.kind === "document" && msg.filename ? `📄 ${msg.filename}` : mediaLabel(msg.kind)) };
    case "template":
      return { type: "template", body: `Template: ${msg.name}${msg.bodyParams?.length ? ` (${msg.bodyParams.join(", ")})` : ""}` };
  }
}

/**
 * The ONLY way the app sends a WhatsApp message to a lead. Enforces:
 *  - never message opted-out leads
 *  - free-form messages only inside the 24-hour window (templates allowed outside)
 * Every attempt is saved in the lead's message history (failed ones too).
 */
export async function sendToLead(
  lead: Lead,
  brand: Brand,
  msg: OutgoingMessage,
  opts: { sentByUserId?: string; previewBody?: string; allowOptedOut?: boolean; mediaFileId?: string } = {},
) {
  if (lead.optedOut && !opts.allowOptedOut) throw new SendBlockedError("This lead has opted out.");
  if (msg.type !== "template" && !isWindowOpen(lead.lastInboundAt)) {
    throw new SendBlockedError("The 24-hour window is closed. Only approved templates can be sent.");
  }
  if (!brand.waPhoneNumberId) throw new SendBlockedError(`Brand ${brand.name} has no WhatsApp phone number ID.`);

  const { type, body } = describe(msg);
  const record = await db.message.create({
    data: {
      leadId: lead.id,
      direction: "OUTBOUND",
      type,
      body: opts.previewBody ?? body,
      status: "QUEUED",
      templateName: msg.type === "template" ? msg.name : null,
      sentByUserId: opts.sentByUserId ?? null,
      mediaId: opts.mediaFileId ?? null,
    },
  });

  try {
    const metaId = await sendWhatsApp(brand.waPhoneNumberId, lead.waNumber, msg);
    const now = new Date();
    await db.$transaction([
      db.message.update({ where: { id: record.id }, data: { status: "SENT", metaMessageId: metaId } }),
      db.lead.update({
        where: { id: lead.id },
        data: { lastMessageAt: now, firstResponseAt: lead.firstResponseAt ?? now },
      }),
    ]);
    lead.firstResponseAt ??= now;
    return { ...record, status: "SENT" as const, metaMessageId: metaId };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.message.update({ where: { id: record.id }, data: { status: "FAILED", error } });
    throw e;
  }
}
