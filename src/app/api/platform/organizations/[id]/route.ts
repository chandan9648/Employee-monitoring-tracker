import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/monitoring/http";
import { requirePlatformAdmin } from "@/lib/billing/server";
import { orgRef, setOrganizationStatus } from "@/lib/organization/server";
import { db } from "@/lib/firebase/admin";
import { toMs } from "@/lib/monitoring/members";
import { FieldValue } from "firebase-admin/firestore";

type Ctx = { params: Promise<{ id: string }> };

/** Master Admin: one organization's profile and every account in it (name, email, role, status). */
export async function GET(request: NextRequest, { params }: Ctx) {
  try {
    await requirePlatformAdmin(request);
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("NOT_FOUND");
    const [o, emps] = await Promise.all([orgRef(id).get(), db.collection("employees").where("organizationId", "==", id).get()]);
    if (!o.exists && emps.empty) throw new Error("NOT_FOUND");
    const x = o.data() || {};
    const members = emps.docs.map(d => {
      const e = d.data();
      return { uid: d.id, employeeId: e.employeeId || null, name: e.name || "", email: e.email || "", phone: e.phone || "", role: e.role || "employee", department: e.department || "", designation: e.designation || "", active: e.active !== false && !e.deleted, createdAt: toMs(e.createdAt) };
    }).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
    return NextResponse.json({
      organization: { id, name: x.organizationName || null, status: x.status || "active", email: x.email || null, mobile: x.mobileNumber || null, website: x.website || null, industry: x.industry || null, companySize: x.companySize || null, address: x.address || null, createdAt: toMs(x.createdAt) },
      members
    });
  } catch (e) { return errorResponse(e); }
}
const body = z.object({ status: z.enum(["active", "suspended"]), reason: z.string().trim().max(300).default("") });

/** Platform admins suspend or reactivate an organization. Data is never deleted; members are refused while suspended. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const admin = await requirePlatformAdmin(request);
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("NOT_FOUND");
    if (id === admin.organizationId) throw new Error("BAD_REQUEST: You can't suspend your own organization");
    const parsed = body.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    const [o, c] = await Promise.all([orgRef(id).get(), db.collection("company_settings").doc(id).get()]);
    if (!o.exists && !c.exists) throw new Error("NOT_FOUND");
    await setOrganizationStatus(id, parsed.data.status);
    await db.collection("audit_logs").add({
      organizationId: id, actorUid: admin.uid, actorName: admin.name || admin.email || admin.uid, actorEmail: admin.email || null, actorRole: "platform_admin",
      action: `organization.${parsed.data.status === "suspended" ? "suspend" : "reactivate"}`, category: "organization", targetType: "organization", targetId: id,
      targetName: o.data()?.organizationName || null, result: "success", details: { reason: parsed.data.reason }, at: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ ok: true, status: parsed.data.status });
  } catch (e) { return errorResponse(e); }
}
