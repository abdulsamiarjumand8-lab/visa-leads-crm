// Chat list filters, shared by the chat list API and the CSV export so both match exactly.
import type { Channel, LeadStatus, Prisma } from "@prisma/client";
import { leadScope, type CurrentUser } from "@/lib/auth";
import { STATUS_LABEL } from "@/lib/labels";

/** "Page / channel" groups: where the lead came from. Combined with a brand, this is one page. */
export const CHANNEL_GROUPS = {
  fb: { label: "Facebook page", channels: ["FB_COMMENT", "MESSENGER"] },
  ig: { label: "Instagram", channels: ["IG_COMMENT", "IG_DM"] },
  ad: { label: "WhatsApp ad", channels: ["AD"] },
  direct: { label: "WhatsApp direct", channels: ["WHATSAPP_DIRECT"] },
} satisfies Record<string, { label: string; channels: Channel[] }>;
export type ChannelGroup = keyof typeof CHANNEL_GROUPS;

export const PRESENCE_WINDOW_MS = 60_000; // "working on it now" if the chat was open in the last minute

export interface LeadFilters {
  brand?: string;
  channel?: ChannelGroup;
  status?: LeadStatus;
  agent?: string; // user id, or "none" (not taken yet)
  q?: string;
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

export function parseFilters(p: Params): LeadFilters {
  const status = one(p.status);
  const channel = one(p.channel);
  return {
    brand: one(p.brand),
    channel: channel && channel in CHANNEL_GROUPS ? (channel as ChannelGroup) : undefined,
    status: status && status in STATUS_LABEL ? (status as LeadStatus) : undefined,
    agent: one(p.agent),
    q: one(p.q)?.trim().slice(0, 100),
  };
}

export function filtersToWhere(user: CurrentUser, f: LeadFilters): Prisma.LeadWhereInput {
  const and: Prisma.LeadWhereInput[] = [leadScope(user)];
  if (f.brand) and.push({ brandId: f.brand });
  if (f.channel) and.push({ sourceChannel: { in: CHANNEL_GROUPS[f.channel].channels } });
  if (f.status) and.push({ status: f.status });
  if (f.agent) and.push({ assignedAgentId: f.agent === "none" ? null : f.agent });
  if (f.q) {
    const digits = f.q.replace(/\D/g, "");
    and.push({
      OR: [
        { name: { contains: f.q, mode: "insensitive" } },
        { profileName: { contains: f.q, mode: "insensitive" } },
        { city: { contains: f.q, mode: "insensitive" } },
        { tags: { has: f.q.toLowerCase() } },
        ...(digits.length >= 4 ? [{ waNumber: { contains: digits } }] : []),
      ],
    });
  }
  return { AND: and };
}
