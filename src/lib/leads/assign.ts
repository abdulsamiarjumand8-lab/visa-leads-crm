import { db } from "@/lib/db";

/**
 * Round-robin: picks the active agent on this brand who was assigned a lead least recently.
 * Returns null if the brand has no agents (admins then see the lead as unassigned).
 */
export async function pickAgentForBrand(brandId: string): Promise<string | null> {
  const agents = await db.user.findMany({
    where: { active: true, role: "AGENT", brands: { some: { brandId } } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  if (agents.length === 0) return null;

  let best: { id: string; last: number } | null = null;
  for (const a of agents) {
    const last = await db.lead.findFirst({
      where: { assignedAgentId: a.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const ts = last?.createdAt.getTime() ?? 0;
    if (!best || ts < best.last) best = { id: a.id, last: ts };
  }
  return best!.id;
}
