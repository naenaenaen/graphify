// Server-side plan resolution and entitlement checks.
//
// The plan itself lives in Shopify Billing (BILLING_CONFIG in ./billing.ts,
// wired into shopifyApp() in ../shopify.server.ts). These helpers read it and
// turn it into what routes need: the tier, its features and the import quota.
//
// Failure policy: if the plan can't be read (billing not configured, Shopify
// briefly unavailable), the shop is treated as Starter. That never unlocks a
// paid feature by mistake, and Starter is still a working free plan.

import type { AppSubscription, BillingCheckResponseObject } from "@shopify/shopify-api";

import db from "../db.server";
import { authenticate, unauthenticated } from "../shopify.server";
import {
  PAID_PLAN_KEYS,
  PLANS,
  PLAN_ORDER,
  tierRank,
  canImport as fitsQuota,
  canUseAiRewrite,
  currentPlanFromSubscriptions,
  minimumTierFor,
  nextQuotaReset,
  startOfBillingMonth,
  type PlanFeature,
  type PlanTier,
  type SubscriptionLike,
} from "./billing";

/** Charges outside production are Shopify test charges; check them the same way. */
const IS_TEST = process.env.NODE_ENV !== "production";

/** Where every upgrade prompt points. */
export const UPGRADE_HREF = "/app/billing";

/** The subset of the billing context this module calls, with plain string plan keys. */
export interface BillingCheckApi {
  check(options: { plans?: string[]; isTest?: boolean }): Promise<BillingCheckResponseObject>;
}

export interface ShopPlan {
  key: PlanTier;
  name: string;
  features: Record<PlanFeature, boolean>;
  /** Imports allowed per calendar month (UTC); null means unlimited. */
  importsPerMonth: number | null;
  /** AI rewrites or translations allowed per calendar month (UTC); 0 without AI copy. */
  aiRewritesPerMonth: number;
}

function planFor(tier: PlanTier): ShopPlan {
  const p = PLANS[tier];
  return {
    key: tier,
    name: p.name,
    features: { ...p.features },
    importsPerMonth: p.importsPerMonth,
    aiRewritesPerMonth: p.aiRewritesPerMonth,
  };
}

export const STARTER_PLAN: ShopPlan = planFor("starter");

function isBillingApi(value: unknown): value is BillingCheckApi {
  return typeof value === "object" && value !== null && typeof (value as BillingCheckApi).check === "function";
}

/**
 * The shop's current plan. Pass the `billing` object from
 * `authenticate.admin(request)` when you already have it, or the request
 * itself. Anything that goes wrong resolves to Starter.
 */
export async function getPlan(source: Request | BillingCheckApi | unknown): Promise<ShopPlan> {
  try {
    let api: BillingCheckApi;
    if (source instanceof Request) {
      const { billing } = await authenticate.admin(source);
      api = billing as unknown as BillingCheckApi;
    } else if (isBillingApi(source)) {
      api = source;
    } else {
      return STARTER_PLAN;
    }
    const check = await api.check({ plans: PAID_PLAN_KEYS, isTest: IS_TEST });
    return planFor(currentPlanFromSubscriptions(check.appSubscriptions as AppSubscription[]).tier);
  } catch (e) {
    // authenticate.admin throws redirect Responses (re-auth, bounce); those must propagate.
    if (e instanceof Response) throw e;
    console.error("Plan check failed; treating the shop as Starter.", e instanceof Error ? e.message : e);
    return STARTER_PLAN;
  }
}

const ACTIVE_SUBSCRIPTIONS_QUERY = `#graphql
  query DropFlowActiveSubscriptions {
    currentAppInstallation {
      activeSubscriptions { id name status test }
    }
  }`;

/**
 * Plan for a shop outside a merchant request (cron jobs, webhooks), read with
 * the shop's offline session. Starter when the shop has no session or the
 * query fails.
 */
export async function getPlanForShop(shop: string): Promise<ShopPlan> {
  try {
    const { admin } = await unauthenticated.admin(shop);
    const res = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
    const body = (await res.json()) as {
      data?: { currentAppInstallation?: { activeSubscriptions?: SubscriptionLike[] } };
    };
    const subs = (body.data?.currentAppInstallation?.activeSubscriptions ?? []).filter(
      // Test charges only count outside production, matching billing.check({ isTest }).
      (s) => IS_TEST || s.test !== true,
    );
    return planFor(currentPlanFromSubscriptions(subs).tier);
  } catch (e) {
    console.error(`Plan lookup failed for ${shop}; treating it as Starter.`, e instanceof Error ? e.message : e);
    return STARTER_PLAN;
  }
}

