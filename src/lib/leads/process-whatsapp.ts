// Handles one incoming WhatsApp message or status update:
// find/create the lead, save the message, run the bot, carry out its actions.

import { Prisma, type Brand, type Lead, type MessageStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
  decide, isForward, isOptIn, isOptOut, type Action, type BotContext, type BotInput, type LeadState, type Step,
} from "@/lib/bot/engine";
import { loadReadyAnswers, loadScript } from "@/lib/bot/load-script";
import { detectSource } from "@/lib/bot/source";
import { loadBrandRuntime, type BrandRuntime } from "@/lib/brands";
import { mediaLabel } from "@/lib/media/types";
import { markRead, type OutgoingMessage } from "@/lib/meta/whatsapp-client";
import { downloadWhatsAppMedia, MediaTooLargeError } from "@/lib/meta/whatsapp-media";
import type { WaInbound, WaMedia, WaStatus } from "@/lib/meta/whatsapp-parse";
import { sendEmail } from "@/lib/notify";
import { shareNewLead } from "./queue";
import { sendToLead } from "./outbound";
import { autoTransfer } from "./transfer";

const AWAY_REPEAT_MS = 12 * 60 * 60 * 1000;

export type InboundResult =
  | { status: "skipped"; reason: string }
  | { status: "processed"; leadId: string; isNew: boolean; actions: Action[]; errors: string[] };

export async function handleWhatsAppInbound(ev: WaInbound, now = new Date()): Promise<InboundResult> {
  const brand = await db.brand.findUnique({ where: { waPhoneNumberId: ev.phoneNumberId } });
  if (!brand || !brand.active) return { status: "skipped", reason: `No active brand for phone_number_id ${ev.phoneNumberId}` };

  if (await db.message.findUnique({ where: { metaMessageId: ev.externalId }, select: { id: true } })) {
    return { status: "skipped", reason: "duplicate message" };
  }

  // 1. Find or create the lead
  let lead = await db.lead.findUnique({ where: { brandId_waNumber: { brandId: brand.id, waNumber: ev.from } } });
  const isNew = !lead;
  if (!lead) {
    const src = detectSource(ev.text, ev.referral);
    lead = await db.lead.create({
      data: {
        brandId: brand.id,
        waNumber: ev.from,
        profileName: ev.profileName,
        sourceChannel: src.channel,
        sourceDetail: src.detail,
        campaignRef: src.campaignRef,
        consentAt: ev.timestamp, // they messaged us first
      },
    });
    if (src.refCode) {
      // Link the Instagram/Facebook touchpoint that sent them here (Phase 3)
      await db.touchpoint.updateMany({
        where: { refCode: src.refCode, brandId: brand.id, leadId: null },
        data: { leadId: lead.id },
      });
    }
    await db.auditLog.create({
      data: { action: "lead.created", entity: "Lead", entityId: lead.id, meta: { source: src.channel } },
    });
    // Queue on: the lead waits until an agent takes it. Queue off: it goes to an online agent now.
    // If this fails the lead simply stays in the pool, so the client's message is never held up.
    await shareNewLead(lead.id).catch((e) => console.error("[queue] could not share the new lead", e));
  }

  // 2. Save the inbound message
  let messageId: string;
  try {
    ({ id: messageId } = await db.message.create({
      data: {
        leadId: lead.id,
        direction: "INBOUND",
        type: ev.replyId ? `${ev.type}_reply` : ev.type,
        body: ev.text ?? (ev.media ? mediaLabel(ev.media.kind, ev.media.voice) : `[${ev.type}]`),
        payload: ev.raw as Prisma.InputJsonValue,
        metaMessageId: ev.externalId,
        status: "RECEIVED",
        createdAt: ev.timestamp,
      },
      select: { id: true },
    }));
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { status: "skipped", reason: "duplicate message" };
    }
    throw e;
  }
  // Media links from Meta expire within minutes, so the file is fetched now.
  if (ev.media) await storeInboundMedia(lead.id, messageId, ev.media);

  lead = await db.lead.update({
    where: { id: lead.id },
    data: {
      lastInboundAt: ev.timestamp,
      lastMessageAt: ev.timestamp,
      windowWarnLevel: 0, // a new 24-hour window starts
      profileName: ev.profileName ?? lead.profileName,
    },
  });
  // A reply stops any scheduled follow-ups (Phase 2)
  await db.followUp.updateMany({ where: { leadId: lead.id, status: "PENDING" }, data: { status: "CANCELLED" } });
  await db.lead.update({ where: { id: lead.id }, data: { nextFollowUpAt: null } });
  void markRead(brand.waPhoneNumberId!, ev.externalId);

  // 3. Run the bot (unless it's switched off for this brand: then the team replies by hand)
  const input: BotInput = ev.replyId
    ? { kind: "reply", id: ev.replyId, title: ev.text ?? "" }
    : ev.text !== null && ev.type === "text"
      ? { kind: "text", text: ev.text }
      : ev.media && ev.media.kind !== "sticker"
        ? { kind: "media", media: ev.media.kind }
        : { kind: "other" };
  if (!brand.botEnabled && !(input.kind === "text" && (isOptOut(input.text) || isOptIn(input.text)))) {
    return { status: "processed", leadId: lead.id, isNew, actions: [], errors: [] };
  }

  const { runtime, ctx } = await botContextFor(brand, lead, now);
  const actions = decide(leadState(lead), input, ctx);
  const errors = await executeActions(lead, runtime, actions, now);
  return { status: "processed", leadId: lead.id, isNew, actions, errors };
}

