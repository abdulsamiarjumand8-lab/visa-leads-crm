import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/labels";
import { formatNumber } from "@/lib/leads/summary";
import { startOfTodayPkt } from "@/lib/leads/queue";

export const metadata = { title: "Transfers · Visa Leads CRM" };

/**
 * Every chat moved to a team WhatsApp number. Members see the chats moved to their numbers
 * (or by them); admins see everything and can filter by member and type.
 */
export default async function TransfersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const isAdmin = user.role === "ADMIN";
  const type = sp.type === "auto" || sp.type === "manual" ? sp.type : "";
  const member = isAdmin ? (sp.member ?? "") : "";

  const where: Prisma.ChatTransferWhereInput = {
    ...(isAdmin ? {} : { OR: [{ ownerId: user.id }, { byUserId: user.id }] }),
    ...(type === "auto" ? { auto: true } : type === "manual" ? { auto: false } : {}),
    ...(member ? { ownerId: member } : {}),
  };
  const [rows, members, today] = await Promise.all([
    db.chatTransfer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 500,
      include: {
        lead: { select: { id: true, name: true, profileName: true, waNumber: true, brand: { select: { name: true } } } },
        byUser: { select: { name: true } },
        owner: { select: { name: true } },
      },
    }),
    isAdmin ? db.user.findMany({ where: { transfersOwned: { some: {} } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    db.chatTransfer.count({ where: { ...where, createdAt: { gte: startOfTodayPkt() } } }),
  ]);
  const autoCount = rows.filter((r) => r.auto).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Transfers</h1>
          <p className="text-sm text-slate-500">
            {isAdmin ? "Every chat moved to a team WhatsApp number." : "Chats moved to your WhatsApp numbers."} Continue these chats in the WhatsApp app on that number.
          </p>
        </div>
        <form className="flex flex-wrap items-center gap-2" method="get">
          {isAdmin && (
            <select name="member" defaultValue={member} className="input w-44" aria-label="Member">
              <option value="">All members</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          )}
          <select name="type" defaultValue={type} className="input w-36" aria-label="Type">
            <option value="">Auto and manual</option>
            <option value="auto">Auto (bot)</option>
            <option value="manual">Manual</option>
          </select>
          <button className="btn" type="submit">Show</button>
        </form>
      </div>

      <div className="grid grid-cols-3 gap-3 md:max-w-xl">
        {[
          ["Shown", rows.length],
          ["Today", today],
          ["Auto (bot)", autoCount],
        ].map(([label, n]) => (
          <div key={label} className="card py-3">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="text-2xl font-semibold">{n}</div>
          </div>
        ))}
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-slate-200" data-testid="transfers-table">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">When</th>
              <th className="th">Client</th>
              <th className="th">Brand</th>
              <th className="th">Moved to</th>
              <th className="th">Type</th>
              <th className="th">Reason</th>
              <th className="th">Client told</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} data-testid="transfer-row">
                <td className="td whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td className="td">
                  <Link href={`/chats/${r.lead.id}`} className="text-sky-700 hover:underline">
                    {r.lead.name ?? r.lead.profileName ?? formatNumber(r.lead.waNumber)}
                  </Link>
                  <div className="text-xs text-slate-400">{formatNumber(r.lead.waNumber)}</div>
                </td>
                <td className="td">{r.lead.brand.name}</td>
                <td className="td whitespace-nowrap">
                  {formatNumber(r.toNumber)}
                  {r.owner && <div className="text-xs text-slate-400">{r.owner.name}</div>}
                </td>
                <td className="td">
                  {r.auto ? (
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800">Auto</span>
                  ) : (
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800">{r.byUser?.name ?? "Manual"}</span>
                  )}
                </td>
                <td className="td">{r.reason}</td>
                <td className="td">{r.clientTold ? "✓" : <span className="text-amber-700">No</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={7} className="td py-10 text-center text-slate-400">No transfers yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