/** Imported products created this calendar month (UTC), the quota window. */
export function importsThisMonth(shop: string, now = new Date()): Promise<number> {
  return db.importedProduct.count({ where: { shop, createdAt: { gte: startOfBillingMonth(now) } } });
}

export interface ImportAllowance {
  ok: boolean;
  used: number;
  /** null means unlimited. */
  limit: number | null;
  /** How many more imports fit this month; null means unlimited. */
  remaining: number | null;
  /** Friendly message for the merchant when `ok` is false. */
  message: string | null;
  upgradeHref: string;
}

/** Whether `count` more imports fit in the shop's plan this month. */
export async function canImport(shop: string, plan: ShopPlan, count = 1): Promise<ImportAllowance> {
  const limit = plan.importsPerMonth;
  if (limit === null) {
    return { ok: true, used: 0, limit: null, remaining: null, message: null, upgradeHref: UPGRADE_HREF };
  }
  const used = await importsThisMonth(shop);
  const remaining = Math.max(0, limit - used);
  const ok = fitsQuota(plan.key, used, count);
  return {
    ok,
    used,
    limit,
    remaining,
    message: ok ? null : importLimitMessage(plan, remaining, count),
    upgradeHref: UPGRADE_HREF,
  };
}

export function importLimitMessage(plan: ShopPlan, remaining: number, count = 1): string {
  const resets = nextQuotaReset().toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const head =
    remaining > 0 && count > 1
      ? `You have ${remaining} import${remaining === 1 ? "" : "s"} left this month on ${plan.name}, not enough for ${count}.`
      : `You've used all ${plan.importsPerMonth} imports included in ${plan.name} this month.`;
  return `${head} Upgrade to ${PLANS.pro.name} for ${PLANS.pro.importsPerMonth} a month, or wait until ${resets} when your count resets.`;
}

/** AI rewrites and translations recorded this calendar month (UTC), the AI quota window. */
export function aiRewritesThisMonth(shop: string, now = new Date()): Promise<number> {
  return db.aiUsage.count({ where: { shop, createdAt: { gte: startOfBillingMonth(now) } } });
}

/** Record one successful AI rewrite or translation against the shop's monthly allowance. */
export async function recordAiUsage(shop: string, intent: string): Promise<void> {
  await db.aiUsage.create({ data: { shop, intent } });
}

export interface AiAllowance {
  ok: boolean;
  used: number;
  limit: number;
  remaining: number;
  /** Friendly message for the merchant when `ok` is false. */
  message: string | null;
  upgradeHref: string;
}

/** Whether `count` more AI rewrites fit in the shop's plan this month. */
export async function canUseAi(shop: string, plan: ShopPlan, count = 1): Promise<AiAllowance> {
  const limit = plan.aiRewritesPerMonth;
  const used = await aiRewritesThisMonth(shop);
  const remaining = Math.max(0, limit - used);
  const ok = canUseAiRewrite(plan.key, used, count);
  return { ok, used, limit, remaining, message: ok ? null : aiLimitMessage(plan), upgradeHref: UPGRADE_HREF };
}

export function aiLimitMessage(plan: ShopPlan): string {
  const resets = nextQuotaReset().toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const head = `You've used all ${plan.aiRewritesPerMonth} AI rewrites included in ${plan.name} this month.`;
  const higher = PLAN_ORDER.slice(tierRank(plan.key) + 1)
    .map((t) => PLANS[t])
    .find((p) => p.aiRewritesPerMonth > plan.aiRewritesPerMonth);
  const upgrade = higher ? ` Upgrade to ${higher.name} for ${higher.aiRewritesPerMonth} a month, or wait` : " Wait";
  return `${head}${upgrade} until ${resets} when your count resets.`;
}

/** Friendly message for a feature the plan doesn't include. */
export function featureLockedMessage(feature: PlanFeature): string {
  const tier = PLANS[minimumTierFor(feature)].name;
  switch (feature) {
    case "aiCopy":
      return `AI product copy is included in ${tier}. Upgrade on the Plan page to use it.`;
    case "autoOrderAliexpress":
      return `Placing AliExpress orders automatically is included in ${tier}. Upgrade on the Plan page, or place this order by hand.`;
    case "autoSync":
      return `Automatic price and stock sync is included in ${tier}. Upgrade on the Plan page to turn it on.`;
    default:
      return `This feature is included in ${tier}. Upgrade on the Plan page to use it.`;
  }
}
