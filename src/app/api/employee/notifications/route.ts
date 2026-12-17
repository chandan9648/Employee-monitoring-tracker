import { NextRequest, NextResponse } from "next/server";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { db } from "@/lib/firebase/admin";
import { requireEmployee, type UserContext } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { orgDateParts } from "@/lib/monitoring/summary";
import { reminderSchema, zodMessage } from "@/lib/employee/schemas";
import { expiryFrom, pruneLoaded } from "@/lib/notifications/retention";
import { getEmployeeSettings, listLeaves, listTasks, notify, syncNotifications } from "@/lib/employee/server";

const mine = (user: UserContext) => db.collection("notifications").where("organizationId", "==", user.organizationId).where("employeeId", "==", user.employeeId);

// ?count=1 → unread count only (cheap, for the bell). Otherwise the latest 100 notifications.
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    if (new URL(request.url).searchParams.get("count")) {
      const agg = await mine(user).where("read", "==", false).count().get();
      return NextResponse.json({ unread: agg.data().count });
    }
    const [settings, tasks, leaves] = await Promise.all([getEmployeeSettings(user), listTasks(user), listLeaves(user)]);
    await syncNotifications(user, settings, tasks, leaves).catch(e => console.error("notification sync failed", e));
    try {
      // Uses the (organizationId, employeeId, createdAt desc) index from firestore.indexes.json.
      const snap = await mine(user).orderBy("createdAt", "desc").limit(100).get();
      const visible = await pruneLoaded(snap.docs); // read ones are deleted 24 h after being read
      const items = visible.map(d => { const x = d.data(); return { id: d.id, type: x.type, title: x.title, body: x.body, link: x.link || null, read: !!x.read, createdAt: toMs(x.createdAt) }; });
      return NextResponse.json({ notifications: items, unread: items.filter(n => !n.read).length });
    } catch (e) {
      const indexUrl = (e instanceof Error ? e.message : "").match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0];
      if (!indexUrl) throw e;
      return NextResponse.json({ error: "Notifications need a Firestore index. Create it from the link, wait 1–2 minutes, then reload.", indexUrl }, { status: 503 });
    }
  } catch (e) { return errorResponse(e); }
}

// Marks every unread notification as read; each is deleted 24 hours later.
export async function PATCH(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const snap = await mine(user).where("read", "==", false).limit(450).get();
    const batch = db.batch();
    const now = Date.now();
    snap.docs.forEach(d => batch.update(d.ref, { read: true, readAt: new Date(now), expireAt: expiryFrom(now) }));
    if (!snap.empty) await batch.commit();
    return NextResponse.json({ ok: true, updated: snap.size });
  } catch (e) { return errorResponse(e); }
}

// Records an idle or break-limit reminder raised by the employee's own browser (at most one per type per hour).
export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = reminderSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const { type, minutes, breakType } = parsed.data;
    const p = orgDateParts(new Date());
    await notify(user, type === "idle"
      ? { type: "idle", title: "You’ve been idle", body: `No activity for ${minutes} minutes. Start a break if you’re stepping away.`, link: "/me/breaks" }
      : { type: "break", title: "Break limit reached", body: `Your ${breakType || ""} break has passed ${minutes} minutes.`.replace("  ", " "), link: "/me/breaks" },
      `${type}_${p.date}_${p.hour}`);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
