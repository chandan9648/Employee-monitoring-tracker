import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { ipOf, rateLimit } from "@/lib/monitoring/rate-limit";
import { freePlan, getPlans, publicPlan, trialDays, trialEnabled } from "@/lib/billing/server";

/** Public price list for the pricing page: active plans only, no Razorpay identifiers. */
export async function GET(request: NextRequest) {
  try {
    rateLimit(`ip:${ipOf(request)}`, 120);
    const plans = (await getPlans()).filter(p => p.isActive).map(publicPlan);
    return NextResponse.json({ plans, freePlan: freePlan(), trial: { enabled: trialEnabled(), days: trialDays() }, currency: "INR" });
  } catch (e) { return errorResponse(e); }
}
