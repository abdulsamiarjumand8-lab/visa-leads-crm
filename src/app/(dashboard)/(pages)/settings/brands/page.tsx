import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { createBrand } from "../actions";

export const metadata = { title: "Brands · Visa Leads CRM" };

export default async function BrandsPage() {
  await requireAdmin();
  const brands = await db.brand.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { leads: true } } },
  });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Brands</h1>
      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Brand</th>
              <th className="th">WhatsApp number</th>
              <th className="th">Phone number ID</th>
              <th className="th">Checklist</th>
              <th className="th">Leads</th>
              <th className="th">Active</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {brands.map((b) => (
              <tr key={b.id}>
                <td className="td">
                  <Link href={`/settings/brands/${b.id}`} className="font-medium text-sky-700 hover:underline">{b.name}</Link>
                </td>
                <td className="td">{b.waDisplayNumber ? `+${b.waDisplayNumber}` : "—"}</td>
                <td className="td font-mono text-xs">{b.waPhoneNumberId ?? "—"}</td>
                <td className="td">{b.checklistFileName ? "✅" : "⚠️ missing"}</td>
                <td className="td">{b._count.leads}</td>
                <td className="td">{b.active ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="card max-w-xl">
        <h2 className="mb-2 font-semibold">Add a brand</h2>
        <ActionForm action={createBrand} submitLabel="Create brand">
          <input name="name" className="input" placeholder="Brand name, e.g. Skyline Visas" aria-label="Brand name" />
          <input name="slug" className="input" placeholder="Short id, e.g. skyline (lowercase, no spaces)" aria-label="Short id" />
        </ActionForm>
      </section>
    </div>
  );
}
