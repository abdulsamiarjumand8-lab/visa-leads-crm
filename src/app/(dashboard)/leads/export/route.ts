// CSV export of the leads matching the current filters (respects role access).
import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { CHANNEL_LABEL, STATUS_LABEL, TIMELINE_LABEL, VISA_LABEL, fmtDateTime } from "@/lib/labels";
import { filtersToWhere, parseFilters } from "@/lib/leads/filters";

export const runtime = "nodejs";

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  // Stop spreadsheet apps from running formulas found in lead-supplied text
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  const f = parseFilters(Object.fromEntries(req.nextUrl.searchParams));
  const leads = await db.lead.findMany({
    where: filtersToWhere(user, f),
    include: { brand: { select: { name: true } }, assignedAgent: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 50_000,
  });

  const header = [
    "Lead ID", "Brand", "Name", "WhatsApp profile name", "WhatsApp number", "City", "Visa type", "Travel timeline",
    "Status", "Source", "Source detail", "Campaign ref", "Assigned agent", "Tags", "Created (PKT)",
    "Last message (PKT)", "Next follow-up (PKT)", "Opted out", "Consent (PKT)",
  ];
  const rows = leads.map((l) => [
    l.id, l.brand.name, l.name, l.profileName, `+${l.waNumber}`, l.city,
    l.visaType ? VISA_LABEL[l.visaType] : "", l.timeline ? TIMELINE_LABEL[l.timeline] : "",
    STATUS_LABEL[l.status], CHANNEL_LABEL[l.sourceChannel], l.sourceDetail, l.campaignRef,
    l.assignedAgent?.name, l.tags.join("; "), fmtDateTime(l.createdAt), fmtDateTime(l.lastMessageAt),
    fmtDateTime(l.nextFollowUpAt), l.optedOut ? "Yes" : "No", fmtDateTime(l.consentAt),
  ]);
  const csv = "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");

  await db.auditLog.create({
    data: { actorId: user.id, action: "leads.exported", entity: "Lead", meta: { count: leads.length } },
  });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-${date}.csv"`,
    },
  });
}
