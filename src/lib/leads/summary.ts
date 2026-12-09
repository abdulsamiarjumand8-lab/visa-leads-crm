// Short text summary of a lead, copied to the clipboard when an agent clicks "WhatsApp"
// so they have everything in front of them while calling the client.
import type { LeadStatus, Timeline, VisaType } from "@prisma/client";
import { STATUS_LABEL, TIMELINE_LABEL, VISA_LABEL } from "@/lib/labels";

export interface SummaryInput {
  name: string | null;
  profileName: string | null;
  waNumber: string;
  brandName: string;
  /** The brand's WhatsApp number the team should call from (digits), if set. */
  brandNumber?: string | null;
  status: LeadStatus;
  visaType: VisaType | null;
  timeline: Timeline | null;
  city: string | null;
  answers: Record<string, string>;
  callTime?: string | null; // from the open consultation task
  messages: { direction: "INBOUND" | "OUTBOUND"; body: string; createdAt: Date }[]; // oldest first
  lastNote?: string | null;
}

/** +92 300 1234567 style for Pakistani numbers, otherwise +<digits>. */
export function formatNumber(digits: string): string {
  const d = digits.replace(/\D/g, "");
  if (d.startsWith("92") && d.length === 12) return `+92 ${d.slice(2, 5)} ${d.slice(5)}`;
  return `+${d}`;
}

export function waChatLink(digits: string): string {
  return `https://wa.me/${digits.replace(/\D/g, "")}`;
}

const clock = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const oneLine = (s: string, n = 120) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

/** Profile fields already shown above, so they're not repeated in "Other answers". */
const SHOWN = new Set(["visa type", "travel timeline", "name", "city", "call time"]);

export function buildCallSummary(l: SummaryInput): string {
  const lines: string[] = [];
  lines.push(`${l.name ?? l.profileName ?? "Unknown"} · ${formatNumber(l.waNumber)} · ${l.brandName}`);
  if (l.brandNumber) lines.push(`Call from: ${l.brandName} WhatsApp ${formatNumber(l.brandNumber)}`);
  lines.push(
    [
      `Visa: ${l.visaType ? VISA_LABEL[l.visaType] : "-"}`,
      `Timeline: ${l.timeline ? TIMELINE_LABEL[l.timeline] : "-"}`,
      `City: ${l.city ?? "-"}`,
    ].join(" · "),
  );
  const callTime = l.callTime ?? l.answers["Call time"];
  lines.push(`Status: ${STATUS_LABEL[l.status]}${callTime ? ` · Preferred call time: ${callTime}` : ""}`);

  const other = Object.entries(l.answers).filter(([k]) => !SHOWN.has(k.toLowerCase()));
  if (other.length) lines.push(`Other answers: ${other.map(([k, v]) => `${k}: ${oneLine(v, 60)}`).join(" · ")}`);
  if (l.lastNote) lines.push(`Last team note: ${oneLine(l.lastNote)}`);

  const fromClient = l.messages.filter((m) => m.direction === "INBOUND").slice(-3);
  if (fromClient.length) {
    lines.push("Client's last messages:");
    for (const m of fromClient) lines.push(`- ${clock(m.createdAt)}: ${oneLine(m.body)}`);
  }
  lines.push("Reminder: general guidance only, no visa promises.");
  return lines.join("\n");
}
