// Daily activity summaries are bucketed by the organization's timezone so "today" means the same
// thing for every employee and every admin.
export const ORG_TIMEZONE = process.env.ORG_TIMEZONE || "Asia/Kolkata";

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: ORG_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});

/** Wall-clock parts of an instant in the org timezone: date "YYYY-MM-DD", hour "00".."23", minuteOfDay 0..1439. */
export function orgDateParts(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]));
  const hour = p.hour === "24" ? "00" : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, hour, minuteOfDay: Number(hour) * 60 + Number(p.minute), weekday: new Date(`${p.year}-${p.month}-${p.day}T00:00:00Z`).getUTCDay() };
}

/** The UTC instant of a wall-clock time (date + minutes after midnight) in the org timezone. */
export function orgTimeToUtc(date: string, minuteOfDay = 0): number {
  const guess = Date.parse(`${date}T00:00:00Z`) + minuteOfDay * 60_000;
  // Two passes handle the offset (and any DST change) at that instant.
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p = orgDateParts(new Date(t));
    const asUtc = Date.parse(`${p.date}T00:00:00Z`) + p.minuteOfDay * 60_000;
    t += guess - asUtc;
  }
  return t;
}

export const summaryId = (organizationId: string, employeeId: string, date: string) =>
  `${organizationId}_${employeeId}_${date}`.replace(/[^a-zA-Z0-9_-]/g, "_");

/** Inclusive list of YYYY-MM-DD strings between two dates (calendar arithmetic, timezone-free). */
export function dateRange(from: string, to: string, max = 31): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < max) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
