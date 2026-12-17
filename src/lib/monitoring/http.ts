import { NextResponse } from "next/server";
import { RateLimitError } from "@/lib/monitoring/rate-limit";

export function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
  // Firestore reports a missing composite index as FAILED_PRECONDITION with a one-click create link.
  const indexUrl = message.match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0];
  if (indexUrl && message.includes("index")) {
    console.error(error);
    return NextResponse.json({ error: "A Firestore index is missing. Create it from the link, wait 1–2 minutes, then reload.", indexUrl }, { status: 503 });
  }
  // Thrown as new Error("BAD_REQUEST: <reason>") by handlers for validation problems found after Zod.
  if (message.startsWith("BAD_REQUEST: ")) return NextResponse.json({ error: message.slice(13) }, { status: 400 });
  if (message.startsWith("CONFLICT: ")) return NextResponse.json({ error: message.slice(10) }, { status: 409 });
  // Office GPS verification is switched on and the employee has no fresh verified location.
  if (message.startsWith("LOCATION_REQUIRED: ")) return NextResponse.json({ error: message.slice(19), code: "LOCATION_REQUIRED" }, { status: 428 });
  // Subscription guard (paid features) and employee-limit enforcement.
  if (message.startsWith("SUBSCRIPTION_REQUIRED: ")) return NextResponse.json({ error: message.slice(23), code: "SUBSCRIPTION_INACTIVE" }, { status: 402 });
  if (message.startsWith("SEAT_LIMIT: ")) return NextResponse.json({ error: message.slice(12), code: "EMPLOYEE_LIMIT_REACHED" }, { status: 403 });
  // Organization owner who signed up but has not confirmed their email address yet.
  if (message === "EMAIL_NOT_VERIFIED") return NextResponse.json({ error: "Verify your email address to continue.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
  // Account restricted to approved networks (Allowed IP addresses on the employee) and called from another one.
  if (message.startsWith("IP_NOT_ALLOWED:")) return NextResponse.json({ error: `This account can only be used from approved networks. Your current IP address (${message.slice(15)}) isn’t on the list — ask your admin to add it.`, code: "IP_NOT_ALLOWED", ip: message.slice(15) }, { status: 403 });
  if (message === "ORGANIZATION_SUSPENDED") return NextResponse.json({ error: "This organization is suspended. Contact support.", code: "ORGANIZATION_SUSPENDED" }, { status: 403 });
  if (message === "BILLING_NOT_CONFIGURED") return NextResponse.json({ error: "Payments are not configured on the server yet (Razorpay keys missing)." }, { status: 503 });
  // Razorpay API errors (descriptions are safe to show; they never contain keys).
  if (error instanceof Error && error.name === "RazorpayError") {
    console.error("Razorpay error:", message);
    return NextResponse.json({ error: `Payment provider: ${message}` }, { status: 502 });
  }
  if (error instanceof RateLimitError || message === "RATE_LIMITED") {
    const retry = error instanceof RateLimitError ? error.retryAfter : 60;
    return NextResponse.json({ error: `Too many requests. Try again in ${retry} s.` }, { status: 429, headers: { "Retry-After": String(retry) } });
  }
  const status = message === "UNAUTHORIZED" ? 401 :
    message === "FORBIDDEN" ? 403 :
    message === "NOT_FOUND" ? 404 :
    message.includes("Invalid") ? 400 : 500;
  // Log unexpected failures server-side.
  if (status === 500) console.error(error);
  return NextResponse.json({ error: status === 500 ? "Request failed" : message }, { status });
}
