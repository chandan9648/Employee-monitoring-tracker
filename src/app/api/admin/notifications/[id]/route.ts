import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { requireAdminPerm } from "@/lib/admin/server";
import { expiryFrom } from "@/lib/notifications/retention";

// Marks an admin notification read/unread for the caller. The first read starts its 24-hour deletion clock;
// if every admin marks it unread again, the clock is cleared.

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "notifications.view", { billingExempt: true });
    const { id } = await params;
    const parsed = z.object({ read: z.boolean() }).safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const ref = db.collection("notifications").doc(id);
    const n = (await ref.get()).data();
    if (!n || n.organizationId !== user.organizationId || n.audience !== "admins") throw new Error("NOT_FOUND");
    const others = ((n.readBy || []) as string[]).filter(u => u !== user.uid);
    await ref.update(parsed.data.read
      ? { readBy: FieldValue.arrayUnion(user.uid), ...(!n.expireAt && { expireAt: expiryFrom(Date.now()) }) }
      : { readBy: FieldValue.arrayRemove(user.uid), ...(!others.length && { expireAt: FieldValue.delete() }) });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
