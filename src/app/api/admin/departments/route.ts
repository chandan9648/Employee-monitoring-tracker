import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { departmentSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";
import { dirName } from "@/lib/admin/data";
import { listDepartments } from "@/lib/admin/departments";

// Departments with their head, members, designations and the reporting hierarchy of everyone.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["departments.manage", "employees.view"]);
    const org = user.organizationId;
    const [deps, dir] = await Promise.all([listDepartments(org), directory(org)]);
    const member = (e: (typeof dir)[number]) => ({ uid: e.uid, employeeId: e.employeeId, name: dirName(e), designation: e.designation, role: e.role, active: e.active, reportingManagerUid: e.reportingManagerUid, photo: e.photo });
    const known = new Set(deps.map(d => d.name));
    // Departments typed on employee profiles before this module existed show up too, so nothing is hidden.
    const legacy = [...new Set(dir.map(e => e.department).filter(n => n && !known.has(n)))];
    return NextResponse.json({
      departments: [...deps, ...legacy.map(name => ({ id: null, name, description: "", headUid: null, designations: [] as string[], createdAt: null }))].map(d => ({
        ...d, legacy: !d.id, headName: d.headUid ? (dir.find(e => e.uid === d.headUid)?.name || null) : null,
        members: dir.filter(e => e.department === d.name).map(member)
      })),
      unassigned: dir.filter(e => !e.department).map(member),
      hierarchy: dir.filter(e => e.active).map(member)
    });
  } catch (e) { return errorResponse(e); }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "departments.manage");
    const parsed = departmentSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data, org = user.organizationId;
    if ((await listDepartments(org)).some(x => x.name.toLowerCase() === d.name.toLowerCase())) throw new Error("CONFLICT: A department with this name already exists");
    if (d.headUid && !(await directory(org)).some(e => e.uid === d.headUid)) throw new Error("BAD_REQUEST: Department head not found");
    const ref = await db.collection("departments").add({ organizationId: org, ...d, headUid: d.headUid || null, designations: [...new Set(d.designations)], createdBy: user.uid, createdAt: FieldValue.serverTimestamp() });
    await adminAudit(request, user, "department.create", { targetName: d.name, details: { id: ref.id } });
    return NextResponse.json({ ok: true, id: ref.id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
