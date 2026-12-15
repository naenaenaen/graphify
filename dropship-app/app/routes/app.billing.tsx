import { useEffect, useRef } from "react";
import type { ActionFunctionArgs, HeadersFunction, LinksFunction, LoaderFunctionArgs } from "react-router";
import { data, useFetcher, useLoaderData, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { AppSubscription, BillingCheckResponseObject } from "@shopify/shopify-api";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import {
  PAID_PLAN_KEYS,
  PLANS,
  currentPlanFromSubscriptions,
  importLimit,
  isPaidPlanKey,
  nextQuotaReset,
  planKeyInfo,
  startOfBillingMonth,
  type BillingPlanKey,
} from "../lib/billing";
import { BillingView, type BillingData, type BillingPending } from "../components/views/BillingView";
import billingStyles from "../styles/features/billing.css?url";

export const links: LinksFunction = () => [{ rel: "stylesheet", href: billingStyles }];

/** Charges outside production are Shopify test charges (never billed). */
const IS_TEST = process.env.NODE_ENV !== "production";

/**
 * The subset of the billing context this page uses, typed with plain string
 * plan keys. The library types plan names as keyof the configured
 * `billing` object, which is empty until BILLING_CONFIG is wired into
 * shopifyApp(); this keeps the route compiling before and after that.
 */
interface BillingApi {
  check(options: { plans?: string[]; isTest?: boolean }): Promise<BillingCheckResponseObject>;
  request(options: { plan: string; isTest?: boolean; returnUrl?: string }): Promise<never>;
  cancel(options: { subscriptionId: string; prorate?: boolean; isTest?: boolean }): Promise<AppSubscription>;
}

type ActionResult =
  | { ok: true; intent: "cancel"; message: string }
  | { ok: false; error: string };

/**
 * Where Shopify sends the merchant after approving a charge: this page,
 * inside Shopify admin. Uses the app handle when set (SHOPIFY_APP_HANDLE),
 * else the client id, which admin also resolves.
 */
function billingReturnUrl(shop: string): string | undefined {
  const app = process.env.SHOPIFY_APP_HANDLE || process.env.SHOPIFY_API_KEY;
  if (!app) return undefined; // library default: the app's embedded home
  const store = shop.replace(/\.myshopify\.com$/i, "");
  return `https://admin.shopify.com/store/${encodeURIComponent(store)}/apps/${encodeURIComponent(app)}/app/billing?subscribed=1`;
}

function describeBillingError(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  if (/unrecognized billing plan|billing.*not.*configured|no billing config|without billing configs|could not find plan/i.test(raw)) {
    return "Billing isn't set up on the server yet. Add BILLING_CONFIG to shopifyApp() and redeploy.";
  }
  if (/managed pricing/i.test(raw)) {
    return "This app uses Shopify managed pricing, so plans are changed from the Shopify App Store listing.";
  }
  if (/public distribution|custom app|not.*eligible/i.test(raw)) {
    return "Shopify only allows app charges for public apps. Check the app's distribution in the Partner Dashboard.";
  }
  // Shopify GraphQL errors carry useful detail in `errors` / `userErrors`.
  const detail = (e as { errors?: unknown })?.errors;
  if (detail) console.error("Billing error detail", JSON.stringify(detail));
  return fallback;
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const api = billing as unknown as BillingApi;
  const shop = session.shop;
  const now = new Date();

  const [subscriptions, importsThisMonth] = await Promise.all([
    api
      .check({ plans: PAID_PLAN_KEYS, isTest: IS_TEST })
      .then((check) => check.appSubscriptions)
      .catch((e: unknown) => {
        // Until BILLING_CONFIG is wired into shopifyApp(), billing.check throws
        // a BillingError ("without billing configs"). Show the page on Starter
        // rather than crashing; Subscribe then reports the setup problem.
        if (e instanceof Error && /billing configs/i.test(e.message)) {
          console.error(`Billing check failed for ${shop}: ${e.message}`);
          return [];
        }
        throw e;
      }),
    db.importedProduct.count({ where: { shop, createdAt: { gte: startOfBillingMonth(now) } } }),
  ]);

  const current = currentPlanFromSubscriptions(subscriptions);
  const result: BillingData = {
    current,
    usage: {
      importsThisMonth,
      limit: importLimit(current.tier),
      resetsOn: nextQuotaReset(now).toISOString(),
    },
    testMode: IS_TEST,
  };
  return result;
};

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const api = billing as unknown as BillingApi;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "subscribe") {
    const plan = form.get("plan");
    if (!isPaidPlanKey(plan)) {
      return data<ActionResult>({ ok: false, error: "That plan doesn't exist. Reload the page and pick a plan again." }, { status: 400 });
    }
    try {
      // Creates the subscription and throws a redirect to Shopify's approval
      // page. Shopify replaces any existing DropFlow subscription on approval.
      await api.request({ plan, isTest: IS_TEST, returnUrl: billingReturnUrl(session.shop) });
    } catch (e) {
      if (e instanceof Response) throw e;
      console.error(`Billing request for ${plan} failed for ${session.shop}`, e);
      return data<ActionResult>(
        { ok: false, error: describeBillingError(e, "Shopify couldn't start the plan change. Try again in a moment.") },
        { status: 502 },
      );
    }
    // billing.request always throws; reaching here means the library changed.
    return data<ActionResult>({ ok: false, error: "Shopify didn't return an approval page. Try again." }, { status: 502 });
  }

  if (intent === "cancel") {
    try {
      // Never trust a subscription id from the client: resolve it server-side.
      const check = await api.check({ plans: PAID_PLAN_KEYS, isTest: IS_TEST });
      const current = currentPlanFromSubscriptions(check.appSubscriptions);
      if (!current.subscription) {
        return data<ActionResult>({ ok: false, error: "You're already on the free Starter plan." }, { status: 409 });
      }
      await api.cancel({ subscriptionId: current.subscription.id, isTest: IS_TEST, prorate: true });
      const name = current.planKey ? PLANS[planKeyInfo(current.planKey as BillingPlanKey).tier].name : "your plan";
      return data<ActionResult>({
        ok: true,
        intent: "cancel",
        message: `${name} cancelled. You're on Starter now.`,
      });
    } catch (e) {
      if (e instanceof Response) throw e;
      console.error(`Billing cancel failed for ${session.shop}`, e);
      return data<ActionResult>(
        { ok: false, error: describeBillingError(e, "Shopify couldn't cancel the subscription. Try again in a moment.") },
        { status: 502 },
      );
    }
  }

  return data<ActionResult>({ ok: false, error: "Unknown billing action." }, { status: 400 });
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function BillingRoute() {
  const loaderData = useLoaderData<typeof loader>();
  const fetcher = useFetcher<ActionResult>();
  const shopify = useAppBridge();
  const [params, setParams] = useSearchParams();
  const handled = useRef<ActionResult | null>(null);

  const submitting = fetcher.state !== "idle" ? fetcher.formData : undefined;
  const submittingIntent = submitting?.get("intent");
  const submittingPlan = submitting?.get("plan");
  const pending: BillingPending =
    submittingIntent === "subscribe" && isPaidPlanKey(submittingPlan)
      ? { intent: "subscribe", planKey: submittingPlan }
      : submittingIntent === "cancel"
        ? { intent: "cancel" }
        : null;

  // Toast once per action result.
  useEffect(() => {
    const result = fetcher.data;
    if (!result || fetcher.state !== "idle" || handled.current === result) return;
    handled.current = result;
    if (result.ok) shopify.toast.show(result.message);
  }, [fetcher.data, fetcher.state, shopify]);

  // Back from Shopify's approval page.
  useEffect(() => {
    if (params.get("subscribed") !== "1") return;
    const tier = loaderData.current.tier;
    if (tier !== "starter") shopify.toast.show(`You're on ${PLANS[tier].name}.`);
    const next = new URLSearchParams(params);
    next.delete("subscribed");
    next.delete("charge_id");
    setParams(next, { replace: true, preventScrollReset: true });
  }, [params, setParams, loaderData.current.tier, shopify]);

  const error = fetcher.state === "idle" && fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;

  return (
    <BillingView
      data={loaderData}
      pending={pending}
      error={error}
      onSubscribe={(planKey) => fetcher.submit({ intent: "subscribe", plan: planKey }, { method: "post" })}
      onCancel={() => fetcher.submit({ intent: "cancel" }, { method: "post" })}
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
