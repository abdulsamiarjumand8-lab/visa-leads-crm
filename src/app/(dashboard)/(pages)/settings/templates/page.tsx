import { ActionForm } from "@/components/action-form";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { createTemplate, toggleTemplate } from "../actions";

export const metadata = { title: "Templates · Visa Leads CRM" };

export default async function TemplatesPage() {
  await requireAdmin();
  const [templates, brands] = await Promise.all([
    db.messageTemplate.findMany({ orderBy: { name: "asc" }, include: { brand: { select: { name: true } } } }),
    db.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">WhatsApp templates</h1>
      <p className="text-sm text-slate-500">
        Templates are the only messages allowed after the 24-hour window closes. Create and get them approved in Meta
        (WhatsApp Manager → Message templates) first, then add them here with exactly the same name and language.
      </p>
      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Name</th><th className="th">Lang</th><th className="th">Category</th>
              <th className="th">Brand</th><th className="th">Text</th><th className="th"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {templates.map((t) => (
              <tr key={t.id} className={t.active ? "" : "opacity-50"}>
                <td className="td font-mono text-xs">{t.name}</td>
                <td className="td">{t.language}</td>
                <td className="td">{t.category}</td>
                <td className="td">{t.brand?.name ?? "All brands"}</td>
                <td className="td max-w-md">{t.preview}</td>
                <td className="td">
                  <form action={toggleTemplate.bind(null, t.id, !t.active)}>
                    <button className="btn btn-sm" type="submit">{t.active ? "Disable" : "Enable"}</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="card max-w-2xl">
        <h2 className="mb-2 font-semibold">Add an approved template</h2>
        <ActionForm action={createTemplate} submitLabel="Add template" resetOnSuccess>
          <div className="grid gap-2 md:grid-cols-3">
            <input name="name" className="input font-mono" placeholder="template_name" aria-label="Template name" />
            <input name="language" defaultValue="en" className="input" aria-label="Language code" />
            <select name="category" className="input" aria-label="Category">
              <option value="MARKETING">Marketing</option>
              <option value="UTILITY">Utility</option>
            </select>
          </div>
          <select name="brandId" className="input" aria-label="Brand">
            <option value="">All brands</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <textarea name="preview" rows={3} className="input" placeholder="Body text exactly as approved, with {{1}}, {{2}} placeholders" aria-label="Body text" />
        </ActionForm>
      </section>
    </div>
  );
}
