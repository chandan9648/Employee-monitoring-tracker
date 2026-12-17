import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { ipOf, rateLimit } from "@/lib/monitoring/rate-limit";
import { signupSchema } from "@/lib/organization/core";
import { createOrganization } from "@/lib/organization/server";
import { zodError } from "@/lib/admin/schemas";

/**
 * Public organization registration. Creates the tenant and its owner (Super Admin) server-side; the browser then signs
 * in with the same password, sends the verification email and continues to plan activation. Nothing about the new
 * account's role or organization is taken from the request except the form fields themselves.
 */
export async function POST(request: NextRequest) {
  try {
    const ip = ipOf(request);
    rateLimit(`signup:${ip}`, 5, 3600_000);
    const body = await request.json().catch(() => null);
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error), fields: parsed.error.flatten().fieldErrors }, { status: 400 });
    const { organizationId } = await createOrganization(parsed.data, ip === "local" ? null : ip);
    return NextResponse.json({ ok: true, organizationId }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
