import Link from "next/link";
import { WhatsAppCallButton } from "@/components/whatsapp-call-button";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/labels";
import { buildCallSummary, formatNumber } from "@/lib/leads/summary";
import { completeTask } from "../../lead-actions";

export const metadata = { title: "Tasks · Visa Leads CRM" };

export default async function TasksPage() {
  const user = await requireUser();
  const tasks = await db.task.findMany({
    where: {
      completedAt: null,
      ...(user.role === "ADMIN"
        ? {}
        : { OR: [{ assignedToId: user.id }, { assignedToId: null, lead: { brandId: { in: user.brandIds } } }] }),
    },
    include: {
      lead: {
        include: {
          brand: { select: { name: true, waDisplayNumber: true } },
          messages: { where: { direction: "INBOUND" }, orderBy: { createdAt: "desc" }, take: 3 },
          notes: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
      assignedTo: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Open tasks</h1>
      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Task</th>
              <th className="th">Lead</th>
              <th className="th">Brand</th>
              <th className="th">Assigned to</th>
              <th className="th">Created</th>
              <th className="th"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tasks.map((t) => {
              const l = t.lead;
              const summary = buildCallSummary({
                name: l.name,
                profileName: l.profileName,
                waNumber: l.waNumber,
                brandName: l.brand.name,
                brandNumber: l.brand.waDisplayNumber,
                status: l.status,
                visaType: l.visaType,
                timeline: l.timeline,
                city: l.city,
                answers: (l.answers ?? {}) as Record<string, string>,
                callTime: t.preferredSlot,
                messages: [...l.messages].reverse(),
                lastNote: l.notes[0]?.body,
              });
              return (
                <tr key={t.id} data-testid="task-row">
                  <td className="td">
                    {t.type === "CONSULTATION_CALLBACK" ? "📞 Consultation call" : "✋ Wants a person"}
                    {t.preferredSlot && <span className="text-slate-500"> · {t.preferredSlot}</span>}
                  </td>
                  <td className="td">
                    <Link href={`/chats/${l.id}`} className="text-sky-700 hover:underline">
                      {l.name ?? l.profileName ?? formatNumber(l.waNumber)}
                    </Link>
                    <div className="text-xs text-slate-400">{formatNumber(l.waNumber)}</div>
                  </td>
                  <td className="td">{l.brand.name}</td>
                  <td className="td">{t.assignedTo?.name ?? <span className="text-slate-400">Not taken yet</span>}</td>
                  <td className="td whitespace-nowrap">{fmtDateTime(t.createdAt)}</td>
                  <td className="td">
                    <div className="flex items-center justify-end gap-2">
                      {!l.optedOut && <WhatsAppCallButton leadId={l.id} phone={l.waNumber} summary={summary} callFrom={l.brand.waDisplayNumber ? `${l.brand.name} · ${formatNumber(l.brand.waDisplayNumber)}` : null} compact />}
                      <form action={completeTask.bind(null, l.id, t.id)}>
                        <button className="btn btn-sm" type="submit">Mark done</button>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
            {tasks.length === 0 && (
              <tr><td colSpan={6} className="td py-10 text-center text-slate-400">No open tasks 🎉</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
