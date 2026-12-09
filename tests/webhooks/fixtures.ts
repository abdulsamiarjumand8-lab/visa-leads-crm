// Builders for sample WhatsApp Cloud API webhook payloads (same shape Meta sends).

export const PHONE_NUMBER_ID = "100000000000999";
let counter = 0;
const wamid = () => `wamid.TEST${Date.now()}${++counter}`;

function envelope(value: object) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA_ID",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "923000000999", phone_number_id: PHONE_NUMBER_ID },
              ...value,
            },
          },
        ],
      },
    ],
  };
}

const contact = (from: string, name = "Test User") => ({ contacts: [{ profile: { name }, wa_id: from }] });
const ts = () => String(Math.floor(Date.now() / 1000));

export function textMessage(from: string, body: string, extra: object = {}) {
  return envelope({
    ...contact(from),
    messages: [{ from, id: wamid(), timestamp: ts(), type: "text", text: { body }, ...extra }],
  });
}

export function buttonReply(from: string, id: string, title: string) {
  return envelope({
    ...contact(from),
    messages: [{ from, id: wamid(), timestamp: ts(), type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } }],
  });
}

export function listReply(from: string, id: string, title: string) {
  return envelope({
    ...contact(from),
    messages: [{ from, id: wamid(), timestamp: ts(), type: "interactive", interactive: { type: "list_reply", list_reply: { id, title } } }],
  });
}

export function imageMessage(from: string) {
  return envelope({
    ...contact(from),
    messages: [{ from, id: wamid(), timestamp: ts(), type: "image", image: { id: "MEDIA_ID", mime_type: "image/jpeg" } }],
  });
}

/** A photo, video, audio/voice note, document or sticker message. */
export function mediaMessage(from: string, kind: string, media: Record<string, unknown>) {
  return envelope({
    ...contact(from),
    messages: [{ from, id: wamid(), timestamp: ts(), type: kind, [kind]: media }],
  });
}

export function statusUpdate(messageId: string, status: "sent" | "delivered" | "read" | "failed") {
  return envelope({
    statuses: [{ id: messageId, status, timestamp: ts(), recipient_id: "923001234567" }],
  });
}
