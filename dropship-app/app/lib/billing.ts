// DropFlow plans, feature flags and the Shopify Billing configuration.
//
// Client-safe: no server imports at runtime (the BillingInterval import is
// type-only), so views can read plan definitions too.
//
// Wiring (shopify.server.ts):
//   import { BILLING_CONFIG } from "./lib/billing";
//   shopifyApp({ ..., billing: BILLING_CONFIG });
//
// Shopify names each app subscription after its billing plan key, so the
// keys below ("Pro Monthly", ...) are also what merchants see on their
// invoice and what billing.check() returns in `appSubscriptions[].name`.

import type { BillingInterval } from "@shopify/shopify-app-react-router/server";

// ---------------------------------------------------------------------------
// Tiers and features
// ---------------------------------------------------------------------------

export type PlanTier = "starter" | "pro" | "scale";
export type BillingCycle = "monthly" | "annual";

export type PlanFeature =
  | "autoOrderAliexpress"
  | "aiCopy"
  | "autoSync"
  | "prioritySupport";

export const PLAN_FEATURE_LABEL: Record<PlanFeature, string> = {
  autoOrderAliexpress: "Auto-order on AliExpress",
  aiCopy: "AI product copy",
  autoSync: "Automatic price and stock sync",
  prioritySupport: "Priority support",
};

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  tagline: string;
  /** Monthly price in USD; 0 for the free tier. */
  monthlyPrice: number;
  /** Product imports allowed per calendar month; null means unlimited. */
  importsPerMonth: number | null;
  /** AI rewrites or translations allowed per calendar month; 0 when the plan has no AI copy. */
  aiRewritesPerMonth: number;
  features: Record<PlanFeature, boolean>;
  /** Short highlights shown on the plan card. */
  highlights: string[];
  recommended?: boolean;
}

export const CURRENCY = "USD";

/** Annual billing is ten monthly payments: two months free. */
export const ANNUAL_MONTHS_CHARGED = 10;

export const PLANS: Record<PlanTier, PlanDefinition> = {
  starter: {
    tier: "starter",
    name: "Starter",
    tagline: "Try DropFlow on a few products.",
    monthlyPrice: 0,
    importsPerMonth: 100,
    aiRewritesPerMonth: 0,
    features: {
      autoOrderAliexpress: false,
      aiCopy: false,
      autoSync: false,
      prioritySupport: false,
    },
    highlights: [
      "100 imports a month",
      "AliExpress, Alibaba and Temu",
      "Pricing rules and push to Shopify",
      "Manual order fulfilment",
    ],
  },
  pro: {
    tier: "pro",
    name: "Pro",
    tagline: "For a store that is starting to sell.",
    monthlyPrice: 9.99,
    importsPerMonth: 500,
    aiRewritesPerMonth: 50,
    features: {
      autoOrderAliexpress: true,
      aiCopy: true,
      autoSync: false,
      prioritySupport: false,
    },
    highlights: [
      "500 imports a month",
      "Auto-order on AliExpress",
      "AI product titles and descriptions",
      "50 AI rewrites a month",
      "Everything in Starter",
    ],
    recommended: true,
  },
  scale: {
    tier: "scale",
    name: "Scale",
    tagline: "For catalogues that never sit still.",
    monthlyPrice: 18.99,
    importsPerMonth: null,
    aiRewritesPerMonth: 100,
    features: {
      autoOrderAliexpress: true,
      aiCopy: true,
      autoSync: true,
      prioritySupport: true,
    },
    highlights: [
      "Unlimited imports",
      "Automatic price and stock sync",
      "Priority support",
      "100 AI rewrites a month",
      "Everything in Pro",
    ],
  },
};

export const PLAN_ORDER: PlanTier[] = ["starter", "pro", "scale"];

export function tierRank(tier: PlanTier): number {
  return PLAN_ORDER.indexOf(tier);
}

// ---------------------------------------------------------------------------
// Billing plan keys (one per paid tier and cycle)
// ---------------------------------------------------------------------------

export const BILLING_PLANS = {
  PRO_MONTHLY: "Pro Monthly",
  PRO_ANNUAL: "Pro Annual",
  SCALE_MONTHLY: "Scale Monthly",
  SCALE_ANNUAL: "Scale Annual",
} as const;

