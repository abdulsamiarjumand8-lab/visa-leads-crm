// Loads a brand's bot script and ready answers from the database.
// A brand that hasn't saved its own script yet uses the default one.
import { db } from "@/lib/db";
import { DEFAULT_READY_ANSWERS, DEFAULT_SCRIPT, type ReadyAnswer, type ScriptStep } from "./script";

/** All steps (including switched-off ones), in order. Used by the Bot page editor. */
export async function loadFullScript(brandId: string): Promise<{ steps: ScriptStep[]; isDefault: boolean }> {
  const rows = await db.botStep.findMany({ where: { brandId }, orderBy: { position: "asc" } });
  if (rows.length === 0) return { steps: DEFAULT_SCRIPT, isDefault: true };
  return {
    isDefault: false,
    steps: rows.map((r) => ({
      key: r.key,
      type: r.type,
      label: r.label,
      question: r.question,
      answerType: r.answerType,
      options: r.options,
      saveTo: r.saveTo as ScriptStep["saveTo"],
      enabled: r.enabled,
      minFiles: r.minFiles,
      autoTransfer: r.autoTransfer,
    })),
  };
}

/** Only the switched-on steps, in order. Used by the bot. */
export async function loadScript(brandId: string): Promise<ScriptStep[]> {
  return (await loadFullScript(brandId)).steps.filter((s) => s.enabled);
}

export async function loadReadyAnswers(brandId: string): Promise<{ answers: ReadyAnswer[]; isDefault: boolean }> {
  const rows = await db.botFaq.findMany({ where: { brandId }, orderBy: { position: "asc" } });
  // A brand that never saved ready answers gets the defaults; one that deleted them all has none.
  const saved = await db.appSetting.findUnique({ where: { key: `readyAnswersSaved:${brandId}` } });
  if (rows.length === 0 && !saved) return { answers: DEFAULT_READY_ANSWERS, isDefault: true };
  return { isDefault: false, answers: rows.map((r) => ({ keywords: r.keywords, answer: r.answer, enabled: r.enabled })) };
}
