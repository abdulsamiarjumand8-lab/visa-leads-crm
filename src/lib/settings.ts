// Settings an admin can change from the dashboard, stored in the AppSetting table.
import { db } from "@/lib/db";

export const SETTINGS = {
  /** How many leads an agent gets per "Get next" click. */
  queueBatchSize: { default: 5, min: 1, max: 20 },
  /** "queue" = queue on: new leads wait until an agent takes them; "round_robin" = queue off: shared out among online agents. */
  newLeadAssignment: { default: "queue" as "queue" | "round_robin" },
  /** WhatsApp number (digits) the bot moves qualified chats to. Empty = no automatic transfer. */
  autoTransferNumber: { default: "" },
  /** Meta template used to tell the client about a transfer when the 24-hour window is closed (template id). */
  transferTemplateId: { default: "" },
} as const;

export async function getQueueBatchSize(): Promise<number> {
  const row = await db.appSetting.findUnique({ where: { key: "queueBatchSize" } });
  const n = Number(row?.value);
  const { min, max } = SETTINGS.queueBatchSize;
  return Number.isInteger(n) && n >= min && n <= max ? n : SETTINGS.queueBatchSize.default;
}

/** The queue on/off switch on the Team page. */
export async function isQueueOn(): Promise<boolean> {
  const row = await db.appSetting.findUnique({ where: { key: "newLeadAssignment" } });
  return row?.value !== "round_robin";
}

async function getString(key: keyof typeof SETTINGS): Promise<string> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return typeof row?.value === "string" ? row.value : "";
}
export const getAutoTransferNumber = () => getString("autoTransferNumber");
export const getTransferTemplateId = () => getString("transferTemplateId");

export async function setSetting(key: keyof typeof SETTINGS, value: string | number) {
  await db.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
}
