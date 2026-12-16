import "server-only";
import { db } from "@/lib/firebase/admin";
import { ORG_TIMEZONE, dateRange, orgDateParts, summaryId } from "@/lib/monitoring/summary";
import { num, toMs } from "@/lib/monitoring/members";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Resolves ?preset=today|yesterday|7d|30d or ?from=&to= (YYYY-MM-DD, org timezone) into a day list (max 31). */
export function resolveRange(params: URLSearchParams) {
  const today = orgDateParts(new Date()).date;
  let from = DATE_RE.test(params.get("from") || "") ? params.get("from")! : today;
  let to = DATE_RE.test(params.get("to") || "") ? params.get("to")! : from;
  const preset = params.get("preset");
  if (preset === "today") { from = to = today; }
  else if (preset === "yesterday") { from = to = addDays(today, -1); }
  else if (preset === "7d") { from = addDays(today, -6); to = today; }
  else if (preset === "30d") { from = addDays(today, -29); to = today; }
  return dateRange(from, to, 31);
}

/**
 * Activity report for one employee: totals, hourly (single day) or daily series, app-section breakdown,
 * breaks and recent sessions. Reads one summary doc per day, so it stays cheap at any activity volume.
 */
export async function activityReport(organizationId: string, employeeId: string, days: string[]) {
  const docs = await db.getAll(...days.map(d => db.collection("activity_summaries").doc(summaryId(organizationId, employeeId, d))));
  const summaries = new Map(docs.filter(d => d.exists).map(d => [d.data()!.date as string, d.data()!]));

  const totals = { activeSeconds: 0, idleSeconds: 0, breakSeconds: 0, hiddenSeconds: 0, leftClicks: 0, rightClicks: 0, doubleClicks: 0, keyboardInteractions: 0, scrollEvents: 0, breaks: 0, daysWorked: 0 };
  const modules: Record<string, number> = {};
  let firstActivityAt: number | null = null, lastActivityAt: number | null = null;
  for (const s of summaries.values()) {
    for (const k of Object.keys(totals) as (keyof typeof totals)[]) if (k !== "daysWorked") totals[k] += num(s[k]);
    if (num(s.activeSeconds) > 0) totals.daysWorked++;
    for (const [m, v] of Object.entries(s.modules || {})) modules[m] = (modules[m] || 0) + num(v);
    const f = toMs(s.firstActivityAt), l = toMs(s.lastActivityAt);
    if (f !== null && (firstActivityAt === null || f < firstActivityAt)) firstActivityAt = f;
    if (l !== null && (lastActivityAt === null || l > lastActivityAt)) lastActivityAt = l;
  }

  const hourly = days.length === 1;
  const series = hourly
    ? Array.from({ length: 24 }, (_, h) => {
        const key = String(h).padStart(2, "0");
        const b = summaries.get(days[0])?.hours?.[key] || {};
        return { label: `${key}:00`, active: num(b.active), idle: num(b.idle), clicks: num(b.clicks), keys: num(b.keys) };
      })
    : days.map(d => {
        const s = summaries.get(d) || {};
        return { label: d.slice(5), date: d, active: num(s.activeSeconds), idle: num(s.idleSeconds), clicks: num(s.leftClicks) + num(s.rightClicks) + num(s.doubleClicks), keys: num(s.keyboardInteractions) };
      });

  // Sessions need the (organizationId, employeeId, loginAt) composite index; report it instead of failing the page.
  let sessions: Record<string, unknown>[] = [];
  let sessionsError: { error: string; indexUrl?: string } | null = null;
  try {
    const snap = await db.collection("employee_sessions")
      .where("organizationId", "==", organizationId).where("employeeId", "==", employeeId)
      .orderBy("loginAt", "desc").limit(50).get();
    sessions = snap.docs.map(d => {
      const s = d.data();
      return {
        id: d.id, status: s.status, loginAt: toMs(s.loginAt), lastHeartbeatAt: toMs(s.lastHeartbeatAt), logoutAt: toMs(s.logoutAt),
        logoutReason: s.logoutReason || null, device: s.device || null,
        totalActiveSeconds: num(s.totalActiveSeconds), totalIdleSeconds: num(s.totalIdleSeconds), totalBreakSeconds: num(s.totalBreakSeconds),
        totalClicks: num(s.totalClicks), totalKeyboardInteractions: num(s.totalKeyboardInteractions)
      };
    });
  } catch (e) {
    const indexUrl = (e instanceof Error ? e.message : "").match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0];
    if (!indexUrl) throw e;
    sessionsError = { error: "Session history needs a Firestore index.", indexUrl };
  }

  return {
    range: { from: days[0], to: days[days.length - 1], timezone: ORG_TIMEZONE, granularity: hourly ? "hour" : "day" },
    totals, firstActivityAt, lastActivityAt, series,
    modules: Object.entries(modules).map(([name, activeSeconds]) => ({ name, activeSeconds })).sort((a, b) => b.activeSeconds - a.activeSeconds),
    sessions, sessionsError
  };
}
