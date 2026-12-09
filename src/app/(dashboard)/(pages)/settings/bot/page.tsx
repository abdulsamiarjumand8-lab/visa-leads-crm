import { requireAdmin } from "@/lib/auth";
import { loadFullScript, loadReadyAnswers } from "@/lib/bot/load-script";
import { db } from "@/lib/db";
import { describeOfficeHours, parseOfficeHours } from "@/lib/office-hours";
import { BotEditor } from "./bot-editor";

export const metadata = { title: "Bot · Visa Leads CRM" };

export default async function BotPage({ searchParams }: { searchParams: Promise<{ brand?: string; locale?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const brands = await db.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  if (brands.length === 0) return <p className="text-slate-500">Add a brand first (Brands page).</p>;
  const brandId = brands.some((b) => b.id === sp.brand) ? sp.brand! : brands[0].id;
  const locale = sp.locale === "ur-Latn" ? "ur-Latn" : "en";

  const [brand, script, ready, texts] = await Promise.all([
    db.brand.findUniqueOrThrow({ where: { id: brandId }, select: { id: true, name: true, botEnabled: true, checklistFileName: true, officeHours: true } }),
    loadFullScript(brandId),
    loadReadyAnswers(brandId),
    db.botText.findMany({ where: { brandId, locale } }),
  ]);

  return (
    <BotEditor
      key={`${brandId}-${locale}`}
      brands={brands}
      brand={{
        id: brand.id,
        name: brand.name,
        botEnabled: brand.botEnabled,
        hasChecklist: !!brand.checklistFileName,
        hours: describeOfficeHours(parseOfficeHours(brand.officeHours)),
      }}
      locale={locale}
      initialScript={script.steps}
      scriptIsDefault={script.isDefault}
      initialReady={ready.answers}
      initialTexts={Object.fromEntries(texts.map((t) => [t.key, t.body]))}
    />
  );
}
