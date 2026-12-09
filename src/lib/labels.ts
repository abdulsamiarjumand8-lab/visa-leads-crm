// Human-readable labels for database values, used across the dashboard and CSV export.
import type { Channel, LeadStatus, Timeline, VisaType } from "@prisma/client";

export const STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CONSULTATION_BOOKED: "Consultation booked",
  CLIENT: "Client",
  NOT_INTERESTED: "Not interested",
  TRANSFERRED: "Transferred",
};

export const STATUS_COLOR: Record<LeadStatus, string> = {
  NEW: "bg-sky-100 text-sky-800",
  CONTACTED: "bg-indigo-100 text-indigo-800",
  QUALIFIED: "bg-amber-100 text-amber-800",
  CONSULTATION_BOOKED: "bg-violet-100 text-violet-800",
  CLIENT: "bg-emerald-100 text-emerald-800",
  NOT_INTERESTED: "bg-slate-200 text-slate-600",
  TRANSFERRED: "bg-emerald-200 text-emerald-900",
};

export const VISA_LABEL: Record<VisaType, string> = {
  STUDENT: "Student",
  VISITOR: "Visitor",
  WORK: "Work",
  FAMILY: "Family",
  OTHER: "Other",
};

export const TIMELINE_LABEL: Record<Timeline, string> = {
  WITHIN_3_MONTHS: "Within 3 months",
  MONTHS_3_TO_6: "3-6 months",
  MONTHS_6_PLUS: "6+ months",
  NOT_SURE: "Not sure yet",
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  WHATSAPP_DIRECT: "WhatsApp direct",
  IG_COMMENT: "IG comment",
  IG_DM: "IG DM",
  FB_COMMENT: "FB comment",
  MESSENGER: "Messenger",
  AD: "Ad",
};

export const TZ = "Asia/Karachi";

export function fmtDateTime(d: Date | null | undefined): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

/** "YYYY-MM-DD" in Pakistan time → start of that day as a UTC Date. */
export function pktDayStart(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+05:00`);
}
