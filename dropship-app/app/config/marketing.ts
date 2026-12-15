// Marketing content for the public landing page (app/components/views/LandingView.tsx).
//
// HONESTY RULE: everything here must be true today. No invented testimonials,
// customer counts, ratings, revenue claims, press logos or "trusted by" logos.
// Plan names, prices and limits come from app/lib/billing.ts so the landing
// page can never drift from what Shopify actually charges.

import {
  ANNUAL_MONTHS_CHARGED,
  CURRENCY,
  PLAN_FEATURE_LABEL,
  PLAN_ORDER,
  PLANS,
  annualSaving,
  chargeAmount,
  effectiveMonthlyPrice,
  type BillingCycle,
  type PlanDefinition,
  type PlanFeature,
  type PlanTier,
} from "../lib/billing";

/* -------------------------------------------------------------------------- */
/* Calls to action                                                            */
/* -------------------------------------------------------------------------- */

/** The one primary label, used everywhere a visitor can start (DESIGN.md, Conversion rule 2). */
export const PRIMARY_CTA_LABEL = "Add to Shopify, it's free";
/** Short form for tight spaces (sticky nav). */
export const PRIMARY_CTA_SHORT = "Install free";

/**
 * Reassurance shown under the hero and final calls to action. Each line must be
 * true. Do not add a time claim ("2-minute setup") without the owner's sign-off.
 */
export const REASSURANCE: string[] = ["Free plan", "No credit card", "Billed through Shopify"];

/* -------------------------------------------------------------------------- */
/* Trust strip: product facts only                                            */
/* -------------------------------------------------------------------------- */

export interface TrustFact {
  title: string;
  body: string;
  icon: "store" | "key" | "check" | "globe" | "tag";
}

export const TRUST_FACTS: TrustFact[] = [
  {
    title: "Built on Shopify's official APIs",
    body: "Products, orders and fulfilments go through the Shopify Admin API.",
    icon: "store",
  },
  {
    title: "Shopify sign-in",
    body: "You approve access in Shopify. DropFlow never sees your password.",
    icon: "key",
  },
  {
    title: "Billed through Shopify",
    body: "Plans appear on your Shopify invoice. No separate card on file.",
    icon: "tag",
  },
  {
    title: "Your data stays yours",
    body: "GDPR webhooks are handled. Ask Shopify to erase your store and DropFlow deletes it.",
    icon: "check",
  },
];

/* -------------------------------------------------------------------------- */
/* Testimonials                                                               */
/* -------------------------------------------------------------------------- */

export interface Testimonial {
  /** The merchant's exact words, with their written permission. */
  quote: string;
  name: string;
  /** Store name or role, e.g. "Founder, Northwind Goods". */
  role: string;
  /** Optional public store URL, so the quote can be checked. */
  storeUrl?: string;
}

/**
 * OWNER: add REAL quotes from real merchants here, with their permission.
 * Never invent or paraphrase one. While this list is empty the testimonials
 * section on the landing page renders nothing at all.
 */
export const TESTIMONIALS: Testimonial[] = [];

/* -------------------------------------------------------------------------- */
/* Pricing (derived from app/lib/billing.ts)                                  */
/* -------------------------------------------------------------------------- */

export interface MarketingPlan {
  tier: PlanTier;
  name: string;
  tagline: string;
  recommended: boolean;
  free: boolean;
  highlights: string[];
  features: { feature: PlanFeature; label: string; included: boolean }[];
  /** Price per month for the cycle (annual is the yearly charge spread over 12). */
  perMonth: (cycle: BillingCycle) => number;
  /** What Shopify charges per interval for the cycle. */
  charge: (cycle: BillingCycle) => number;
  /** Saving of annual against twelve monthly payments. */
  annualSaving: number;
}

function toMarketingPlan(plan: PlanDefinition): MarketingPlan {
  return {
    tier: plan.tier,
    name: plan.name,
    tagline: plan.tagline,
    recommended: plan.recommended === true,
    free: plan.monthlyPrice === 0,
    highlights: plan.highlights,
    features: (Object.keys(PLAN_FEATURE_LABEL) as PlanFeature[]).map((feature) => ({
      feature,
      label: PLAN_FEATURE_LABEL[feature],
      included: plan.features[feature],
    })),
    perMonth: (cycle) => effectiveMonthlyPrice(plan.tier, cycle),
    charge: (cycle) => chargeAmount(plan.tier, cycle),
    annualSaving: annualSaving(plan.tier),
  };
}

export const MARKETING_PLANS: MarketingPlan[] = PLAN_ORDER.map((tier) => toMarketingPlan(PLANS[tier]));

export const PRICING_CURRENCY = CURRENCY;

/** "2 months free" when billed annually (12 minus the months charged). */
export const ANNUAL_FREE_MONTHS = 12 - ANNUAL_MONTHS_CHARGED;
