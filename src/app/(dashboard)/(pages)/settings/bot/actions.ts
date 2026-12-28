"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { complianceProblem } from "@/lib/bot/compliance";
import { LIMITS, type ScriptStep } from "@/lib/bot/script";
import { DEFAULT_TEXTS } from "@/lib/bot/texts";
import { db } from "@/lib/db";

export type SaveResult = { error?: string; ok?: string };

const audit = (actorId: string, action: string, brandId: string, meta?: object) =>
  db.auditLog.create({ data: { actorId, action, entity: "Brand", entityId: brandId, meta } });

const StepSchema = z.object({
  key: z.string().regex(/^[a-z0-9]{1,20}$/),
  type: z.enum(["QUESTION", "CHECKLIST", "BOOKING", "DOCUMENTS"]),
  label: z.string().trim().min(1, "Every step needs a short name.").max(40, "Step names can be at most 40 characters."),
  question: z.string().trim().min(1, "Every step needs a message.").max(LIMITS.questionChars),
  answerType: z.enum(["BUTTONS", "FREE_TEXT"]),
  options: z.array(z.string().trim().min(1).max(LIMITS.rowChars)).max(LIMITS.listRows - 1),
  saveTo: z.enum(["name", "city", "visaType", "timeline", "custom"]),
  enabled: z.boolean(),
  minFiles: z.number().int().min(1).max(20).optional(),
  autoTransfer: z.boolean().optional(),
});

function checkScript(steps: ScriptStep[]): string | null {
  if (steps.length === 0 || steps.length > 30) return "The script needs between 1 and 30 steps.";
  if (new Set(steps.map((s) => s.key)).size !== steps.length) return "Two steps have the same id. Reload the page and try again.";
  const labels = steps.map((s) => s.label.trim().toLowerCase());
  if (new Set(labels).size !== labels.length) return "Two steps have the same name. Give each step a different name.";
  if (steps.filter((s) => s.type === "CHECKLIST").length > 1) return "Only one checklist step is allowed.";
  if (steps.filter((s) => s.type === "BOOKING").length > 1) return "Only one consultation step is allowed.";
  if (steps.filter((s) => s.type === "DOCUMENTS").length > 1) return "Only one documents step is allowed.";

  const usedFields = new Set<string>();
  for (const s of steps) {
    const where = `“${s.label}”`;
    if (s.type === "QUESTION" && s.answerType === "BUTTONS") {
      if (s.options.length === 0) return `${where} uses buttons but has no options.`;
      if (s.options.length <= LIMITS.buttons && s.options.some((o) => o.length > LIMITS.buttonChars)) {
        return `${where}: with 3 or fewer options, each option can be at most ${LIMITS.buttonChars} characters (WhatsApp limit).`;
      }
    }
    if (s.type === "BOOKING" && s.options.length === 0) return `${where} needs at least one call time.`;
    if (s.type === "DOCUMENTS" && !s.options.some((o) => o === "photos" || o === "files")) {
      return `${where}: tick at least one kind of file to count (photos or PDF / Word files).`;
    }
    if (s.type === "QUESTION" && s.enabled && s.saveTo !== "custom") {
      if (usedFields.has(s.saveTo)) return `Two questions save to the same field (${s.saveTo}). Change one of them to “Extra answer”.`;
      usedFields.add(s.saveTo);
    }
    for (const text of [s.label, s.question, ...(s.type === "DOCUMENTS" ? [] : s.options)]) {
      const problem = complianceProblem(text);
      if (problem) return `${where} can't be saved: it ${problem}. The bot must never promise a visa.`;
    }
  }
  return null;
}

