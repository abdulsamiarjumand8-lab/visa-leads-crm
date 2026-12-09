"use server";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { DAYS, DEFAULT_OFFICE_HOURS, type OfficeHours } from "@/lib/office-hours";
import { releaseUnfinished } from "@/lib/leads/queue";
import { SETTINGS, setSetting } from "@/lib/settings";

export type FormState = { error?: string; ok?: string };

const audit = (actorId: string, action: string, entity: string, entityId?: string, meta?: object) =>
  db.auditLog.create({ data: { actorId, action, entity, entityId, meta } });

const lines = (s: FormDataEntryValue | null) =>
  String(s ?? "").split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean);
const digitsOrNull = (s: FormDataEntryValue | null) => {
  const v = String(s ?? "").replace(/\D/g, "");
  return v || null;
};

// "10:00-19:00" or "10:00-13:00, 14:00-19:00" or "" (closed)
function parseDayHours(s: string): [string, string][] | null {
  if (!s.trim()) return [];
  const out: [string, string][] = [];
  for (const part of s.split(",")) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const a = `${m[1].padStart(2, "0")}:${m[2]}`;
    const b = `${m[3].padStart(2, "0")}:${m[4]}`;
    if (a >= b) return null;
    out.push([a, b]);
  }
  return out;
}

// ───────── brands ─────────

export async function createBrand(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const slug = String(form.get("slug") ?? "").trim().toLowerCase();
  if (!name || !/^[a-z0-9-]{2,30}$/.test(slug)) return { error: "Enter a name and a short id (lowercase letters, numbers, dashes)." };
  if (await db.brand.findUnique({ where: { slug } })) return { error: "That short id is already used." };
  const brand = await db.brand.create({ data: { name, slug, officeHours: DEFAULT_OFFICE_HOURS } });
  await audit(admin.id, "brand.created", "Brand", brand.id);
  redirect(`/settings/brands/${brand.id}`);
}

export async function updateBrand(brandId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const hours = {} as OfficeHours;
  for (const d of DAYS) {
    const parsed = parseDayHours(String(form.get(`hours_${d}`) ?? ""));
    if (!parsed) return { error: `Office hours for ${d} should look like 10:00-19:00 (or empty for closed).` };
    hours[d] = parsed;
  }
  const tokenKey = String(form.get("pageTokenEnvKey") ?? "").trim();
  if (tokenKey && !/^[A-Z][A-Z0-9_]{2,60}$/.test(tokenKey)) {
    return { error: "Page token env name must look like META_PAGE_TOKEN_BRANDNAME." };
  }

  const data = {
    name: String(form.get("name") ?? "").trim(),
    active: form.get("active") === "on",
    waPhoneNumberId: digitsOrNull(form.get("waPhoneNumberId")),
    waDisplayNumber: digitsOrNull(form.get("waDisplayNumber")),
    fbPageId: digitsOrNull(form.get("fbPageId")),
    igAccountId: digitsOrNull(form.get("igAccountId")),
    pageTokenEnvKey: tokenKey || null,
    officeHours: hours,
    commentKeywords: lines(form.get("commentKeywords")).map((k) => k.toLowerCase()),
    publicReplyVariants: String(form.get("publicReplyVariants") ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
  };
  if (!data.name) return { error: "Name is required." };

  const pdf = form.get("checklist");
  const file = pdf instanceof File && pdf.size > 0 ? pdf : null;
  if (file) {
    if (file.size > 10 * 1024 * 1024) return { error: "The checklist PDF must be under 10 MB." };
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return { error: "The checklist must be a PDF file." };
    Object.assign(data, { checklistFile: bytes, checklistFileName: file.name.replace(/[^\w.\- ]/g, "_") });
  }

  try {
    await db.brand.update({ where: { id: brandId }, data });
  } catch {
    return { error: "Another brand already uses one of these WhatsApp / Page / Instagram IDs." };
  }
  await audit(admin.id, "brand.updated", "Brand", brandId);
  revalidatePath(`/settings/brands/${brandId}`);
  return { ok: "Brand saved." };
}

// ───────── users ─────────

const UserSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(10, "Password must be at least 10 characters.").max(100),
  role: z.enum(["ADMIN", "AGENT"]),
});

export async function createUser(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const p = UserSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the fields." };
  if (await db.user.findUnique({ where: { email: p.data.email } })) return { error: "A user with this email already exists." };
  const brandIds = form.getAll("brandIds").map(String);
  const user = await db.user.create({
    data: {
      name: p.data.name,
      email: p.data.email,
      role: p.data.role,
      passwordHash: await bcrypt.hash(p.data.password, 10),
      brands: { create: brandIds.map((brandId) => ({ brandId })) },
    },
  });
  await audit(admin.id, "user.created", "User", user.id, { role: user.role });
  revalidatePath("/settings/users");
  return { ok: `User ${user.email} created.` };
}

