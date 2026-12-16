import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { orgDateParts } from "@/lib/monitoring/summary";
import { addDays, countLeaveDays } from "@/lib/employee/policy";
import { leaveSchema, zodMessage } from "@/lib/employee/schemas";
import { notifyAdmins } from "@/lib/admin/server";
import { audit, getProfile, getEmployeeSettings, leaveBalance, listLeaves, notify } from "@/lib/employee/server";

export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const [leaves, settings, profile] = await Promise.all([listLeaves(user), getEmployeeSettings(user), getProfile(user)]);
    const year = orgDateParts(new Date()).date.slice(0, 4);
    return NextResponse.json({ leaves, balance: leaveBalance(leaves, settings, profile.leaveQuota, year), workingDays: settings.workingDays, holidays: settings.holidays });
  } catch (e) { return errorResponse(e); }
}

// Applies for leave. Checks dates, overlaps with existing requests and the remaining balance for that type.
export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = leaveSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const { type, from, to, halfDay, reason } = parsed.data;
    const today = orgDateParts(new Date()).date;
    if (from < addDays(today, -30)) return NextResponse.json({ error: "Leave can be backdated by at most 30 days." }, { status: 400 });
    if (from.slice(0, 4) !== to.slice(0, 4)) return NextResponse.json({ error: "Split leave that crosses into a new year into two requests." }, { status: 400 });
    if (to > addDays(today, 365)) return NextResponse.json({ error: "Leave can be requested at most a year ahead." }, { status: 400 });

    const [leaves, settings, profile] = await Promise.all([listLeaves(user), getEmployeeSettings(user), getProfile(user)]);
    const days = countLeaveDays(from, to, halfDay, settings);
    if (!days) return NextResponse.json({ error: "Those dates are all weekends or holidays — no leave needed." }, { status: 400 });
    const clash = leaves.find(l => (l.status === "pending" || l.status === "approved") && l.from <= to && l.to >= from);
    if (clash) return NextResponse.json({ error: `This overlaps your ${clash.status} ${clash.type} leave (${clash.from} → ${clash.to}).` }, { status: 409 });
    const bal = leaveBalance(leaves, settings, profile.leaveQuota, from.slice(0, 4)).find(b => b.type === type)!;
    if (days > bal.available) return NextResponse.json({ error: `Not enough ${type} leave: ${days} day(s) requested, ${bal.available} available.` }, { status: 400 });

    const ref = await db.collection("leave_requests").add({
      organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid, employeeName: profile.name || profile.email,
      type, from, to, halfDay, days, reason, status: "pending",
      createdAt: FieldValue.serverTimestamp(), decidedAt: null, decidedBy: null, decisionNote: null
    });
    await Promise.all([
      audit(user, "leave.apply", { leaveId: ref.id, type, from, to, days }),
      notify(user, { type: "leave", title: "Leave request submitted", body: `${days} day(s) of ${type} leave, ${from}${to !== from ? ` → ${to}` : ""}. Waiting for approval.`, link: "/me/leave" })
    ]);
    await notifyAdmins(user.organizationId, [{ n: { type: "leaveRequest", title: "New leave request", body: `${profile.name || profile.email}: ${days} day(s) of ${type} leave, ${from}${to !== from ? ` → ${to}` : ""}.`, link: "/admin/leaves", employeeId: user.employeeId, employeeName: profile.name || profile.email } }]);
    return NextResponse.json({ ok: true, id: ref.id, days }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
