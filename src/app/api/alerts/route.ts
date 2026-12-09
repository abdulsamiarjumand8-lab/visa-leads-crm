// Chats whose 24-hour window closes within 2 hours, for the warning banner above the chat list.
// Agents see the chats they are handling (their queue or their leads); admins see all.
import { NextResponse } from "next/server";
import { currentUser, leadScope } from "@/lib/auth";
import { db } from "@/lib/db";
import { closingSoonWhere } from "@/lib/leads/window-warnings";
import { windowClosesAt } from "@/lib/leads/window";

export const dynamic = "force-dynamic";

export type WindowAlert = { id: string; name: string; brand: string; closesAt: string };

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const mine =
    user.role === "ADMIN"
      ? {}
      : { OR: [{ assignedAgentId: user.id }, { queueItems: { some: { userId: user.id, doneAt: null, releasedAt: null } } }] };
  const leads = await db.lead.findMany({
    where: { AND: [closingSoonWhere(), leadScope(user), mine] },
    orderBy: { lastInboundAt: "asc" },
    take: 50,
    select: { id: true, name: true, profileName: true, waNumber: true, lastInboundAt: true, brand: { select: { name: true } } },
  });
  const items: WindowAlert[] = leads.map((l) => ({
    id: l.id,
    name: l.name ?? l.profileName ?? `+${l.waNumber}`,
    brand: l.brand.name,
    closesAt: windowClosesAt(l.lastInboundAt)!.toISOString(),
  }));
  return NextResponse.json({ items });
}
