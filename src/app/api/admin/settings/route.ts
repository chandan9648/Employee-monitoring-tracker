import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { getSettings, invalidateSettings } from "@/lib/employee/server";
import { settingsPatchSchema, zodError } from "@/lib/admin/schemas";
import { ADMIN_ALERTS, adminAudit, companyRef, invalidateCompany, requireAdminPerm } from "@/lib/admin/server";

// Company information, policies (attendance, breaks, leave, monitoring) and notification preferences.
export async function GET(request: NextRequest) {
  try {
    const { user, company, perms } = await requireAdminPerm(request, ["settings.manage", "notifications.view"], { billingExempt: true });
    const policy = await getSettings(user.organizationId);
    return NextResponse.json({
      policy, alerts: ADMIN_ALERTS, canEdit: perms.includes("settings.manage"),
      company: { company: company.company, locations: company.locations, notificationPrefs: company.notificationPrefs, retentionDays: company.retentionDays, transparencyPolicy: company.transparencyPolicy, geofence: company.geofence }
    });
  } catch (e) { return errorResponse(e); }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "settings.manage", { billingExempt: true });
    const parsed = settingsPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { policy, company } = parsed.data;
    const org = user.organizationId;
    if (policy) {
      if (policy.halfDayMinHours !== undefined && policy.presentMinHours !== undefined && policy.halfDayMinHours > policy.presentMinHours) throw new Error("BAD_REQUEST: The half-day minimum can't be more than the full-day minimum");
      await db.collection("monitoring_settings").doc(org).set({ ...policy, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid }, { merge: true });
      invalidateSettings(org);
    }
    if (company) {
      const c: Record<string, unknown> = { ...company };
      if (company.notificationPrefs) c.notificationPrefs = Object.fromEntries(Object.entries(company.notificationPrefs).filter(([k]) => k in ADMIN_ALERTS));
      if (company.locations && new Set(company.locations.map(l => l.name.toLowerCase())).size !== company.locations.length) throw new Error("BAD_REQUEST: Office location names must be unique");
      await companyRef(org).set({ ...c, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid }, { merge: true });
      invalidateCompany(org);
    }
    await adminAudit(request, user, "settings.update", { details: { policy: Object.keys(policy || {}), company: Object.keys(company || {}) } });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