/** Downloads a received file and attaches it to its message. A failure is noted on the message, never fatal. */
async function storeInboundMedia(leadId: string, messageId: string, m: WaMedia) {
  try {
    const { data, mimeType } = await downloadWhatsAppMedia(m.id);
    const file = await db.mediaFile.create({
      data: {
        leadId,
        kind: m.kind,
        mimeType: (mimeType ?? m.mimeType).split(";")[0].trim() || "application/octet-stream",
        fileName: m.fileName,
        size: data.length,
        voice: m.voice,
        data: new Uint8Array(data),
        waMediaId: m.id,
      },
      select: { id: true },
    });
    await db.message.update({ where: { id: messageId }, data: { mediaId: file.id } });
  } catch (e) {
    const error =
      e instanceof MediaTooLargeError
        ? "This file is too large to keep in the CRM. Open the chat in WhatsApp to see it."
        : `Couldn't download the file: ${e instanceof Error ? e.message : String(e)}`;
    await db.message.update({ where: { id: messageId }, data: { error } });
  }
}

/** Everything the bot needs to know about the brand right now: wording, script, ready answers, office hours. */
export async function botContextFor(brand: Brand, lead: Lead, now = new Date()): Promise<{ runtime: BrandRuntime; ctx: BotContext }> {
  const [runtime, script, ready] = await Promise.all([
    loadBrandRuntime(brand, lead.locale, now),
    loadScript(brand.id),
    loadReadyAnswers(brand.id),
  ]);
  return {
    runtime,
    ctx: {
      t: runtime.t,
      brand: brand.name,
      script,
      readyAnswers: ready.answers,
      withinOfficeHours: runtime.withinOfficeHours,
      awayNoticeRecentlySent: !!lead.awayNoticeAt && now.getTime() - lead.awayNoticeAt.getTime() < AWAY_REPEAT_MS,
      hasChecklist: !!runtime.checklistUrl,
    },
  };
}

export function leadState(lead: Lead): LeadState {
  return {
    step: lead.botStep as Step,
    botPaused: lead.botPaused,
    optedOut: lead.optedOut,
    name: lead.name,
    docsReceived: lead.docsReceived,
    tries: lead.botTries,
    filled: { name: !!lead.name, city: !!lead.city, visaType: !!lead.visaType, timeline: !!lead.timeline },
  };
}