export type BillingPlanKey = (typeof BILLING_PLANS)[keyof typeof BILLING_PLANS];

interface PlanKeyInfo {
  tier: Exclude<PlanTier, "starter">;
  cycle: BillingCycle;
}

const PLAN_KEY_INFO: Record<BillingPlanKey, PlanKeyInfo> = {
  [BILLING_PLANS.PRO_MONTHLY]: { tier: "pro", cycle: "monthly" },
  [BILLING_PLANS.PRO_ANNUAL]: { tier: "pro", cycle: "annual" },
  [BILLING_PLANS.SCALE_MONTHLY]: { tier: "scale", cycle: "monthly" },
  [BILLING_PLANS.SCALE_ANNUAL]: { tier: "scale", cycle: "annual" },
};

export const PAID_PLAN_KEYS = Object.keys(PLAN_KEY_INFO) as BillingPlanKey[];

export function isPaidPlanKey(value: unknown): value is BillingPlanKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PLAN_KEY_INFO, value);
}

export function planKeyFor(tier: Exclude<PlanTier, "starter">, cycle: BillingCycle): BillingPlanKey {
  if (tier === "pro") return cycle === "annual" ? BILLING_PLANS.PRO_ANNUAL : BILLING_PLANS.PRO_MONTHLY;
  return cycle === "annual" ? BILLING_PLANS.SCALE_ANNUAL : BILLING_PLANS.SCALE_MONTHLY;
}

