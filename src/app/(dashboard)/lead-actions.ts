"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getLeadForUser, requireAdmin, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isForward } from "@/lib/bot/engine";
import { sendToLead, SendBlockedError } from "@/lib/leads/outbound";
import { autoAdvance, markDone, pullNextBatch, QueueError, setQueueAuto } from "@/lib/leads/queue";
import { askStep } from "@/lib/bot/engine";
import { botContextFor, executeActions } from "@/lib/leads/process-whatsapp";
import { isWindowOpen } from "@/lib/leads/window";
import { complianceProblem } from "@/lib/bot/compliance";
import { formatSize, SEND_LIMIT, sendKindFor } from "@/lib/media/types";
import { toVoiceNote } from "@/lib/media/voice";
import { uploadWhatsAppMedia } from "@/lib/meta/whatsapp-media";
import { transferLead } from "@/lib/leads/transfer";
import { translateToEnglish, TranslateError } from "@/lib/translate";

export type ActionState = { error?: string; ok?: string };

async function loadLead(leadId: string) {
  const user = await requireUser();
  const lead = await getLeadForUser(user, leadId);
  if (!lead) throw new Error("Lead not found or you don't have access.");
  return { user, lead };
}

const audit = (actorId: string, action: string, leadId: string, meta?: object) =>
  db.auditLog.create({ data: { actorId, action, entity: "Lead", entityId: leadId, meta } });

const done = (leadId: string) => revalidatePath(`/chats/${leadId}`);

// ───────── status, assignment, profile ─────────

const StatusSchema = z.enum(["NEW", "CONTACTED", "QUALIFIED", "CONSULTATION_BOOKED", "CLIENT", "NOT_INTERESTED", "TRANSFERRED"]);

