import "server-only";
import { db } from "@/lib/firebase/admin";
import { num, toMs } from "@/lib/monitoring/members";
import { ORG_TIMEZONE, orgDateParts, orgTimeToUtc, summaryId } from "@/lib/monitoring/summary";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One employee's activity for one day (?date=YYYY-MM-DD): counters, visibility, module use, the hourly series and a
 * 5–10-second timeline for one chosen hour (?hour=0..23). Only counts are stored — never what was typed or clicked.
 * Callers must already have authorized access to (org, employeeId).
 */
export async function dayActivity(org: string, employeeId: string, params: URLSearchParams) {
  const nowParts = orgDateParts(new Date());
  const date = DATE_RE.test(params.get("date") || "") && params.get("date")! <= nowParts.date ? params.get("date")! : nowParts.date;
  const s = (await db.collection("activity_summaries").doc(summaryId(org, employeeId, date)).get()).data() || {};
  const hours = Array.from({ length: 24 }, (_, h) => {
    const b = s.hours?.[String(h).padStart(2, "0")] || {};
    return { hour: h, active: num(b.active), idle: num(b.idle), clicks: num(b.clicks), keys: num(b.keys) };
  });
  // Default to the latest hour with activity so the timeline opens on something useful.
  const lastActive = [...hours].reverse().find(h => h.active + h.idle > 0)?.hour;
  const qh = params.get("hour") ? Number(params.get("hour")) : NaN; // Number(null) would be 0
  const hour = Number.isInteger(qh) && qh >= 0 && qh <= 23 ? qh : (lastActive ?? (date === nowParts.date ? Number(nowParts.hour) : 9));

  const start = new Date(orgTimeToUtc(date, hour * 60)), end = new Date(orgTimeToUtc(date, hour * 60 + 60));
  let timeline: Record<string, unknown>[] = [];
  let timelineError: { error: string; indexUrl?: string } | null = null;
  if (params.get("timeline") !== "0") try {
    // Uses the (organizationId, employeeId, intervalStart desc) index from firestore.indexes.json. One hour ≤ 360 docs.
    const snap = await db.collection("activity_batches")
      .where("organizationId", "==", org).where("employeeId", "==", employeeId)
      .where("intervalStart", ">=", start).where("intervalStart", "<", end)
      .orderBy("intervalStart", "desc").limit(400).get();
    timeline = snap.docs.map(d => {
      const b = d.data();
      return { t: toMs(b.intervalStart), end: toMs(b.intervalEnd), active: num(b.activeSeconds), idle: num(b.idleSeconds),
        leftClicks: num(b.leftClicks), rightClicks: num(b.rightClicks), doubleClicks: num(b.doubleClicks),
        keys: num(b.keyboardInteractions), scrolls: num(b.scrollEvents), visibility: b.visibility, module: b.module };
    }).reverse();
  } catch (e) {
    const indexUrl = (e instanceof Error ? e.message : "").match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0];
    if (!indexUrl) throw e;
    timelineError = { error: "The activity timeline needs a Firestore index.", indexUrl };
  }

  return {
    date, hour, hourStartMs: start.getTime(), timezone: ORG_TIMEZONE,
    totals: {
      activeSeconds: num(s.activeSeconds), idleSeconds: num(s.idleSeconds), hiddenSeconds: num(s.hiddenSeconds), breakSeconds: num(s.breakSeconds),
      leftClicks: num(s.leftClicks), rightClicks: num(s.rightClicks), doubleClicks: num(s.doubleClicks),
      keyboardInteractions: num(s.keyboardInteractions), scrollEvents: num(s.scrollEvents), batches: num(s.batches),
      firstActivityAt: toMs(s.firstActivityAt), lastActivityAt: toMs(s.lastActivityAt)
    },
    hours,
    modules: Object.entries((s.modules || {}) as Record<string, number>).map(([name, sec]) => ({ name, activeSeconds: num(sec) })).sort((a, b) => b.activeSeconds - a.activeSeconds),
    timeline, timelineError
  };
}
