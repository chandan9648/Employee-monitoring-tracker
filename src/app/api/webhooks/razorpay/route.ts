import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { ipOf, rateLimit } from "@/lib/monitoring/rate-limit";
import { SUPPORTED_WEBHOOK_EVENTS, verifyWebhookSignature, webhookClaimDecision } from "@/lib/billing/core";
import { eventsCol, processWebhookEvent } from "@/lib/billing/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 1_000_000;
/** Messages stored for failed events: no secrets, no payload, bounded length. */
const safeError = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/rzp_(live|test)_[A-Za-z0-9]+/g, "rzp_***").slice(0, 300);

/**
 * Razorpay webhook. The signature is verified against the raw body with RAZORPAY_WEBHOOK_SECRET before anything
 * is parsed. Each event ID is claimed in `billing_events` inside a transaction, so a redelivered or concurrent
 * duplicate is acknowledged without being processed twice. Failures return 500 so Razorpay retries the delivery.
 */
export async function POST(request: NextRequest) {
  try { rateLimit(`webhook:${ipOf(request)}`, 600); } catch { return NextResponse.json({ error: "Too many requests" }, { status: 429 }); }
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) { console.error("Razorpay webhook received but RAZORPAY_WEBHOOK_SECRET is not set"); return NextResponse.json({ error: "Not configured" }, { status: 503 }); }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  const signature = request.headers.get("x-razorpay-signature") || "";
  if (!verifyWebhookSignature(raw, signature, secret)) {
    console.warn("Razorpay webhook rejected: invalid signature", { ip: ipOf(request) });
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let body: { event?: string; payload?: Record<string, { entity?: { id?: string } }> };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const eventType = String(body.event || "unknown");
  const headerId = request.headers.get("x-razorpay-event-id") || "";
  const eventId = (/^[A-Za-z0-9_-]{1,100}$/.test(headerId) ? headerId : `sha_${createHash("sha256").update(raw).digest("hex")}`);
  const ref = eventsCol().doc(eventId);

  // Claim the event (idempotency). Processed/ignored → duplicate. Processing for < 2 min → another delivery is on it.
  const claim = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.data();
    const decision = webhookClaimDecision(d && { processingStatus: d.processingStatus, updatedAtMs: (d.updatedAt as Timestamp | undefined)?.toMillis?.() ?? null }, Date.now());
    if (decision !== "claim") return decision;
    tx.set(ref, {
      eventId, eventType, processingStatus: "processing", attempts: FieldValue.increment(1),
      subscriptionId: body.payload?.subscription?.entity?.id || null, paymentId: body.payload?.payment?.entity?.id || null,
      ...(d ? {} : { receivedAt: FieldValue.serverTimestamp() }), updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return "claimed";
  });
  if (claim !== "claimed") return NextResponse.json({ ok: true, duplicate: true });

  if (!(SUPPORTED_WEBHOOK_EVENTS as readonly string[]).includes(eventType)) {
    await ref.set({ processingStatus: "ignored", processedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), note: "Unsupported event" }, { merge: true });
    return NextResponse.json({ ok: true, ignored: true });
  }
  try {
    const r = await processWebhookEvent(body as Parameters<typeof processWebhookEvent>[0]);
    await ref.set({
      processingStatus: r.status, processedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), error: null,
      companyId: r.companyId || null, subscriptionId: r.subscriptionId || null, paymentId: r.paymentId || null, note: r.note || null
    }, { merge: true });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("Razorpay webhook processing failed", { eventId, eventType, error: safeError(e) });
    await ref.set({ processingStatus: "failed", error: safeError(e), failedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {});
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
