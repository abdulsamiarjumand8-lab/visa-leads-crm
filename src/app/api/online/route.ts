// POST: "I have the CRM open" (sent once a minute by every open page).
// GET (admin): who is online now, for the Team page.
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { shareWaiting } from "@/lib/leads/queue";
import { onlineSince } from "@/lib/online";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await db.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
  // Queue switched off: leads that arrived while nobody was online are handed out now
  if (user.role === "AGENT") await shareWaiting();
  return NextResponse.json({ ok: true });
}

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Admins only" }, { status: 403 });
  const online = await db.user.findMany({ where: { active: true, lastSeenAt: { gt: onlineSince() } }, select: { id: true } });
  return NextResponse.json({ ids: online.map((u) => u.id) });
}
