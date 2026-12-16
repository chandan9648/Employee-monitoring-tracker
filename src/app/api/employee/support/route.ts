import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { listOrgMembers, toMs } from "@/lib/monitoring/members";
import { supportSchema, zodMessage } from "@/lib/employee/schemas";
import { audit, getProfile, getEmployeeSettings, notify } from "@/lib/employee/server";

// The caller's tickets, plus who to contact in HR (from settings, else the organization's HR accounts).
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const [snap, settings] = await Promise.all([
      db.collection("support_tickets").where("organizationId", "==", user.organizationId).where("employeeId", "==", user.employeeId).get(),
      getEmployeeSettings(user)
    ]);
    const tickets = snap.docs.map(d => {
      const x = d.data();
      return { id: d.id, number: x.number || d.id.slice(0, 6).toUpperCase(), category: x.category, subject: x.subject, description: x.description, priority: x.priority, status: x.status, relatedDate: x.relatedDate || null, response: x.response || null, createdAt: toMs(x.createdAt), updatedAt: toMs(x.updatedAt) };
    }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const hrContacts = settings.hrContact ? [settings.hrContact]
      : (await listOrgMembers(user.organizationId)).filter(m => m.role === "hr" && !m.disabled).map(m => ({ name: m.name || "HR", email: m.email, phone: m.phone }));
    return NextResponse.json({ tickets, hrContacts });
  } catch (e) { return errorResponse(e); }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = supportSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const profile = await getProfile(user);
    const ref = db.collection("support_tickets").doc();
    const number = `T-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    await ref.set({
      organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid, employeeName: profile.name || profile.email, employeeEmail: profile.email,
      number, ...parsed.data, relatedDate: parsed.data.relatedDate || null, status: "open", response: null,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    await Promise.all([
      audit(user, "support.create", { ticketId: ref.id, category: parsed.data.category }),
      notify(user, { type: "support", title: `Ticket ${number} created`, body: parsed.data.subject, link: "/me/support" })
    ]);
    return NextResponse.json({ ok: true, id: ref.id, number }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
