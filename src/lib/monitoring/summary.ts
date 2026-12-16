// Daily activity summaries are bucketed by the organization's timezone so "today" means the same
// thing for every employee and every admin.
export const ORG_TIMEZONE = process.env.ORG_TIMEZONE || "Asia/Kolkata";

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: ORG_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23"
});

/** Returns { date: "YYYY-MM-DD", hour: "00".."23" } for an instant, in the org timezone. */
export function orgDateParts(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: p.hour === "24" ? "00" : p.hour };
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
