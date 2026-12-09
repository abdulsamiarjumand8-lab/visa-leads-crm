// Turns a WhatsApp Cloud API webhook body into simple, typed events.
// Reference: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components

import type { WaReferral } from "@/lib/bot/source";

export interface WaInbound {
  kind: "message";
  externalId: string; // wamid
  phoneNumberId: string; // which of our numbers received it
  from: string; // sender's number, digits only
  profileName: string | null;
  timestamp: Date;
  type: string; // text | interactive | button | image | ...
  text: string | null; // text body or button/list title
  replyId: string | null; // button/list id, if any
  referral: WaReferral | null;
  /** Photo, video, audio/voice note, document or sticker (download it with the id) */
  media: WaMedia | null;
  raw: unknown;
}

export interface WaMedia {
  kind: "image" | "video" | "audio" | "document" | "sticker";
  id: string;
  mimeType: string;
  fileName: string | null;
  /** true for a voice note recorded in WhatsApp */
  voice: boolean;
}

export interface WaStatus {
  kind: "status";
  externalId: string; // wamid + ":" + status (unique per status change)
  messageId: string;
  phoneNumberId: string;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
  raw: unknown;
}

export type WaEvent = WaInbound | WaStatus;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseWhatsAppWebhook(body: any): WaEvent[] {
  const events: WaEvent[] = [];
  if (body?.object !== "whatsapp_business_account") return events;

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const value = change.value ?? {};
      const phoneNumberId: string = value.metadata?.phone_number_id;
      const contacts: any[] = value.contacts ?? [];

      for (const m of value.messages ?? []) {
        let text: string | null = null;
        let replyId: string | null = null;
        if (m.type === "text") text = m.text?.body ?? null;
        else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          replyId = r?.id ?? null;
          text = r?.title ?? null;
        } else if (m.type === "button") {
          // Quick-reply button on a template message
          replyId = m.button?.payload ?? null;
          text = m.button?.text ?? null;
        }
        let media: WaMedia | null = null;
        if (["image", "video", "audio", "document", "sticker"].includes(m.type) && m[m.type]?.id) {
          const x = m[m.type];
          text = x.caption ?? null;
          media = {
            kind: m.type,
            id: String(x.id),
            mimeType: String(x.mime_type ?? "application/octet-stream"),
            fileName: x.filename ?? null,
            voice: m.type === "audio" && x.voice === true,
          };
        } else if (m.type === "location" && m.location) {
          const l = m.location;
          text = `📍 Location: ${[l.name, l.address].filter(Boolean).join(", ") || `${l.latitude}, ${l.longitude}`}\nhttps://maps.google.com/?q=${l.latitude},${l.longitude}`;
        } else if (m.type === "contacts" && Array.isArray(m.contacts)) {
          text = m.contacts
            .map((c: any) => `👤 Contact: ${c.name?.formatted_name ?? "?"}${c.phones?.[0]?.phone ? ` (${c.phones[0].phone})` : ""}`)
            .join("\n");
        }
        const contact = contacts.find((c) => c.wa_id === m.from) ?? contacts[0];
        events.push({
          kind: "message",
          externalId: m.id,
          phoneNumberId,
          from: String(m.from).replace(/\D/g, ""),
          profileName: contact?.profile?.name ?? null,
          timestamp: new Date(Number(m.timestamp) * 1000),
          type: m.type,
          text,
          replyId,
          referral: m.referral ?? null,
          media,
          raw: m,
        });
      }

      for (const s of value.statuses ?? []) {
        events.push({
          kind: "status",
          externalId: `${s.id}:${s.status}`,
          messageId: s.id,
          phoneNumberId,
          status: s.status,
          error: s.errors?.[0] ? `${s.errors[0].code}: ${s.errors[0].title}` : null,
          raw: s,
        });
      }
    }
  }
  return events;
}