export async function changeStatus(leadId: string, form: FormData) {
  const { user, lead } = await loadLead(leadId);
  const status = StatusSchema.parse(form.get("status"));
  if (status === lead.status) return;
  await db.lead.update({ where: { id: lead.id }, data: { status } });
  // Client / Not interested stop any automatic follow-ups (Phase 2)
  if (status === "CLIENT" || status === "NOT_INTERESTED") {
    await db.followUp.updateMany({ where: { leadId: lead.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    await db.lead.update({ where: { id: lead.id }, data: { nextFollowUpAt: null } });
  }
  await audit(user.id, "lead.status_changed", lead.id, { from: lead.status, to: status, forward: isForward(lead.status, status) });
  // Auto queue mode: setting a status by hand finishes the lead and brings in the next one
  if (user.role === "AGENT") await autoAdvance(user.id, lead.id);
  done(lead.id);
  revalidatePath("/chats", "layout");
}

export async function assignAgent(leadId: string, form: FormData) {
  const { user, lead } = await loadLead(leadId);
  const raw = String(form.get("agentId") ?? "");
  const agentId = raw === "" ? null : raw;
  if (user.role !== "ADMIN" && agentId !== user.id) throw new Error("Agents can only assign leads to themselves.");
  if (agentId && !(await db.user.findFirst({ where: { id: agentId, active: true } }))) throw new Error("Unknown user.");
  await db.lead.update({ where: { id: lead.id }, data: { assignedAgentId: agentId } });
  await db.task.updateMany({ where: { leadId: lead.id, completedAt: null }, data: { assignedToId: agentId } });
  await audit(user.id, "lead.assigned", lead.id, { from: lead.assignedAgentId, to: agentId });
  done(lead.id);
}

const ProfileSchema = z.object({
  name: z.string().trim().max(80).optional(),
  city: z.string().trim().max(60).optional(),
  visaType: z.enum(["STUDENT", "VISITOR", "WORK", "FAMILY", "OTHER", ""]).optional(),
  timeline: z.enum(["WITHIN_3_MONTHS", "MONTHS_3_TO_6", "MONTHS_6_PLUS", "NOT_SURE", ""]).optional(),
  tags: z.string().max(300).optional(),
  nextFollowUpAt: z.string().optional(),
});

export async function updateProfile(leadId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const { user, lead } = await loadLead(leadId);
  const p = ProfileSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Please check the fields." };
  const d = p.data;
  await db.lead.update({
    where: { id: lead.id },
    data: {
      name: d.name || null,
      city: d.city || null,
      visaType: d.visaType || null,
      timeline: d.timeline || null,
      tags: (d.tags ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 20),
      nextFollowUpAt: d.nextFollowUpAt ? new Date(`${d.nextFollowUpAt}:00+05:00`) : null,
    },
  });
  await audit(user.id, "lead.profile_updated", lead.id);
  done(lead.id);
  return { ok: "Saved." };
}

export async function setBotPaused(leadId: string, paused: boolean) {
  const { user, lead } = await loadLead(leadId);
  await db.lead.update({
    where: { id: lead.id },
    data: { botPaused: paused, ...(paused ? {} : { botStep: lead.botStep === "HUMAN" ? "DONE" : lead.botStep }) },
  });
  await audit(user.id, paused ? "lead.bot_paused" : "lead.bot_resumed", lead.id);
  done(lead.id);
}

// ───────── WhatsApp call button ─────────

/** Records that a team member opened the client's chat in WhatsApp (to call them). */
export async function logWhatsAppOpened(leadId: string) {
  const { user, lead } = await loadLead(leadId);
  await audit(user.id, "lead.whatsapp_opened", lead.id);
}

// ───────── guide the bot from the chat ─────────

/** Hands the chat back to the bot and makes it ask one step of the script now (e.g. "ask for city again"). */
export async function askBotStep(leadId: string, stepKey: string): Promise<ActionState> {
  const { user, lead } = await loadLead(leadId);
  if (lead.optedOut) return { error: "This person opted out. Nothing can be sent." };
  if (!isWindowOpen(lead.lastInboundAt)) {
    return { error: "The 24-hour window is closed, so the bot can't message them. Send a template instead." };
  }
  const { runtime, ctx } = await botContextFor(lead.brand, lead);
  const actions = askStep(stepKey, ctx, lead.name);
  if (actions.length === 0) return { error: "That step no longer exists or is switched off." };
  const errors = await executeActions(lead, runtime, actions, new Date());
  await audit(user.id, "lead.bot_asked_step", lead.id, { stepKey });
  done(lead.id);
  return errors.length ? { error: `Could not send: ${errors[0]}` } : { ok: "The bot asked the question." };
}

// ───────── agent queue ─────────

export async function getNextLeads(): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== "AGENT") return { error: "Only agents take leads from the queue." };
  try {
    const { taken } = await pullNextBatch(user.id);
    revalidatePath("/chats", "layout");
    return taken === 0
      ? { ok: "No waiting leads right now. New ones arrive automatically. Try again in a little while." }
      : { ok: `You got ${taken} new lead${taken === 1 ? "" : "s"}.` };
  } catch (e) {
    if (e instanceof QueueError) return { error: e.message };
    throw e;
  }
}

/** Manual = batches of 5 with Done; Auto = the next lead comes in as each one gets a status. */
export async function setQueueMode(auto: boolean): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== "AGENT") return { error: "Only agents have a queue." };
  try {
    const { taken } = await setQueueAuto(user.id, auto);
    revalidatePath("/chats", "layout");
    if (!auto) return { ok: "Manual mode: finish your leads, then click Get next." };
    return { ok: taken ? `Auto mode on. You got ${taken} new lead${taken === 1 ? "" : "s"}.` : "Auto mode on. New leads come in as you finish each one." };
  } catch (e) {
    if (e instanceof QueueError) return { error: e.message };
    throw e;
  }
}

export async function markQueueDone(leadId: string): Promise<ActionState> {
  const user = await requireUser();
  try {
    await markDone(user.id, leadId);
  } catch (e) {
    if (e instanceof QueueError) return { error: e.message };
    throw e;
  }
  revalidatePath("/chats", "layout");
  return { ok: "Done." };
}

// ───────── presence: "who is working on this chat" ─────────

/** Called every ~20 seconds while a team member has the chat open. */
export async function heartbeat(leadId: string) {
  const { user, lead } = await loadLead(leadId);
  await db.lead.update({ where: { id: lead.id }, data: { workingById: user.id, workingAt: new Date() } });
}

/** Called when they leave the chat, so the marker disappears straight away. */
export async function leaveChat(leadId: string) {
  const user = await requireUser();
  await db.lead.updateMany({ where: { id: leadId, workingById: user.id }, data: { workingById: null, workingAt: null } });
}

// ───────── notes & tasks ─────────

export async function addNote(leadId: string, form: FormData) {
  const { user, lead } = await loadLead(leadId);
  const body = String(form.get("body") ?? "").trim().slice(0, 5000);
  if (!body) return;
  await db.note.create({ data: { leadId: lead.id, authorId: user.id, body } });
  done(lead.id);
}

