import type { FreePlan, PublicPlan } from "@/components/billing/PricingCards";

export type BillingState = {
  companyId: string; companyName: string; ownerId: string | null; planId: string | null; subscriptionStatus: string; employeeLimit: number | null;
  billingCycle: "monthly" | "yearly" | null; planAmount: number | null; razorpayCustomerId: string | null; razorpaySubscriptionId: string | null;
  pendingSubscriptionId: string | null; currentPeriodStart: number | null; currentPeriodEnd: number | null; nextChargeAt: number | null; startAt: number | null;
  trialEndsAt: number | null; trialUsed: boolean; pendingSince: number | null; cancelAtCycleEnd: boolean;
  pendingChange: { planId: string; billingCycle: string; effectiveAt: number | null; requestedAt: number | null } | null;
  lastPaymentFailedAt: number | null; createdAt: number | null; updatedAt: number | null;
};
export type Access = { allowed: boolean; canAddEmployees: boolean; effectiveStatus: string; reason: string; accessUntil: number | null };
export type SubRow = { id: string; planId: string | null; billingCycle: string | null; status: string; planAmount: number | null; isTrial: boolean; trialEndsAt: number | null; startAt: number | null; currentPeriodStart: number | null; currentPeriodEnd: number | null; chargeAt: number | null; cancelAtCycleEnd: boolean; paidCount: number; createdAt: number | null; shortUrl: string | null };
export type PaymentRow = { id: string; companyId: string; razorpayPaymentId: string; razorpaySubscriptionId: string; amount: number; currency: string; status: string; method: string | null; invoiceId: string | null; errorDescription: string | null; paymentDate: number | null };
export type AuditRow = { id: string; companyId: string; action: string; previousPlan: string | null; newPlan: string | null; performedBy: string; details: Record<string, unknown>; timestamp: number | null };

export type BillingResp = {
  billing: BillingState; access: Access; seatsUsed: number; plan: PublicPlan | null; pendingChangePlan: PublicPlan | null;
  pendingSubscription: SubRow | null; currentSubscription: SubRow | null; subscriptions: SubRow[]; payments: PaymentRow[]; audit: AuditRow[];
  plans: PublicPlan[]; trial: { eligible: boolean; reason: string | null; days: number }; freePlan: FreePlan; canManage: boolean; configured: boolean; testMode: boolean;
};
