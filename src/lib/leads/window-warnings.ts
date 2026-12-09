// Warnings before WhatsApp's 24-hour window closes: once the client's last message is 22 hours
// old, and again at 23 hours. The person handling the chat gets an email (their warning email
// from the Team page) and the CRM shows the chats with a countdown, so they can reply or transfer
// the chat in time. Run every minute by the worker.

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/notify";
import { WINDOW_MS } from "./window";

const H = 3_600_000;
export const WARN_AT_HOURS = [22, 23] as const;

/** Leads still open to a reply whose 24-hour window closes within the next 2 hours. */
export function closingSoonWhere(now = new Date()): Prisma.LeadWhereInput {
  return {
    lastInboundAt: { gt: new Date(now.getTime() - WINDOW_MS), lte: new Date(now.getTime() - WARN_AT_HOURS[0] * H) },
    optedOut: false,
    status: { notIn: ["CLIENT", "NOT_INTERESTED", "TRANSFERRED"] },
  };
}

/** Who should hear about a lead: whoever has it in their queue, else its agent, else the admins. */
async function handlersOf(lead: { id: string; assignedAgentId: string | null }) {
  const queued = await db.queueItem.findFirst({
    where: { leadId: lead.id, doneAt: null, releasedAt: null },
    select: { userId: true },
  });
  const userId = queued?.userId ?? lead.assignedAgentId;
  const user = userId ? await db.user.findFirst({ where: { id: userId, active: true } }) : null;
  if (user) return [user];
  return db.user.findMany({ where: { role: "ADMIN", active: true } });
}

export async function sendWindowWarnings(now = new Date()): Promise<{ warned: number }> {
  const leads = await db.lead.findMany({
    where: { ...closingSoonWhere(now), windowWarnLevel: { lt: WARN_AT_HOURS.length } },
    include: { brand: { select: { name: true } } },
    take: 500,
  });
  const base = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  const byEmail = new Map<string, { name: string; lines: string[] }>();
  let warned = 0;

  for (const lead of leads) {
    const age = now.getTime() - lead.lastInboundAt!.getTime();
    const level = WARN_AT_HOURS.filter((h) => age >= h * H).length; // 1 at 22h, 2 at 23h
    if (level <= lead.windowWarnLevel) continue;
    const left = Math.max(0, Math.round((lead.lastInboundAt!.getTime() + 24 * H - now.getTime()) / 60_000));
    const line =
      `• ${lead.name ?? lead.profileName ?? `+${lead.waNumber}`} (${lead.brand.name}): ` +
      `${Math.floor(left / 60)}h ${left % 60}m left. ${base}/chats/${lead.id}`;
    for (const u of await handlersOf(lead)) {
      const to = u.alertEmail || u.email;
      const entry = byEmail.get(to) ?? { name: u.name, lines: [] };
      entry.lines.push(line);
      byEmail.set(to, entry);
    }
    // Only this step is marked, so a missed run still sends the next warning
    await db.lead.update({ where: { id: lead.id }, data: { windowWarnLevel: level } });
    warned++;
  }

  for (const [to, { name, lines }] of byEmail) {
    await sendEmail(
      [to],
      `⚠️ ${lines.length} chat${lines.length === 1 ? "" : "s"} will pass 24 hours without a reply`,
      `Hi ${name},\n\nThese clients haven't replied for over 22 hours. After 24 hours WhatsApp only allows paid templates, ` +
        `so please check them now: reply, or transfer the chat to your number.\n\n${lines.join("\n")}\n`,
    ).catch((e) => console.error("[window-warnings] email failed", to, e));
  }
  return { warned };
}