export async function completeTask(leadId: string, taskId: string) {
  const { user, lead } = await loadLead(leadId);
  await db.task.updateMany({ where: { id: taskId, leadId: lead.id }, data: { completedAt: new Date() } });
  await audit(user.id, "task.completed", lead.id, { taskId });
  done(lead.id);
  revalidatePath("/tasks");
}

// ───────── replies ─────────

export async function sendReply(leadId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const { user, lead } = await loadLead(leadId);
  const text = String(form.get("text") ?? "").trim();
  if (!text) return { error: "Type a message first." };
  if (text.length > 4096) return { error: "Message is too long (max 4096 characters)." };
  try {
    await sendToLead(lead, lead.brand, { type: "text", text }, { sentByUserId: user.id });
  } catch (e) {
    return { error: e instanceof SendBlockedError ? e.message : `Could not send: ${(e as Error).message}` };
  }
  // A person replied, so the bot steps back for this lead.
  await db.lead.update({
    where: { id: lead.id },
    data: { botPaused: true, status: lead.status === "NEW" ? "CONTACTED" : lead.status },
  });
  done(lead.id);
  return { ok: "Sent." };
}

/** English version of the agent's draft (the 🌐 button in the reply box). Sends nothing. */
export async function translateReply(leadId: string, text: string): Promise<{ text?: string; error?: string }> {
  await loadLead(leadId);
  try {
    return { text: await translateToEnglish(String(text ?? "")) };
  } catch (e) {
    if (e instanceof TranslateError) return { error: e.message };
    console.error("[translate]", e);
    return { error: "Translation failed. Please try again." };
  }
}

/**
 * Sends a photo, video, audio file, document or voice note (form fields: file, caption, voice=1).
 * Voice recordings from the browser are converted to WhatsApp's voice-note format first.
 */
