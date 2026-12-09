// Chat list data for the left side of the chat screen. Used by /api/chats (polled every few
// seconds) and by the chats layout, which sends the first page with the page itself so the
// list is there (and clickable) straight away.
import type { CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { filtersToWhere, parseFilters, PRESENCE_WINDOW_MS } from "./filters";
import { windowClosesAt } from "./window";
import { formatNumber } from "./summary";
import { WARN_AT_HOURS } from "./window-warnings";

/** Still waiting on a reply and inside the last 2 hours of the 24-hour window. */
function closingSoon(l: { lastInboundAt: Date | null; status: string; optedOut: boolean }, now: Date) {
  if (!l.lastInboundAt || l.optedOut || ["CLIENT", "NOT_INTERESTED", "TRANSFERRED"].includes(l.status)) return false;
  const age = now.getTime() - l.lastInboundAt.getTime();
  return age >= WARN_AT_HOURS[0] * 3_600_000 && age < 24 * 3_600_000;
}

export const CHAT_PAGE = 100;

export interface ChatListItem {
  id: string;
  name: string;
  waNumber: string;
  brand: string;
  status: string;
  sourceChannel: string;
  botPaused: boolean;
  optedOut: boolean;
  lastMessageAt: string | null;
  lastMessage: { body: string; direction: "INBOUND" | "OUTBOUND"; byBot: boolean } | null;
  agent: string | null;
  inQueueOf: string | null; // agent whose open queue batch contains this lead
  workingNow: string | null; // name of the OTHER person who has this chat open right now
  workingNowIsMe: boolean;
  transferredTo: string | null; // number the chat was moved to (status Transferred)
  windowClosesAt: string | null; // set when the 24-hour window closes within 2 hours
}

export async function loadChatList(
  user: CurrentUser,
  query: Record<string, string>,
): Promise<{ items: ChatListItem[]; total: number }> {
  const f = parseFilters(query);
  const take = Math.min(1000, CHAT_PAGE * Math.max(1, Number(query.pages) || 1));
  const where = filtersToWhere(user, f);
  const now = new Date();

  const [leads, total] = await Promise.all([
    db.lead.findMany({
      where,
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take,
      select: {
        id: true, name: true, profileName: true, waNumber: true, status: true, sourceChannel: true,
        botPaused: true, optedOut: true, lastMessageAt: true, workingAt: true, workingById: true, transferNumber: true, lastInboundAt: true,
        brand: { select: { name: true } },
        assignedAgent: { select: { name: true } },
        workingBy: { select: { name: true } },
        queueItems: { where: { doneAt: null, releasedAt: null }, take: 1, select: { user: { select: { name: true } } } },
        messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, direction: true, sentByUserId: true } },
      },
    }),
    db.lead.count({ where }),
  ]);

  const fresh = Date.now() - PRESENCE_WINDOW_MS;
  const items: ChatListItem[] = leads.map((l) => {
    const working = l.workingAt && l.workingAt.getTime() > fresh ? l.workingBy?.name ?? null : null;
    const m = l.messages[0];
    return {
      id: l.id,
      name: l.name ?? l.profileName ?? `+${l.waNumber}`,
      waNumber: l.waNumber,
      brand: l.brand.name,
      status: l.status,
      sourceChannel: l.sourceChannel,
      botPaused: l.botPaused,
      optedOut: l.optedOut,
      lastMessageAt: l.lastMessageAt?.toISOString() ?? null,
      lastMessage: m
        ? { body: m.body.slice(0, 120), direction: m.direction, byBot: m.direction === "OUTBOUND" && !m.sentByUserId }
        : null,
      agent: l.assignedAgent?.name ?? null,
      transferredTo: l.status === "TRANSFERRED" && l.transferNumber ? formatNumber(l.transferNumber) : null,
      windowClosesAt: closingSoon(l, now) ? windowClosesAt(l.lastInboundAt)!.toISOString() : null,
      inQueueOf: l.queueItems[0]?.user.name ?? null,
      workingNow: working && l.workingById !== user.id ? working : null,
      workingNowIsMe: !!working && l.workingById === user.id,
    };
  });
  return { items, total };
}
