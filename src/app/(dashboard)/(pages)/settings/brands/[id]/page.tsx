import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { requireAdmin } from "@/lib/auth";
import { checklistUrl, waLink } from "@/lib/brands";
import { db } from "@/lib/db";
import { DAYS, parseOfficeHours } from "@/lib/office-hours";
import { updateBrand } from "../../actions";

export const metadata = { title: "Brand settings · Visa Leads CRM" };

export default async function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const brand = await db.brand.findUnique({ where: { id } });
  if (!brand) notFound();
  const hours = parseOfficeHours(brand.officeHours);
  const tokenSet = brand.pageTokenEnvKey ? !!process.env[brand.pageTokenEnvKey] : false;
  const link = waLink(brand, "Hi, I'd like to know about US visas");

  return (
    <div className="space-y-4">
      <Link href="/settings/brands" className="text-sm text-sky-700 hover:underline">← Brands</Link>
      <h1 className="text-2xl font-semibold">{brand.name}</h1>

      <section className="card">
        <h2 className="mb-3 font-semibold">Brand settings</h2>
        <ActionForm action={updateBrand.bind(null, brand.id)} submitLabel="Save brand">
          <div className="grid gap-3 md:grid-cols-2">
            <label><span className="label">Name</span><input name="name" defaultValue={brand.name} className="input" /></label>
            <label className="flex items-center gap-2 pt-5 text-sm">
              <input type="checkbox" name="active" defaultChecked={brand.active} /> Active (bot replies for this brand)
            </label>
            <label>
              <span className="label">WhatsApp phone number ID (from Meta)</span>
              <input name="waPhoneNumberId" defaultValue={brand.waPhoneNumberId ?? ""} className="input font-mono" />
            </label>
            <label>
              <span className="label">WhatsApp number (digits with country code)</span>
              <input name="waDisplayNumber" defaultValue={brand.waDisplayNumber ?? ""} className="input font-mono" placeholder="923001234567" />
            </label>
            <label>
              <span className="label">Facebook Page ID (Phase 3)</span>
              <input name="fbPageId" defaultValue={brand.fbPageId ?? ""} className="input font-mono" />
            </label>
            <label>
              <span className="label">Instagram account ID (Phase 3)</span>
              <input name="igAccountId" defaultValue={brand.igAccountId ?? ""} className="input font-mono" />
            </label>
            <label>
              <span className="label">Page token: .env variable name (Phase 3)</span>
              <input name="pageTokenEnvKey" defaultValue={brand.pageTokenEnvKey ?? ""} className="input font-mono" placeholder="META_PAGE_TOKEN_BRAND" />
              <span className="text-xs text-slate-500">{brand.pageTokenEnvKey ? (tokenSet ? "✅ set in .env" : "⚠️ not set in .env") : ""}</span>
            </label>
            <label>
              <span className="label">Checklist PDF {brand.checklistFileName && `(current: ${brand.checklistFileName})`}</span>
              <input type="file" name="checklist" accept="application/pdf" className="input" />
              {brand.checklistFileName && (
                <a href={checklistUrl(brand.slug)} target="_blank" className="text-xs text-sky-700 hover:underline">View current PDF</a>
              )}
            </label>
          </div>

          <fieldset className="grid gap-2 md:grid-cols-4">
            <legend className="label">Office hours, Pakistan time (e.g. 10:00-19:00, empty = closed)</legend>
            {DAYS.map((d) => (
              <label key={d} className="flex items-center gap-2 text-sm">
                <span className="w-10 capitalize">{d}</span>
                <input name={`hours_${d}`} defaultValue={hours[d].map(([a, b]) => `${a}-${b}`).join(", ")} className="input" />
              </label>
            ))}
          </fieldset>

          <div className="grid gap-3 md:grid-cols-2">
            <label>
              <span className="label">Comment keywords (Phase 3, comma separated)</span>
              <input name="commentKeywords" defaultValue={brand.commentKeywords.join(", ")} className="input" />
            </label>
            <label>
              <span className="label">Public comment replies (Phase 3, one per line, rotated)</span>
              <textarea name="publicReplyVariants" rows={4} defaultValue={brand.publicReplyVariants.join("\n")} className="input" />
            </label>
          </div>
          {link && (
            <p className="text-sm text-slate-600">
              WhatsApp link for ads/bio: <a className="break-all text-sky-700 hover:underline" href={link} target="_blank">{link}</a>
            </p>
          )}
        </ActionForm>
      </section>

      <section className="card flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Bot questions, ready answers and messages</h2>
          <p className="text-sm text-slate-500">Edit what the bot asks and says for this brand, and try it out.</p>
        </div>
        <Link className="btn-primary" href={`/settings/bot?brand=${brand.id}`}>Open bot settings</Link>
      </section>
    </div>
  );
}
