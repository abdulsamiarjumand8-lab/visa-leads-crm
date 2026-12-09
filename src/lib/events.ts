// Raw webhook events are saved first, then processed by the worker.
// Saving first means nothing is lost if processing fails, and Meta's duplicate
// deliveries are ignored (each Meta id is stored once).

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { parseWhatsAppWebhook, type WaEvent, type WaInbound } from "@/lib/meta/whatsapp-parse";
import { handleWhatsAppInbound, handleWhatsAppStatus } from "@/lib/leads/process-whatsapp";

/** Saves each message/status in the webhook body. Returns ids of NEW events only. */
export async function recordWhatsAppWebhook(body: unknown): Promise<string[]> {
  const ids: string[] = [];
  for (const ev of parseWhatsAppWebhook(body)) {
    try {
      const row = await db.webhookEvent.create({
        data: { source: "whatsapp", externalId: ev.externalId, payload: ev as unknown as Prisma.InputJsonValue },
      });
      ids.push(row.id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue; // duplicate delivery
      throw e;
    }
  }
  return ids;
}

export async function processWebhookEvent(id: string): Promise<void> {
  const row = await db.webhookEvent.findUnique({ where: { id } });
  if (!row || row.processedAt) return;

  let error: string | null = null;
  try {
    if (row.source === "whatsapp") {
      const ev = row.payload as unknown as WaEvent;
      if (ev.kind === "message") {
        const result = await handleWhatsAppInbound({ ...ev, timestamp: new Date(ev.timestamp) } as WaInbound);
        if (result.status === "skipped") error = `skipped: ${result.reason}`;
        else if (result.errors.length) error = result.errors.join("; ");
      } else {
        await handleWhatsAppStatus(ev);
      }
    }
  } catch (e) {
    // Leave processedAt empty so the job is retried.
    await db.webhookEvent.update({ where: { id }, data: { error: e instanceof Error ? e.message : String(e) } });
    throw e;
  }
  await db.webhookEvent.update({ where: { id }, data: { processedAt: new Date(), error } });
}