export async function updateUser(userId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const role = form.get("role") === "ADMIN" ? "ADMIN" : "AGENT";
  const active = form.get("active") === "on";
  if (userId === admin.id && (!active || role !== "ADMIN")) return { error: "You can't remove your own admin access." };
  const brandIds = form.getAll("brandIds").map(String);
  const password = String(form.get("password") ?? "");
  if (password && password.length < 10) return { error: "New password must be at least 10 characters." };
  const alertEmail = String(form.get("alertEmail") ?? "").trim().toLowerCase();
  if (alertEmail && !z.string().email().safeParse(alertEmail).success) return { error: "Warning email doesn't look like an email address." };

  await db.$transaction([
    db.user.update({
      where: { id: userId },
      data: { role, active, alertEmail: alertEmail || null, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) },
    }),
    db.userBrand.deleteMany({ where: { userId } }),
    db.userBrand.createMany({ data: brandIds.map((brandId) => ({ userId, brandId })) }),
  ]);
  await audit(admin.id, "user.updated", "User", userId, { role, active, passwordReset: !!password });
  revalidatePath("/settings/users");
  return { ok: "Saved." };
}

// ───────── chat transfer ─────────

const TransferNumberSchema = z
  .string()
  .transform((v) => v.replace(/\D/g, "").replace(/^0(?=3\d{9}$)/, "92")) // 03xx… (Pakistan) → 923xx…
  .refine((v) => v.length >= 10 && v.length <= 15, "Enter the number with country code, e.g. 923001234567 or 0300 1234567.");

/** A team member's own WhatsApp number that chats can be moved to (not connected to the CRM). */
export async function addTransferNumber(userId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = TransferNumberSchema.safeParse(String(form.get("number") ?? ""));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const label = String(form.get("label") ?? "").trim().slice(0, 40) || null;
  const exists = await db.transferNumber.findUnique({ where: { userId_number: { userId, number: parsed.data } } });
  if (exists) {
    await db.transferNumber.update({ where: { id: exists.id }, data: { active: true, label: label ?? exists.label } });
  } else {
    await db.transferNumber.create({ data: { userId, number: parsed.data, label } });
  }
  await audit(admin.id, "user.transfer_number_added", "User", userId, { number: parsed.data });
  revalidatePath("/settings/users");
  return { ok: "Number added." };
}

export async function removeTransferNumber(id: string) {
  const admin = await requireAdmin();
  const n = await db.transferNumber.delete({ where: { id } });
  await audit(admin.id, "user.transfer_number_removed", "User", n.userId, { number: n.number });
  revalidatePath("/settings/users");
}

export async function updateTransferSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const raw = String(form.get("autoTransferNumber") ?? "").trim();
  let number = "";
  if (raw) {
    const parsed = TransferNumberSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    number = parsed.data;
  }
  const templateId = String(form.get("transferTemplateId") ?? "");
  if (templateId && !(await db.messageTemplate.findUnique({ where: { id: templateId } }))) return { error: "Choose a template from the list." };
  await setSetting("autoTransferNumber", number);
  await setSetting("transferTemplateId", templateId);
  await audit(admin.id, "settings.transfer_updated", "AppSetting", undefined, { autoTransferNumber: number, templateId });
  revalidatePath("/settings/users");
  return { ok: "Transfer settings saved." };
}

// ───────── agent queue settings ─────────

export async function updateQueueSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const size = Number(form.get("queueBatchSize"));
  const { min, max } = SETTINGS.queueBatchSize;
  if (!Number.isInteger(size) || size < min || size > max) return { error: `Batch size must be between ${min} and ${max}.` };
  const mode = form.get("newLeadAssignment") === "round_robin" ? "round_robin" : "queue";
  await setSetting("queueBatchSize", size);
  await setSetting("newLeadAssignment", mode);
  await audit(admin.id, "settings.queue_updated", "AppSetting", undefined, { size, mode });
  revalidatePath("/settings/users");
  return { ok: "Queue settings saved." };
}

export async function releaseAgentQueue(userId: string) {
  const admin = await requireAdmin();
  const { released } = await releaseUnfinished(new Date(), userId);
  await audit(admin.id, "queue.released_by_admin", "User", userId, { count: released });
  revalidatePath("/settings/users");
}

// ───────── templates ─────────

export async function createTemplate(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const language = String(form.get("language") ?? "en").trim();
  const preview = String(form.get("preview") ?? "").trim();
  const brandId = String(form.get("brandId") ?? "") || null;
  if (!/^[a-z0-9_]{1,512}$/.test(name)) return { error: "Template name: lowercase letters, numbers and _ only (exactly as in Meta)." };
  if (!preview) return { error: "Paste the template body text." };
  const nums = [...preview.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const paramCount = nums.length ? Math.max(...nums) : 0;
  const category = form.get("category") === "UTILITY" ? "UTILITY" : "MARKETING";
  const t = await db.messageTemplate.create({ data: { name, language, preview, paramCount, brandId, category } });
  await audit(admin.id, "template.created", "MessageTemplate", t.id);
  revalidatePath("/settings/templates");
  return { ok: "Template added." };
}

export async function toggleTemplate(id: string, active: boolean) {
  const admin = await requireAdmin();
  await db.messageTemplate.update({ where: { id }, data: { active } });
  await audit(admin.id, active ? "template.enabled" : "template.disabled", "MessageTemplate", id);
  revalidatePath("/settings/templates");
}