export async function saveBotScript(brandId: string, raw: unknown): Promise<SaveResult> {
  const admin = await requireAdmin();
  const parsed = z.array(StepSchema).safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Some steps are incomplete." };
  const steps = parsed.data as ScriptStep[];
  const problem = checkScript(steps);
  if (problem) return { error: problem };

  await db.$transaction([
    db.botStep.deleteMany({ where: { brandId } }),
    db.botStep.createMany({
      data: steps.map((s, i) => ({
        brandId,
        key: s.key,
        position: i,
        type: s.type,
        label: s.label.trim(),
        question: s.question.trim(),
        answerType: s.type === "QUESTION" ? s.answerType : s.type === "BOOKING" ? "BUTTONS" : "FREE_TEXT",
        minFiles: s.type === "DOCUMENTS" ? (s.minFiles ?? 1) : 1,
        autoTransfer: s.type === "DOCUMENTS" ? s.autoTransfer !== false : true,
        // Checklists have no options; free-text questions don't keep stale button options
        options:
          s.type === "CHECKLIST" || (s.type === "QUESTION" && s.answerType === "FREE_TEXT")
            ? []
            : s.type === "DOCUMENTS"
              ? s.options.filter((o) => o === "photos" || o === "files")
              : s.options,
        saveTo: s.type === "QUESTION" ? s.saveTo : "custom",
        enabled: s.enabled,
      })),
    }),
  ]);
  await audit(admin.id, "bot.script_saved", brandId, { steps: steps.length });
  revalidatePath("/settings/bot");
  return { ok: "Script saved. New messages use it straight away." };
}

const ReadySchema = z.array(
  z.object({
    keywords: z.array(z.string().trim().min(1).max(40)).min(1, "Every ready answer needs at least one keyword.").max(20),
    answer: z.string().trim().min(1, "Every ready answer needs a reply.").max(LIMITS.questionChars),
    enabled: z.boolean(),
  }),
).max(50);

export async function saveReadyAnswers(brandId: string, raw: unknown): Promise<SaveResult> {
  const admin = await requireAdmin();
  const parsed = ReadySchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Some ready answers are incomplete." };
  for (const r of parsed.data) {
    const problem = complianceProblem(r.answer);
    if (problem) return { error: `The answer for “${r.keywords[0]}” can't be saved: it ${problem}.` };
  }
  await db.$transaction([
    db.botFaq.deleteMany({ where: { brandId } }),
    db.botFaq.createMany({
      data: parsed.data.map((r, i) => ({ brandId, position: i, keywords: r.keywords.map((k) => k.toLowerCase()), answer: r.answer, enabled: r.enabled })),
    }),
    db.appSetting.upsert({
      where: { key: `readyAnswersSaved:${brandId}` },
      update: { value: true },
      create: { key: `readyAnswersSaved:${brandId}`, value: true },
    }),
  ]);
  await audit(admin.id, "bot.ready_answers_saved", brandId, { count: parsed.data.length });
  revalidatePath("/settings/bot");
  return { ok: "Ready answers saved." };
}

export async function saveBotMessages(brandId: string, locale: string, raw: Record<string, string>): Promise<SaveResult> {
  const admin = await requireAdmin();
  if (!/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(locale)) return { error: "Invalid language code." };
  for (const key of Object.keys(DEFAULT_TEXTS) as (keyof typeof DEFAULT_TEXTS)[]) {
    const body = String(raw[key] ?? "").trim();
    if (key.startsWith("btn_") || key === "list_button") {
      if (body.length > LIMITS.buttonChars) return { error: `“${key}” can be at most ${LIMITS.buttonChars} characters (WhatsApp limit).` };
    }
    const problem = body ? complianceProblem(body) : null;
    if (problem) return { error: `The “${key.replace(/_/g, " ")}” message can't be saved: it ${problem}.` };
  }
  for (const key of Object.keys(DEFAULT_TEXTS) as (keyof typeof DEFAULT_TEXTS)[]) {
    const body = String(raw[key] ?? "").trim();
    // An empty box means "use the standard text", except the English disclaimer: empty = send none
    const noDisclaimer = key === "disclaimer" && locale === "en" && !body;
    if ((!body && !noDisclaimer) || (locale === "en" && body === DEFAULT_TEXTS[key])) {
      await db.botText.deleteMany({ where: { brandId, locale, key } });
    } else {
      await db.botText.upsert({
        where: { brandId_locale_key: { brandId, locale, key } },
        update: { body },
        create: { brandId, locale, key, body },
      });
    }
  }
  await audit(admin.id, "bot.messages_saved", brandId, { locale });
  revalidatePath("/settings/bot");
  return { ok: "Messages saved." };
}

export async function setBotEnabled(brandId: string, enabled: boolean): Promise<SaveResult> {
  const admin = await requireAdmin();
  await db.brand.update({ where: { id: brandId }, data: { botEnabled: enabled } });
  await audit(admin.id, enabled ? "bot.enabled" : "bot.disabled", brandId);
  revalidatePath("/settings/bot");
  return { ok: enabled ? "Bot switched on." : "Bot switched off. Your team will reply by hand." };
}
