// Sends messages through the official WhatsApp Cloud API.
// With DRY_RUN_SEND=true nothing is sent to Meta; a fake message id is returned
// so the whole system can be tested locally without real numbers.

import crypto from "node:crypto";

export type OutgoingMessage =
  | { type: "text"; text: string }
  | { type: "buttons"; text: string; buttons: { id: string; title: string }[] }
  | { type: "list"; text: string; buttonLabel: string; rows: { id: string; title: string }[] }
  | { type: "document"; link: string; filename: string; caption?: string }
  /** A file already uploaded to Meta (see whatsapp-media.ts) */
  | { type: "media"; kind: "image" | "video" | "audio" | "document"; mediaId: string; filename?: string; caption?: string }
  | {
      type: "template";
      name: string;
      language: string;
      bodyParams?: string[];
    };

export class WhatsAppSendError extends Error {
  constructor(
    message: string,
    public code?: number,
  ) {
    super(message);
  }
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Builds the JSON body Meta expects. Exported for tests. */
export function buildPayload(to: string, msg: OutgoingMessage): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  switch (msg.type) {
    case "text":
      return { ...base, type: "text", text: { body: cut(msg.text, 4096), preview_url: false } };
    case "buttons":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: cut(msg.text, 1024) },
          action: {
            buttons: msg.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: cut(b.title, 20) } })),
          },
        },
      };
    case "list":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: cut(msg.text, 1024) },
          action: {
            button: cut(msg.buttonLabel, 20),
            sections: [{ title: "Options", rows: msg.rows.slice(0, 10).map((r) => ({ id: r.id, title: cut(r.title, 24) })) }],
          },
        },
      };
    case "document":
      return {
        ...base,
        type: "document",
        document: { link: msg.link, filename: msg.filename, caption: msg.caption ? cut(msg.caption, 1024) : undefined },
      };
    case "media": {
      const obj: Record<string, string> = { id: msg.mediaId };
      // WhatsApp doesn't allow captions on audio
      if (msg.caption && msg.kind !== "audio") obj.caption = cut(msg.caption, 1024);
      if (msg.kind === "document" && msg.filename) obj.filename = msg.filename;
      return { ...base, type: msg.kind, [msg.kind]: obj };
    }
    case "template":
      return {
        ...base,
        type: "template",
        template: {
          name: msg.name,
          language: { code: msg.language },
          components: msg.bodyParams?.length
            ? [{ type: "body", parameters: msg.bodyParams.map((p) => ({ type: "text", text: p })) }]
            : undefined,
        },
      };
  }
}

export async function sendWhatsApp(phoneNumberId: string, to: string, msg: OutgoingMessage): Promise<string> {
  if (process.env.DRY_RUN_SEND === "true") {
    const id = `dryrun.${crypto.randomUUID()}`;
    if (process.env.NODE_ENV !== "test") console.log(`[DRY RUN] to ${to}:`, JSON.stringify(buildPayload(to, msg)));
    return id;
  }
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) throw new WhatsAppSendError("WHATSAPP_ACCESS_TOKEN is not set");
  const version = process.env.META_GRAPH_VERSION || "v23.0";
  const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(buildPayload(to, msg)),
  });
  const json = (await res.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    error?: { message: string; code: number };
  };
  if (!res.ok || !json.messages?.[0]?.id) {
    throw new WhatsAppSendError(json.error?.message ?? `HTTP ${res.status}`, json.error?.code);
  }
  return json.messages[0].id;
}

/** Shows the user's message as read (blue ticks). Best effort. */
export async function markRead(phoneNumberId: string, messageId: string): Promise<void> {
  if (process.env.DRY_RUN_SEND === "true" || !process.env.WHATSAPP_ACCESS_TOKEN) return;
  const version = process.env.META_GRAPH_VERSION || "v23.0";
  await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId }),
  }).catch(() => {});
}
