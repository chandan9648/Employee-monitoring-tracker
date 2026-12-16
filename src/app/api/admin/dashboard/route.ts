import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { num, toMs } from "@/lib/monitoring/members";
import { addDays, classifyDay, isWorkingDay } from "@/lib/employee/policy";
import { getSettings } from "@/lib/employee/server";
import { directory, isStaff, requireAdminPerm } from "@/lib/admin/server";
import { attendanceInRange, dirName, leaveIndex, liveByEmployee, orgLeaves, rangeFrom, summariesInRange, today } from "@/lib/admin/data";

const trendCache = new Map<string, { at: number; value: unknown }>();

// Overview statistics (today, live) plus analytics for the selected range. Everything comes from Firestore.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["employees.view", "monitoring.view", "attendance.view"]);
    const org = user.organizationId;
    const params = new URL(request.url).searchParams;
    const { from, to, dates } = rangeFrom(params, 92);
    const t = today();
    const [dir, settings, live, todayAtt, rangeSums, todaySums, approved, pendingLeave, pendingCorr, recent] = await Promise.all([
      directory(org), getSettings(org), liveByEmployee(org), attendanceInRange(org, t, t), summariesInRange(org, from, to),
      summariesInRange(org, t, t, { fields: ["hours"] }), orgLeaves(org, "approved"),
      db.collection("leave_requests").where("organizationId", "==", org).where("status", "==", "pending").count().get(),
      db.collection("attendance_corrections").where("organizationId", "==", org).where("status", "==", "pending").count().get(),
      db.collection("employee_sessions").where("organizationId", "==", org).orderBy("loginAt", "desc").limit(12).get()
    ]);
    const staff = dir.filter(e => isStaff(e) && e.active);
    const leaves = leaveIndex(approved);
    const workingToday = isWorkingDay(t, settings);

    // ----- today -----
    let present = 0, absent = 0, onLeave = 0, late = 0, early = 0, workedToday = 0, active = 0, idle = 0, onBreak = 0, disconnected = 0;
    for (const e of staff) {
      const s = todaySums.get(e.employeeId)?.get(t), a = todayAtt.get(e.employeeId)?.get(t), L = leaves.get(e.employeeId)?.get(t);
      const worked = num(s?.activeSeconds) + num(s?.idleSeconds);
      workedToday += worked;
      if (worked > 0 || a?.checkInAt) present++;
      else if (L && !L.halfDay) onLeave++;
      else if (workingToday) absent++;
      if (num(a?.lateMinutes) > 0) late++;
      if (a?.loggedOut && num(a?.earlyMinutes) > 0) early++;
      const lv = live.get(e.employeeId);
      if (lv.status === "active") active++; else if (lv.status === "idle") idle++; else if (lv.status === "on_break") onBreak++; else if (lv.status === "disconnected") disconnected++;
    }
    const hourly = Array.from({ length: 24 }, (_, h) => {
      const k = String(h).padStart(2, "0");
      let a = 0, i = 0;
      for (const m of todaySums.values()) { const b = m.get(t)?.hours?.[k]; a += num(b?.active); i += num(b?.idle); }
      return { label: `${k}:00`, active: a, idle: i };
    });

    // ----- range -----
    const ids = new Set(staff.map(e => e.employeeId));
    const daily = dates.map(date => {
      let p = 0, h = 0, ab = 0, act = 0, idl = 0, brk = 0;
      for (const e of staff) {
        const s = rangeSums.get(e.employeeId)?.get(date);
        const worked = num(s?.activeSeconds) + num(s?.idleSeconds);
        act += num(s?.activeSeconds); idl += num(s?.idleSeconds); brk += num(s?.breakSeconds);
        const L = leaves.get(e.employeeId)?.get(date);
        const st = classifyDay({ date, today: t, workedSeconds: worked, leave: L ? { halfDay: L.halfDay } : null, settings });
        if (st === "present") p++; else if (st === "half_day") h++; else if (st === "absent") ab++;
      }
      return { date, present: p, halfDay: h, absent: ab, active: act, idle: idl, breakSeconds: brk };
    });
    const perEmployee = staff.map(e => {
      let worked = 0, brk = 0;
      for (const s of (rangeSums.get(e.employeeId) || new Map()).values()) { worked += num(s.activeSeconds) + num(s.idleSeconds); brk += num(s.breakSeconds); }
      return { uid: e.uid, name: dirName(e), workedSeconds: worked, breakSeconds: brk };
    });
    const breakByType: Record<string, number> = {}, modules: Record<string, number> = {};
    for (const [emp, m] of rangeSums) if (ids.has(emp)) for (const s of m.values()) {
      for (const [k, v] of Object.entries(s.breakByType || {})) breakByType[k] = (breakByType[k] || 0) + num(v);
      for (const [k, v] of Object.entries(s.modules || {})) modules[k] = (modules[k] || 0) + num(v);
    }
    const departments: Record<string, number> = {};
    for (const e of staff) departments[e.department || "Unassigned"] = (departments[e.department || "Unassigned"] || 0) + 1;

    // ----- longer attendance trend (weekly / monthly), cached 5 min -----
    const trend = params.get("trend") === "monthly" ? "monthly" : params.get("trend") === "weekly" ? "weekly" : null;
    let trendSeries: unknown = null;
    if (trend) {
      const key = `${org}:${trend}`;
      const hit = trendCache.get(key);
      if (hit && Date.now() - hit.at < 300_000) trendSeries = hit.value;
      else {
        const start = trend === "weekly" ? addDays(t, -7 * 12 + 1) : `${addDays(`${t.slice(0, 7)}-01`, -150).slice(0, 7)}-01`;
        const sums = await summariesInRange(org, start, t);
        const buckets = new Map<string, { label: string; present: number; halfDay: number; absent: number; workedSeconds: number }>();
        for (let d = start; d <= t; d = addDays(d, 1)) {
          const k = trend === "monthly" ? d.slice(0, 7) : addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7)); // week starts Monday
          if (!buckets.has(k)) buckets.set(k, { label: trend === "monthly" ? new Date(`${k}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }) : `Wk ${k.slice(5)}`, present: 0, halfDay: 0, absent: 0, workedSeconds: 0 });
          const b = buckets.get(k)!;
          for (const e of staff) {
            const s = sums.get(e.employeeId)?.get(d);
            const worked = num(s?.activeSeconds) + num(s?.idleSeconds);
            b.workedSeconds += worked;
            const L = leaves.get(e.employeeId)?.get(d);
            const st = classifyDay({ date: d, today: t, workedSeconds: worked, leave: L ? { halfDay: L.halfDay } : null, settings });
            if (st === "present") b.present++; else if (st === "half_day") b.halfDay++; else if (st === "absent") b.absent++;
          }
        }
        trendSeries = [...buckets.values()];
        trendCache.set(key, { at: Date.now(), value: trendSeries });
      }
    }

    const byId = new Map(dir.map(e => [e.employeeId, e]));
    const recentActivity = recent.docs.map(d => {
      const s = d.data(), e = byId.get(s.employeeId);
      return { id: d.id, uid: e?.uid || null, name: e ? dirName(e) : s.employeeId, status: s.status, loginAt: toMs(s.loginAt), logoutAt: toMs(s.logoutAt), logoutReason: s.logoutReason || null, lastHeartbeatAt: toMs(s.lastHeartbeatAt), device: s.device || null };
    });

    return NextResponse.json({
      today: t, range: { from, to },
      stats: {
        totalEmployees: staff.length, present, absent, onLeave, online: active + idle + onBreak, active, idle, onBreak, disconnected,
        late, early, workedTodaySeconds: workedToday, pendingLeave: pendingLeave.data().count, pendingCorrections: pendingCorr.data().count, workingToday
      },
      hourly, daily, trend: trendSeries,
      perEmployee: perEmployee.sort((a, b) => b.workedSeconds - a.workedSeconds),
      breakByType, modules: Object.entries(modules).map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds).slice(0, 10),
      departments: Object.entries(departments).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      recentActivity
    });
  } catch (e) { return errorResponse(e); }
}
