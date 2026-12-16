import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { profilePatchSchema, zodMessage } from "@/lib/employee/schemas";
import { audit, getProfile, getEmployeeSettings } from "@/lib/employee/server";

export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const [profile, settings] = await Promise.all([getProfile(user), getEmployeeSettings(user)]);
    const { leaveQuota: _q, currentSessionId: _c, ...rest } = profile;
    void _q; void _c;
    return NextResponse.json({ profile: rest, shift: settings.shift });
  } catch (e) { return errorResponse(e); }
}

// Employees may change only their phone number and photo. Role, organization, department and
// everything that affects permissions are set by admins and ignored here.
export async function PATCH(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = profilePatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    if (parsed.data.phone !== undefined) patch.phone = parsed.data.phone;
    if (parsed.data.photo !== undefined) patch.photo = parsed.data.photo || null;
    await db.collection("employees").doc(user.uid).set(patch, { merge: true });
    await audit(user, "profile.update", { fields: Object.keys(parsed.data) });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
