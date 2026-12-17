import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { UserRecord } from "firebase-admin/auth";
import { adminAuth, db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { getShifts } from "@/lib/employee/server";
import { assignableRoles, isAdminAreaRole } from "@/lib/admin/permissions";
import { employeeCreateSchema, zodError } from "@/lib/admin/schemas";
import { type DirEmployee, adminAudit, companyRef, directory, has, invalidateCompany, invalidateDirectory, must, requireAdminPerm } from "@/lib/admin/server";
import { countsTowardSeats } from "@/lib/billing/core";
import { releaseSeat, reserveSeat } from "@/lib/billing/server";

const SORTS: Record<string, (a: DirEmployee, b: DirEmployee) => number> = {
  name: (a, b) => (a.name || a.email).localeCompare(b.name || b.email),
  employeeId: (a, b) => a.employeeId.localeCompare(b.employeeId, undefined, { numeric: true }),
  department: (a, b) => (a.department || "~").localeCompare(b.department || "~"),
  designation: (a, b) => (a.designation || "~").localeCompare(b.designation || "~"),
  role: (a, b) => a.role.localeCompare(b.role),
  joiningDate: (a, b) => (a.joiningDate || "9999").localeCompare(b.joiningDate || "9999"),
  createdAt: (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
};

/**
 * Employee directory with search (name, email, ID, phone), filters (role, department, status, location, shift),
 * sorting and pagination done on the server, so the browser only receives one page.
 * ?lite=1 returns a compact list of everyone (for pickers and global search).
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireAdminPerm(request, ["employees.view", "tasks.assign", "departments.manage", "reports.view", "monitoring.view"], { billingExempt: true });
    const { user } = ctx;
    const p = new URL(request.url).searchParams;
    const all = await directory(user.organizationId);
    if (p.get("lite") === "1") {
      return NextResponse.json({ items: all.map(e => ({ uid: e.uid, employeeId: e.employeeId, name: e.name || e.email, email: e.email, department: e.department, designation: e.designation, role: e.role, active: e.active })) });
    }
    // The full directory (phones, managers, history) needs employees.view; the compact list above is enough for pickers.
    must(ctx, "employees.view");
    const q = (p.get("q") || "").trim().toLowerCase();
    const role = p.get("role"), dep = p.get("department"), status = p.get("status"), loc = p.get("location"), shift = p.get("shiftId");
    let items = all.filter(e =>
      (!q || [e.name, e.email, e.employeeId, e.phone, e.designation].some(v => v.toLowerCase().includes(q))) &&
      (!role || (role === "staff" ? !isAdminAreaRole(e.role) : role === "admins" ? isAdminAreaRole(e.role) : e.role === role)) &&
      (!dep || (dep === "__none" ? !e.department : e.department === dep)) &&
      (!status || (status === "active" ? e.active : !e.active)) && (!loc || e.location === loc) && (!shift || e.shiftId === shift));
    const sort = SORTS[p.get("sort") || "name"] || SORTS.name;
    items = [...items].sort(sort);
    if (p.get("dir") === "desc") items.reverse();
    const pageSize = Math.min(100, Math.max(5, Number(p.get("pageSize")) || 20));
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    const page = Math.min(pages, Math.max(1, Number(p.get("page")) || 1));
    const uniq = (f: (e: DirEmployee) => string | null) => [...new Set(all.map(f).filter((v): v is string => !!v))].sort();
    const staff = all.filter(e => !isAdminAreaRole(e.role));
    return NextResponse.json({
      items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pages, pageSize,
      facets: { departments: uniq(e => e.department), designations: uniq(e => e.designation), locations: uniq(e => e.location) },
      counts: { staff: staff.length, activeStaff: staff.filter(e => e.active).length, inactive: all.filter(e => !e.active).length, admins: all.length - staff.length }
    });
  } catch (e) { return errorResponse(e); }
}

/** Next sequential employee ID (EMP0001…), unique within the organization. */
async function nextEmployeeId(org: string, taken: Set<string>) {
  const ref = companyRef(org);
  for (let tries = 0; tries < 50; tries++) {
    const seq = await db.runTransaction(async tx => {
      const n = ((await tx.get(ref)).data()?.employeeSeq || 0) + 1;
      tx.set(ref, { employeeSeq: n }, { merge: true });
      return n;
    });
    const code = `EMP${String(seq).padStart(4, "0")}`;
    if (!taken.has(code)) { invalidateCompany(org); return code; }
  }
  throw new Error("CONFLICT: Could not generate an employee ID");
}

// Creates the Firebase Authentication account, sets role/organization claims and the profile document.
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAdminPerm(request, "employees.create", { bucket: "sensitive", billingExempt: true });
    const { user, company } = ctx;
    const parsed = employeeCreateSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    if (!assignableRoles(user.role).includes(d.role)) {
      await adminAudit(request, user, "employee.create", { targetName: d.email, result: "denied", details: { role: d.role } });
      return NextResponse.json({ error: `You can't create a ${d.role.replace("_", " ")} account.` }, { status: 403 });
    }
    if (d.photo && !has(ctx, "employees.edit")) throw new Error("FORBIDDEN");
    const org = user.organizationId;
    const dir = await directory(org);
    const taken = new Set(dir.map(e => e.employeeId));
    if (d.employeeId && taken.has(d.employeeId)) return NextResponse.json({ error: `Employee ID ${d.employeeId} is already used.` }, { status: 409 });
    const manager = d.reportingManagerUid ? dir.find(e => e.uid === d.reportingManagerUid) : null;
    if (d.reportingManagerUid && !manager) throw new Error("BAD_REQUEST: Reporting manager not found");
    if (d.shiftId && !(await getShifts(org)).some(s => s.id === d.shiftId)) throw new Error("BAD_REQUEST: Shift not found");
    if (d.location && !company.locations.some(l => l.name === d.location)) throw new Error("BAD_REQUEST: Unknown office location");

    // Employee limit of the company's plan, enforced server-side. The seat is reserved in a transaction so parallel
    // requests can't both take the last one; it is released once the account document exists (and then counts itself).
    const seat = countsTowardSeats({ role: d.role }) ? await reserveSeat(org) : null;
    const employeeId = d.employeeId || await nextEmployeeId(org, taken);
    let created: UserRecord;
    try {
      try {
        created = await adminAuth.createUser({ email: d.email, password: d.password || `${randomBytes(18).toString("base64url")}aA1!`, displayName: d.name });
      } catch (caught) {
        const code = (caught as { code?: string })?.code;
        if (code === "auth/email-already-exists") return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
        if (code === "auth/invalid-password") return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
        throw caught;
      }
      await adminAuth.setCustomUserClaims(created.uid, { role: d.role, organizationId: org, employeeId });
      await db.collection("employees").doc(created.uid).set({
        uid: created.uid, employeeId, organizationId: org, name: d.name, email: d.email, role: d.role,
        department: d.department, designation: d.designation, phone: d.phone, joiningDate: d.joiningDate || null,
        reportingManagerUid: manager?.uid || null, reportingManager: manager ? manager.name || manager.email : null,
        location: d.location || null, shiftId: d.shiftId || null, photo: d.photo || null,
        active: true, createdBy: user.uid, createdAt: FieldValue.serverTimestamp()
      });
    } finally { await releaseSeat(org, seat); }
    invalidateDirectory(org);
    await adminAudit(request, user, "employee.create", { targetUid: created.uid, targetEmployeeId: employeeId, targetName: d.name, details: { role: d.role, department: d.department } });
    return NextResponse.json({ uid: created.uid, employeeId, email: d.email, role: d.role, sendResetEmail: !d.password }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
