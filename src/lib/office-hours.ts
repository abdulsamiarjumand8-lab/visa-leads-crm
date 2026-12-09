// Office hours per brand, stored as JSON on the Brand:
// { "mon": [["10:00","19:00"]], "tue": [...], ..., "sun": [] }
// Times are local to the brand's timezone (default Asia/Karachi).

export type OfficeHours = Record<Day, [string, string][]>;
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

export const DEFAULT_OFFICE_HOURS: OfficeHours = {
  mon: [["10:00", "19:00"]],
  tue: [["10:00", "19:00"]],
  wed: [["10:00", "19:00"]],
  thu: [["10:00", "19:00"]],
  fri: [["10:00", "19:00"]],
  sat: [["10:00", "19:00"]],
  sun: [],
};

const WEEKDAY_TO_DAY: Record<string, Day> = {
  Mon: "mon",
  Tue: "tue",
  Wed: "wed",
  Thu: "thu",
  Fri: "fri",
  Sat: "sat",
  Sun: "sun",
};

/** Day + "HH:MM" of `date` in `timeZone`. */
export function localDayTime(date: Date, timeZone: string): { day: Day; hhmm: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: WEEKDAY_TO_DAY[get("weekday")], hhmm: `${get("hour")}:${get("minute")}` };
}

export function isWithinOfficeHours(hours: OfficeHours, now: Date, timeZone: string): boolean {
  const { day, hhmm } = localDayTime(now, timeZone);
  return (hours[day] ?? []).some(([from, to]) => hhmm >= from && hhmm < to);
}

/** Human-readable summary, e.g. "Mon-Sat 10:00-19:00". */
export function describeOfficeHours(hours: OfficeHours): string {
  const label = (d: Day) => d[0].toUpperCase() + d.slice(1);
  const groups: { from: Day; to: Day; value: string }[] = [];
  for (const d of DAYS) {
    const value = (hours[d] ?? []).map(([a, b]) => `${a}-${b}`).join(", ");
    const last = groups[groups.length - 1];
    if (last && last.value === value) last.to = d;
    else groups.push({ from: d, to: d, value });
  }
  return groups
    .filter((g) => g.value)
    .map((g) => `${label(g.from)}${g.from !== g.to ? "-" + label(g.to) : ""} ${g.value}`)
    .join("; ");
}

export function parseOfficeHours(json: unknown): OfficeHours {
  const out = { ...DEFAULT_OFFICE_HOURS };
  if (json && typeof json === "object") {
    for (const d of DAYS) {
      const v = (json as Record<string, unknown>)[d];
      if (Array.isArray(v)) {
        out[d] = v.filter(
          (r): r is [string, string] =>
            Array.isArray(r) && r.length === 2 && r.every((x) => typeof x === "string" && /^\d{2}:\d{2}$/.test(x)),
        );
      }
    }
  }
  return out;
}
