import { z } from "zod";
import { PLAN_IDS } from "@/lib/billing/core";

const planId = z.enum(PLAN_IDS);
const cycle = z.enum(["monthly", "yearly"]);
const rzpId = (prefix: string) => z.string().trim().min(5).max(64).regex(new RegExp(`^${prefix}_[A-Za-z0-9]+$`), `Invalid ${prefix} id`);

/** Start a subscription. Price, limit and the Razorpay plan always come from server-side configuration. */
/** Paid plans are paid at checkout (no trial); the free period is the separate ₹0 plan (POST /api/billing/free-trial). */
export const subscribeSchema = z.object({ planId, billingCycle: cycle }).strict();

/** Razorpay Checkout handler response, verified on the server with the key secret. */
export const verifySchema = z.object({
  razorpay_payment_id: rzpId("pay"),
  razorpay_subscription_id: rzpId("sub"),
  razorpay_signature: z.string().trim().regex(/^[a-f0-9]{64}$/, "Invalid signature")
}).strict();

export const changePlanSchema = z.object({ planId, billingCycle: cycle, when: z.enum(["now", "cycle_end"]), acknowledgeOverLimit: z.boolean().optional() }).strict();
export const cancelSchema = z.object({ when: z.enum(["now", "cycle_end"]), reason: z.string().trim().max(500).optional() }).strict();

/** Platform admin: edit a plan. Changing a price makes a new Razorpay plan for new subscribers (Razorpay plans are immutable). */
export const planPatchSchema = z.object({
  planId,
  name: z.string().trim().min(2).max(40).optional(),
  description: z.string().trim().max(200).optional(),
  monthlyPrice: z.number().int().min(1).max(10_000_000).optional(),
  yearlyPrice: z.number().int().min(1).max(100_000_000).optional(),
  employeeLimit: z.number().int().min(1).max(100_000).optional(),
  features: z.array(z.string().trim().min(1).max(100)).max(12).optional(),
  isActive: z.boolean().optional(),
  /** Link a plan created in the Razorpay Dashboard instead of letting the app create one; its amount must match. */
  monthlyRazorpayPlanId: rzpId("plan").optional(),
  yearlyRazorpayPlanId: rzpId("plan").optional()
}).strict();
