import type { Brand } from "@prisma/client";
import { db } from "@/lib/db";
import { makeTextLookup, type TextLookup } from "@/lib/bot/texts";
import { describeOfficeHours, isWithinOfficeHours, parseOfficeHours } from "@/lib/office-hours";

export interface BrandRuntime {
  brand: Brand;
  t: TextLookup;
  withinOfficeHours: boolean;
  checklistUrl: string | null;
}

/** Loads a brand's wording (brand overrides > global overrides > built-in defaults) and status. */
export async function loadBrandRuntime(brand: Brand, locale = "en", now = new Date()): Promise<BrandRuntime> {
  const rows = await db.botText.findMany({
    where: { locale, OR: [{ brandId: null }, { brandId: brand.id }] },
  });
  const overrides: Record<string, string> = {};
  for (const r of rows.filter((r) => r.brandId === null)) overrides[r.key] = r.body;
  for (const r of rows.filter((r) => r.brandId === brand.id)) overrides[r.key] = r.body;

  const hours = parseOfficeHours(brand.officeHours);
  return {
    brand,
    t: makeTextLookup(overrides, { brand: brand.name, hours: describeOfficeHours(hours) || "closed" }),
    withinOfficeHours: isWithinOfficeHours(hours, now, brand.timezone),
    checklistUrl: brand.checklistFileName ? checklistUrl(brand.slug) : null,
  };
}

export function checklistUrl(slug: string): string {
  const base = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}/api/files/checklist/${encodeURIComponent(slug)}`;
}

/** wa.me link with prefilled text, used in IG/FB replies (Phase 3) and on the brand page. */
export function waLink(brand: Pick<Brand, "waDisplayNumber">, prefill: string): string | null {
  if (!brand.waDisplayNumber) return null;
  return `https://wa.me/${brand.waDisplayNumber.replace(/\D/g, "")}?text=${encodeURIComponent(prefill)}`;
}