export async function sendMedia(leadId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const { user, lead } = await loadLead(leadId);
  const file = form.get("file");
  const caption = String(form.get("caption") ?? "").trim();
  const voice = form.get("voice") === "1";
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file first." };
  if (lead.optedOut) return { error: "This lead has opted out." };
  if (!isWindowOpen(lead.lastInboundAt)) return { error: "The 24-hour window is closed. Only approved templates can be sent." };
  if (caption.length > 1024) return { error: "Caption is too long (max 1024 characters)." };
  const problem = caption ? complianceProblem(caption) : null;
  if (problem) return { error: `This caption can't be sent: it ${problem}.` };

  let data: Buffer = Buffer.from(await file.arrayBuffer());
  let mimeType = (file.type || "application/octet-stream").split(";")[0].trim().toLowerCase();
  let fileName = (file.name || "file").replace(/[\\/\r\n"]/g, "_").slice(0, 120);
  if (voice) {
    if (data.length > SEND_LIMIT.audio) return { error: "That recording is too long." };
    try {
      data = await toVoiceNote(data);
    } catch (e) {
      return { error: (e as Error).message };
    }
    mimeType = "audio/ogg";
    fileName = "voice-message.ogg";
  }
  const kind = sendKindFor(mimeType);
  if (!kind) return { error: "WhatsApp can't send this type of file. Use JPG/PNG photos, MP4 videos, MP3/OGG audio, or PDF/Word/Excel/PowerPoint documents." };
  if (data.length > SEND_LIMIT[kind]) {
    return { error: `This ${kind} is ${formatSize(data.length)}. The limit is ${formatSize(SEND_LIMIT[kind])}.` };
  }

  const media = await db.mediaFile.create({
    data: { leadId: lead.id, kind, mimeType, fileName, size: data.length, voice, data: new Uint8Array(data) },
    select: { id: true },
  });
  try {
    if (!lead.brand.waPhoneNumberId) throw new SendBlockedError(`Brand ${lead.brand.name} has no WhatsApp phone number ID.`);
    const waMediaId = await uploadWhatsAppMedia(lead.brand.waPhoneNumberId, { data, mimeType, fileName });
    await db.mediaFile.update({ where: { id: media.id }, data: { waMediaId } });
    await sendToLead(
      lead,
      lead.brand,
      { type: "media", kind, mediaId: waMediaId, filename: kind === "document" ? fileName : undefined, caption: caption || undefined },
      { sentByUserId: user.id, mediaFileId: media.id },
    );
  } catch (e) {
    // If the message was never recorded, don't keep an orphan file around.
    if (!(await db.message.findUnique({ where: { mediaId: media.id }, select: { id: true } }))) {
      await db.mediaFile.delete({ where: { id: media.id } });
    }
    return { error: e instanceof SendBlockedError ? e.message : `Could not send: ${(e as Error).message}` };
  }
  await db.lead.update({
    where: { id: lead.id },
    data: { botPaused: true, status: lead.status === "NEW" ? "CONTACTED" : lead.status },
  });
  done(lead.id);
  return { ok: voice ? "Voice message sent." : "Sent." };
}

/**
 * Moves the chat to one of the team's own WhatsApp numbers (not connected to the CRM).
 * `target` is "<number id>:<user id>": the same number can belong to several people, and the lead goes to the chosen one.
 * Agents can only use the numbers given to them; admins can use anyone's.
 */
export async function transferChat(leadId: string, target: string): Promise<ActionState> {
  const { user, lead } = await loadLead(leadId);
  const [numberId = "", userId = ""] = String(target).split(":");
  const n = await db.userTransferNumber.findFirst({
    where: { numberId, userId, user: { active: true }, ...(user.role === "ADMIN" ? {} : { AND: { userId: user.id } }) },
    include: { user: { select: { name: true } }, number: true },
  });
  if (!n) return { error: "Choose one of your transfer numbers." };
  const r = await transferLead(lead.id, {
    toNumber: n.number.number,
    byUserId: user.id,
    ownerId: n.userId,
    auto: false,
    reason: n.userId === user.id ? `Transferred by ${user.name}` : `Transferred by ${user.name} to ${n.user.name}`,
  });
  if (!r.ok) return { error: r.error };
  if (user.role === "AGENT") await autoAdvance(user.id, lead.id); // Auto queue mode: next lead comes in
  afterTransfer(lead.id);
  return { ok: r.note ? `Transferred. ${r.note}` : "Chat transferred. The client has been sent the new number." };
}
const afterTransfer = (leadId: string) => {
  revalidatePath(`/chats/${leadId}`);
  revalidatePath("/transfers");
};

export async function sendTemplate(leadId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const { user, lead } = await loadLead(leadId);
  const tpl = await db.messageTemplate.findFirst({
    where: { id: String(form.get("templateId") ?? ""), active: true, OR: [{ brandId: null }, { brandId: lead.brandId }] },
  });
  if (!tpl) return { error: "Choose a template." };
  const params = Array.from({ length: tpl.paramCount }, (_, i) => String(form.get(`p${i + 1}`) ?? "").trim());
  if (params.some((p) => !p)) return { error: "Fill in every template field." };
  const preview = params.reduce((s, p, i) => s.replaceAll(`{{${i + 1}}}`, p), tpl.preview);
  try {
    await sendToLead(
      lead,
      lead.brand,
      { type: "template", name: tpl.name, language: tpl.language, bodyParams: params },
      { sentByUserId: user.id, previewBody: `[Template: ${tpl.name}] ${preview}` },
    );
  } catch (e) {
    return { error: e instanceof SendBlockedError ? e.message : `Could not send: ${(e as Error).message}` };
  }
  done(lead.id);
  return { ok: "Template sent." };
}

// ───────── data deletion (privacy request) ─────────

export async function deleteLeadData(leadId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  if (String(form.get("confirm")) !== "DELETE") return { error: 'Type DELETE to confirm.' };
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { brand: true } });
  if (!lead) return { error: "Lead not found." };
  // Raw webhook copies also hold the number and message text. Messages are matched on
  // sender + our number; delivery statuses on recipient.
  await db.$executeRaw`
    DELETE FROM "WebhookEvent"
    WHERE source = 'whatsapp'
      AND payload->>'phoneNumberId' = ${lead.brand.waPhoneNumberId ?? ""}
      AND (payload->>'from' = ${lead.waNumber} OR payload->'raw'->>'recipient_id' = ${lead.waNumber})`;
  // Removes the lead with its messages, notes, tasks and follow-ups (cascade),
  // plus the Instagram/Facebook touchpoints linked to it.
  await db.$transaction([
    db.touchpoint.deleteMany({ where: { leadId } }),
    db.lead.delete({ where: { id: leadId } }),
    // The audit entry deliberately contains no personal data.
    db.auditLog.create({ data: { actorId: admin.id, action: "lead.deleted_on_request", entity: "Lead", entityId: leadId } }),
  ]);
  redirect("/chats");
}