export function planKeyInfo(key: BillingPlanKey): PlanKeyInfo {
  return PLAN_KEY_INFO[key];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** What Shopify charges per billing interval for a tier and cycle. */
export function chargeAmount(tier: PlanTier, cycle: BillingCycle): number {
  const monthly = PLANS[tier].monthlyPrice;
  return cycle === "annual" ? round2(monthly * ANNUAL_MONTHS_CHARGED) : monthly;
}

/** Effective monthly price (annual charge spread over 12 months). */
export function effectiveMonthlyPrice(tier: PlanTier, cycle: BillingCycle): number {
  if (cycle === "monthly") return PLANS[tier].monthlyPrice;
  // Floor to the cent so the advertised per-month figure never overstates the charge.
  return Math.floor((chargeAmount(tier, "annual") / 12) * 100) / 100;
}

/** Saving of annual billing against twelve monthly payments. */
export function annualSaving(tier: PlanTier): number {
  return round2(PLANS[tier].monthlyPrice * 12 - chargeAmount(tier, "annual"));
}

// ---------------------------------------------------------------------------
// shopifyApp({ billing }) configuration
// ---------------------------------------------------------------------------

/** Line-item billing plan, structurally identical to shopify-api's BillingConfigSubscriptionLineItemPlan. */
interface SubscriptionPlanConfig {
  lineItems: Array<{
    amount: number;
    currencyCode: string;
    interval: BillingInterval.Every30Days | BillingInterval.Annual;
  }>;
}

// BillingInterval is a string enum; values are spelled out so this module has
// no runtime dependency on the server package.
const EVERY_30_DAYS = "EVERY_30_DAYS" as BillingInterval.Every30Days;
const ANNUAL = "ANNUAL" as BillingInterval.Annual;

function subscriptionPlan(tier: Exclude<PlanTier, "starter">, cycle: BillingCycle): SubscriptionPlanConfig {
  return {
    lineItems: [
      {
        amount: chargeAmount(tier, cycle),
        currencyCode: CURRENCY,
        interval: cycle === "annual" ? ANNUAL : EVERY_30_DAYS,
      },
    ],
  };
}

/** Pass as `billing` to shopifyApp() in app/shopify.server.ts. */
export const BILLING_CONFIG = {
  [BILLING_PLANS.PRO_MONTHLY]: subscriptionPlan("pro", "monthly"),
  [BILLING_PLANS.PRO_ANNUAL]: subscriptionPlan("pro", "annual"),
  [BILLING_PLANS.SCALE_MONTHLY]: subscriptionPlan("scale", "monthly"),
  [BILLING_PLANS.SCALE_ANNUAL]: subscriptionPlan("scale", "annual"),
} satisfies Record<BillingPlanKey, SubscriptionPlanConfig>;

// ---------------------------------------------------------------------------
// Entitlements
// ---------------------------------------------------------------------------

/**
 * Resolve a tier from anything that names a plan: a tier id ("pro"), a
 * billing plan key ("Pro Annual"), or nothing (the free Starter tier).
 */
export function tierOf(planName: string | null | undefined): PlanTier {
  if (!planName) return "starter";
  if (isPaidPlanKey(planName)) return PLAN_KEY_INFO[planName].tier;
  const lower = planName.trim().toLowerCase();
  return (PLAN_ORDER as string[]).includes(lower) ? (lower as PlanTier) : "starter";
}

/** Whether a plan includes a feature. Unknown or missing plans get Starter. */
export function hasFeature(planName: string | null | undefined, feature: PlanFeature): boolean {
  return PLANS[tierOf(planName)].features[feature] === true;
}

/** Monthly import allowance; null means unlimited. */
export function importLimit(planName: string | null | undefined): number | null {
  return PLANS[tierOf(planName)].importsPerMonth;
}

/** Whether `count` more imports fit under the plan given what was used this month. */
export function canImport(planName: string | null | undefined, usedThisMonth: number, count = 1): boolean {
  const limit = importLimit(planName);
  return limit === null || usedThisMonth + count <= limit;
}

/** Monthly AI rewrite/translate allowance; 0 when the plan has no AI copy. */
export function aiRewriteLimit(planName: string | null | undefined): number {
  return PLANS[tierOf(planName)].aiRewritesPerMonth;
}

/** Whether `count` more AI rewrites fit under the plan given what was used this month. */
export function canUseAiRewrite(planName: string | null | undefined, usedThisMonth: number, count = 1): boolean {
  return usedThisMonth + count <= aiRewriteLimit(planName);
}

/** Cheapest tier that unlocks a feature, for upgrade prompts. */
export function minimumTierFor(feature: PlanFeature): PlanTier {
  return PLAN_ORDER.find((t) => PLANS[t].features[feature]) ?? "scale";
}

// ---------------------------------------------------------------------------
// Resolving the current plan from billing.check()
// ---------------------------------------------------------------------------

/** The subset of shopify-api's AppSubscription that this module reads. */
export interface SubscriptionLike {
  id: string;
  name: string;
  status?: string;
  test?: boolean;
  trialDays?: number;
  createdAt?: string;
  currentPeriodEnd?: string;
}

export interface CurrentPlan {
  tier: PlanTier;
  planKey: BillingPlanKey | null;
  cycle: BillingCycle | null;
  subscription: {
    id: string;
    name: string;
    status: string;
    test: boolean;
    trialDays: number;
    createdAt: string | null;
    currentPeriodEnd: string | null;
  } | null;
}

/**
 * Pick the shop's plan from its active app subscriptions. If several DropFlow
 * subscriptions are somehow active, the highest tier wins.
 */
export function currentPlanFromSubscriptions(subscriptions: SubscriptionLike[] | null | undefined): CurrentPlan {
  const ours = (subscriptions ?? []).filter(
    (s) => isPaidPlanKey(s.name) && (s.status === undefined || s.status === "ACTIVE"),
  );
  ours.sort((a, b) => tierRank(tierOf(b.name)) - tierRank(tierOf(a.name)));
  const sub = ours[0];
  if (!sub || !isPaidPlanKey(sub.name)) {
    return { tier: "starter", planKey: null, cycle: null, subscription: null };
  }
  const info = PLAN_KEY_INFO[sub.name];
  return {
    tier: info.tier,
    planKey: sub.name,
    cycle: info.cycle,
    subscription: {
      id: sub.id,
      name: sub.name,
      status: sub.status ?? "ACTIVE",
      test: sub.test === true,
      trialDays: Number.isFinite(sub.trialDays) ? Number(sub.trialDays) : 0,
      createdAt: sub.createdAt ?? null,
      currentPeriodEnd: sub.currentPeriodEnd ?? null,
    },
  };
}

/** First instant of the current calendar month (UTC), the import and AI quota window. */
export function startOfBillingMonth(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** First instant of next month (UTC), when the import quota resets. */
export function nextQuotaReset(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}
