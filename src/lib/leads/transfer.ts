// Chat transfer: moves a lead from the brand's CRM number (Meta API) to a team member's own
// WhatsApp number that is NOT connected to the CRM. The client is told on WhatsApp (with a
// tap-to-chat link), the lead is marked Transferred, the bot stops, and the transfer is logged.
// From then on the conversation happens in the WhatsApp app on that number.

import type { Lead } from "@prisma/client";
import { db } from "@/lib/db";
import { loadBrandRuntime } from "@/lib/brands";
import { getAutoTransferNumber, getTransferTemplateId } from "@/lib/settings";
import { formatNumber } from "./summary";
import { sendToLead } from "./outbound";
import { isWindowOpen } from "./window";

/** Link that opens a WhatsApp chat with `digits` (works on phones and computers). */
export const waMe = (digits: string) => `https://wa.me/${digits.replace(/\D/g, "")}`;

export type TransferResult =
  | { ok: true; clientTold: boolean; note?: string }
  | { ok: false; error: string };

export interface TransferOptions {
  toNumber: string;
  /** Team member who pressed Transfer (empty for the bot) */
  byUserId: string | null;
  /** Whose transfer number it is (empty for the auto-transfer number) */
  ownerId: string | null;
  auto: boolean;
  reason: string;
}

export async function transferLead(leadId: string, o: TransferOptions, now = new Date()): Promise<TransferResult> {
  const toNumber = o.toNumber.replace(/\D/g, "");
  if (toNumber.length < 8) return { ok: false, error: "That transfer number doesn't look right." };
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { brand: true } });
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.status === "TRANSFERRED" && lead.transferNumber === toNumber) {
    return { ok: false, error: `This chat is already transferred to ${formatNumber(toNumber)}.` };
  }

  // 1. Tell the client (free-form inside the 24-hour window, otherwise the approved template)
  const { clientTold, note } = await tellClient(lead, toNumber, o.byUserId);

  // 2. Mark the lead and close everything that was waiting on it in the CRM
  await db.$transaction([
    db.lead.update({
      where: { id: lead.id },
      data: {
        status: "TRANSFERRED",
        transferredAt: now,
        transferNumber: toNumber,
        botPaused: true,
        nextFollowUpAt: null,
        // A manual transfer makes it that member's lead; an automatic one stays unassigned ("Auto")
        ...(o.ownerId ? { assignedAgentId: o.ownerId } : {}),
      },
    }),
    db.followUp.updateMany({ where: { leadId: lead.id, status: "PENDING" }, data: { status: "CANCELLED" } }),
    db.queueItem.updateMany({ where: { leadId: lead.id, doneAt: null, releasedAt: null }, data: { doneAt: now } }),
    db.chatTransfer.create({
      // Logged after the client's message so the notice shows below it in the chat
      data: { leadId: lead.id, toNumber, auto: o.auto, byUserId: o.byUserId, ownerId: o.ownerId, reason: o.reason, clientTold, createdAt: new Date(Math.max(Date.now(), now.getTime())) },
    }),
    db.auditLog.create({
      data: {
        actorId: o.byUserId,
        action: o.auto ? "lead.auto_transferred" : "lead.transferred",
        entity: "Lead",
        entityId: lead.id,
        meta: { toNumber, clientTold },
      },
    }),
  ]);
  return { ok: true, clientTold, note };
}

async function tellClient(lead: Lead & { brand: { name: string } }, toNumber: string, byUserId: string | null) {
  if (lead.optedOut) return { clientTold: false, note: "The client opted out, so no message was sent." };
  const brand = await db.brand.findUniqueOrThrow({ where: { id: lead.brandId } });
  const link = waMe(toNumber);
  try {
    if (isWindowOpen(lead.lastInboundAt)) {
      const rt = await loadBrandRuntime(brand, lead.locale);
      const text = rt.t("transfer_message", { number: formatNumber(toNumber), link, name: lead.name ?? "" });
      await sendToLead(lead, brand, { type: "text", text }, { sentByUserId: byUserId ?? undefined });
      return { clientTold: true };
    }
    // Window closed: only a Meta-approved template can be sent
    const tplId = await getTransferTemplateId();
    const tpl = tplId ? await db.messageTemplate.findFirst({ where: { id: tplId, active: true } }) : null;
    if (!tpl) {
      return { clientTold: false, note: "The 24-hour window is closed and no transfer template is set, so the client wasn't told. Message them from the new number." };
    }
    // Template values in order: client name, brand, new number with link
    const values = [lead.name ?? lead.profileName ?? "there", brand.name, `${formatNumber(toNumber)} (${link})`];
    const params = values.slice(0, tpl.paramCount);
    while (params.length < tpl.paramCount) params.push("");
    const preview = params.reduce((s, p, i) => s.replaceAll(`{{${i + 1}}}`, p), tpl.preview);
    await sendToLead(
      lead,
      brand,
      { type: "template", name: tpl.name, language: tpl.language, bodyParams: params },
      { sentByUserId: byUserId ?? undefined, previewBody: `[Template: ${tpl.name}] ${preview}` },
    );
    return { clientTold: true };
  } catch (e) {
    return { clientTold: false, note: `The message to the client failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** The bot's automatic transfer after the Documents step. Returns a problem to report, or null. */
export async function autoTransfer(leadId: string, reason: string, now = new Date()): Promise<string | null> {
  const number = await getAutoTransferNumber();
  if (!number) return "No auto-transfer number is set (Team page), so the chat stayed here.";
  const r = await transferLead(leadId, { toNumber: number, byUserId: null, ownerId: null, auto: true, reason }, now);
  return r.ok ? (r.note ?? null) : r.error;
}
