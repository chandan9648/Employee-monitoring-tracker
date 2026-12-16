import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { departmentPatchSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, invalidateDirectory, requireAdminPerm } from "@/lib/admin/server";
import { listDepartments } from "@/lib/admin/departments";

type Params = { params: Promise<{ id: string }> };
async function dept(org: string, id: string) {
  const ref = db.collection("departments").doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.organizationId !== org) throw new Error("NOT_FOUND");
  return { ref, data: snap.data()! };
}

// Edit name (members follow the rename), description, head, designations, or move employees in.
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "departments.manage");
    const { id } = await params;
    const parsed = departmentPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data, org = user.organizationId;
    const { ref, data } = await dept(org, id);
    const dir = await directory(org);
    if (d.name && d.name !== data.name && (await listDepartments(org)).some(x => x.id !== id && x.name.toLowerCase() === d.name!.toLowerCase())) throw new Error("CONFLICT: A department with this name already exists");
    if (d.headUid && !dir.some(e => e.uid === d.headUid)) throw new Error("BAD_REQUEST: Department head not found");
    const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    for (const k of ["name", "description", "headUid", "designations"] as const) if (d[k] !== undefined) patch[k] = k === "designations" ? [...new Set(d.designations)] : d[k];
    const batch = db.batch();
    batch.update(ref, patch);
    let moved = 0;
    const newName = d.name || data.name;
    if (d.name && d.name !== data.name) for (const e of dir.filter(e => e.department === data.name)) { batch.set(db.collection("employees").doc(e.uid), { department: newName }, { merge: true }); moved++; }
    for (const uid of d.addMembers || []) {
      if (!dir.some(e => e.uid === uid)) throw new Error("BAD_REQUEST: Employee not found");
      batch.set(db.collection("employees").doc(uid), { department: newName, updatedAt: FieldValue.serverTimestamp() }, { merge: true }); moved++;
    }
    await batch.commit();
    invalidateDirectory(org);
    await adminAudit(request, user, "department.update", { targetName: newName, details: { changed: Object.keys(d), employeesUpdated: moved } });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

// Deletes a department only when nobody is in it (safe delete).
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "departments.manage");
    const { id } = await params;
    const { ref, data } = await dept(user.organizationId, id);
    const members = (await directory(user.organizationId)).filter(e => e.department === data.name).length;
    if (members) throw new Error(`CONFLICT: Move the ${members} employee(s) out of ${data.name} first`);
    await ref.delete();
    await adminAudit(request, user, "department.delete", { targetName: data.name });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