/** Carries out the bot's actions: sends messages, updates the lead, creates tasks, alerts agents. */
export async function executeActions(lead: Lead, rt: BrandRuntime, actions: Action[], now: Date): Promise<string[]> {
  const errors: string[] = [];
  const send = async (msg: OutgoingMessage) => {
    try {
      await sendToLead(lead, rt.brand, msg);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  };

  for (const a of actions) {
    switch (a.type) {
      case "send_text":
        await send({ type: "text", text: a.text });
        break;
      case "send_buttons":
        await send({ type: "buttons", text: a.text, buttons: a.buttons });
        break;
      case "send_list":
        await send({ type: "list", text: a.text, buttonLabel: a.buttonLabel, rows: a.rows });
        break;
      case "send_checklist":
        if (rt.checklistUrl) {
          await send({
            type: "document",
            link: rt.checklistUrl,
            filename: rt.brand.checklistFileName ?? "US-Visa-Checklist.pdf",
            caption: a.caption,
          });
        }
        break;
      case "update_lead": {
        const { awayNoticeSent, status, answers, ...rest } = a.data;
        const data: Prisma.LeadUpdateInput = { ...rest };
        if (answers) data.answers = { ...((lead.answers as Record<string, string>) ?? {}), ...answers };
        if (awayNoticeSent) data.awayNoticeAt = now;
        if (status && isForward(lead.status, status)) data.status = status;
        if (rest.optedOut === true) data.optedOutAt = now;
        if (rest.optedOut === true) {
          await db.followUp.updateMany({ where: { leadId: lead.id, status: "PENDING" }, data: { status: "CANCELLED" } });
        }
        lead = await db.lead.update({ where: { id: lead.id }, data });
        if (status && data.status) {
          await db.auditLog.create({
            data: { action: "lead.status_changed", entity: "Lead", entityId: lead.id, meta: { to: status, by: "bot" } },
          });
        }
        break;
      }
      case "create_task":
        await db.task.create({
          data: {
            leadId: lead.id,
            type: a.taskType,
            preferredSlot: a.preferredSlot,
            assignedToId: lead.assignedAgentId,
            dueAt: now,
          },
        });
        break;
      case "notify_agents":
        await notifyAgents(lead, rt.brand, a.reason);
        break;
      case "transfer": {
        const problem = await autoTransfer(lead.id, a.reason, now);
        if (problem) {
          // Couldn't move the chat: make sure a person picks it up here instead
          errors.push(problem);
          await db.task.create({ data: { leadId: lead.id, type: "HUMAN_HANDOFF", assignedToId: lead.assignedAgentId, dueAt: now } });
          await notifyAgents(lead, rt.brand, `${a.reason}, but the auto-transfer didn't happen: ${problem}`);
        }
        lead = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
        break;
      }
    }
  }
  return errors;
}

async function notifyAgents(lead: Lead, brand: Brand, reason: string) {
  const recipients = await db.user.findMany({
    where: lead.assignedAgentId
      ? { OR: [{ id: lead.assignedAgentId }, { role: "ADMIN" }], active: true }
      : { active: true, OR: [{ role: "ADMIN" }, { brands: { some: { brandId: brand.id } } }] },
    select: { email: true },
  });
  const base = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  await sendEmail(
    recipients.map((r) => r.email),
    `[${brand.name}] ${reason}: ${lead.name ?? lead.profileName ?? lead.waNumber}`,
    `${reason}\n\nLead: ${lead.name ?? lead.profileName ?? "(no name yet)"}\nWhatsApp: +${lead.waNumber}\nOpen: ${base}/chats/${lead.id}`,
  );
}

// ───────── delivery status updates ─────────

const RANK: Record<MessageStatus, number> = { QUEUED: 0, RECEIVED: 0, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };
const MAP: Record<WaStatus["status"], MessageStatus> = {
  sent: "SENT",
  delivered: "DELIVERED",
  read: "READ",
  failed: "FAILED",
};

export async function handleWhatsAppStatus(ev: WaStatus): Promise<void> {
  const msg = await db.message.findUnique({ where: { metaMessageId: ev.messageId } });
  if (!msg) return;
  const next = MAP[ev.status];
  if (!next || RANK[next] <= RANK[msg.status]) return;
  await db.message.update({ where: { id: msg.id }, data: { status: next, error: ev.error ?? msg.error } });
}
