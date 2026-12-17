import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { requireAdminPerm } from "@/lib/admin/server";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "notifications.view", { billingExempt: true });
    const { id } = await params;
    const parsed = z.object({ read: z.boolean() }).safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const ref = db.collection("notifications").doc(id);
    const n = (await ref.get()).data();
    if (!n || n.organizationId !== user.organizationId || n.audience !== "admins") throw new Error("NOT_FOUND");
    await ref.update({ readBy: parsed.data.read ? FieldValue.arrayUnion(user.uid) : FieldValue.arrayRemove(user.uid) });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
