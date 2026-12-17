import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { ipOf, rateLimit } from "@/lib/monitoring/rate-limit";
import { zodError } from "@/lib/admin/schemas";
import { inviteAcceptSchema } from "@/lib/organization/schemas";
import { acceptInvite, previewInvite } from "@/lib/organization/server";

// Public: the invitation link's token is the only credential. The organization and role come from the stored
// invitation (looked up by the token and checked against its hashed secret), never from the request.

export async function GET(request: NextRequest) {
  try {
    rateLimit(`invite:${ipOf(request)}`, 30, 15 * 60_000);
    return NextResponse.json(await previewInvite(new URL(request.url).searchParams.get("token") || ""));
  } catch (e) { return errorResponse(e); }
}

export async function POST(request: NextRequest) {
  try {
    rateLimit(`invite-accept:${ipOf(request)}`, 10, 15 * 60_000);
    const parsed = inviteAcceptSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const r = await acceptInvite(parsed.data.token, parsed.data.name, parsed.data.password);
    return NextResponse.json({ ok: true, email: r.email, role: r.role }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
