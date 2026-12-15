import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LinksFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getSettings, rulesFrom } from "../lib/settings.server";
import { aliexpressConfigured } from "../lib/sources/aliexpress.server";
import { detectSource } from "../lib/sources/detect";
import { fetchFromUrl, saveToImportList } from "../lib/importer.server";
import { canImport, getPlan } from "../lib/plan.server";
import {
  OnboardingView,
  ONBOARDING_LIMITS,
  type OnboardingStep,
  type PricingDraft,
  type PricingField,
} from "../components/views/OnboardingView";
import onboardingStyles from "../styles/features/onboarding.css?url";

export const links: LinksFunction = () => [{ rel: "stylesheet", href: onboardingStyles }];

const STEPS: OnboardingStep[] = ["welcome", "pricing", "suppliers", "import"];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const settings = await getSettings(shop);
  const importedCount = await db.importedProduct.count({ where: { shop } });

  const stepParam = new URL(request.url).searchParams.get("step");
  const initialStep: OnboardingStep = STEPS.includes(stepParam as OnboardingStep)
    ? (stepParam as OnboardingStep)
    : "welcome";

  return {
    initialStep,
    rules: rulesFrom(settings),
    currency: settings.targetCurrency,
    importedCount,
    aliexpress: {
      configured: aliexpressConfigured(),
      connected: Boolean(settings.aliexpressAccessToken),
      account: settings.aliexpressAccount,
      expiresAt: settings.aliexpressTokenExpiresAt?.toISOString() ?? null,
    },
    extensionToken: settings.extensionToken,
  };
};

export type OnboardingLoaderData = Awaited<ReturnType<typeof loader>>;

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

type PricingResult =
  | {
      intent: "pricing";
      ok: true;
      rules: ReturnType<typeof rulesFrom>;
    }
  | {
      intent: "pricing";
      ok: false;
      errors: Partial<Record<PricingField, string>>;
      formError?: string;
    };

type ImportResult = { intent: "import"; ok: false; error: string };

type ActionResult = PricingResult | ImportResult | { intent: "unknown"; ok: false; error: string };

function readNumber(form: FormData, key: string): number | null {
  const raw = form.get(key);
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : null;
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, redirect, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "pricing") {
    const { multiplier, fixed, round } = ONBOARDING_LIMITS;
    const errors: Partial<Record<PricingField, string>> = {};

    const priceMultiplier = readNumber(form, "priceMultiplier");
    if (priceMultiplier === null || priceMultiplier < multiplier.min || priceMultiplier > multiplier.max) {
      errors.priceMultiplier = `Use a multiplier between ${multiplier.min} and ${multiplier.max}.`;
    }
    const priceFixedAdd = readNumber(form, "priceFixedAdd");
    if (priceFixedAdd === null || priceFixedAdd < fixed.min || priceFixedAdd > fixed.max) {
      errors.priceFixedAdd = `Use an amount between ${fixed.min} and ${fixed.max}.`;
    }
    const roundToCents = readNumber(form, "roundToCents");
    if (
      roundToCents === null ||
      !Number.isInteger(roundToCents) ||
      roundToCents < round.min ||
      roundToCents > round.max
    ) {
      errors.roundToCents = "Choose an ending between .00 and .99, or no rounding.";
    }

    if (Object.keys(errors).length > 0) {
      return { intent: "pricing", ok: false, errors } satisfies ActionResult;
    }

    try {
      await getSettings(shop); // ensure the row exists
      const updated = await db.shopSettings.update({
        where: { shop },
        data: {
          priceMultiplier: Math.round(priceMultiplier! * 100) / 100,
          priceFixedAdd: Math.round(priceFixedAdd! * 100) / 100,
          roundToCents: roundToCents!,
        },
      });
      return { intent: "pricing", ok: true, rules: rulesFrom(updated) } satisfies ActionResult;
    } catch (e) {
      console.error("Onboarding pricing save failed", e);
      return {
        intent: "pricing",
        ok: false,
        errors: {},
        formError: "Couldn't save your pricing rules. Try again in a moment.",
      } satisfies ActionResult;
    }
  }

  if (intent === "import") {
    const url = String(form.get("url") ?? "").trim();
    if (!url) {
      return { intent: "import", ok: false, error: "Paste a product link to import." } satisfies ActionResult;
    }
    if (url.length > 2048) {
      return { intent: "import", ok: false, error: "That link is too long. Copy the product page URL again." } satisfies ActionResult;
    }
    try {
      detectSource(url); // throws a merchant-readable message for bad links
    } catch (e) {
      return {
        intent: "import",
        ok: false,
        error: e instanceof Error ? e.message : "That doesn't look like a product link.",
      } satisfies ActionResult;
    }

    const allowance = await canImport(shop, await getPlan(billing));
    if (!allowance.ok) {
      return {
        intent: "import",
        ok: false,
        error: allowance.message ?? "You've reached this month's import limit.",
      } satisfies ActionResult;
    }

    let importId: string;
    try {
      const settings = await getSettings(shop);
      const product = await fetchFromUrl(url, settings);
      // Don't overwrite a product that's already been pushed and edited.
      const existing = await db.importedProduct.findFirst({
        where: { shop, source: product.source, sourceId: product.sourceId },
        select: { id: true, status: true },
      });
      if (existing && existing.status !== "draft") {
        importId = existing.id;
      } else {
        const saved = await saveToImportList(shop, product, settings);
        importId = saved.id;
      }
    } catch (e) {
      console.error("Onboarding import failed", e);
      return {
        intent: "import",
        ok: false,
        error:
          e instanceof Error
            ? e.message
            : "Couldn't import that product. Check the link, or try the browser extension.",
      } satisfies ActionResult;
    }
    return redirect(`/app/import/${encodeURIComponent(importId)}`);
  }

  return { intent: "unknown", ok: false, error: "Unknown action." } satisfies ActionResult;
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function OnboardingRoute() {
  const data = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const pricingFetcher = useFetcher<ActionResult>({ key: "onboarding-pricing" });
  const importFetcher = useFetcher<ActionResult>({ key: "onboarding-import" });

  const [rules, setRules] = useState(data.rules);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // React to pricing save results exactly once per response.
  const handledPricing = useRef<unknown>(null);
  useEffect(() => {
    const d = pricingFetcher.data;
    if (pricingFetcher.state !== "idle" || !d || handledPricing.current === d) return;
    handledPricing.current = d;
    if (d.intent === "pricing" && d.ok) {
      setRules(d.rules);
      setSavedAt(Date.now());
      shopify.toast.show("Pricing rules saved");
    } else if (d.intent === "pricing" && d.formError) {
      shopify.toast.show(d.formError, { isError: true });
    }
  }, [pricingFetcher.state, pricingFetcher.data, shopify]);

  const pricingErrors =
    pricingFetcher.state === "idle" && pricingFetcher.data?.intent === "pricing" && !pricingFetcher.data.ok
      ? pricingFetcher.data
      : null;

  const importError =
    importFetcher.state === "idle" && importFetcher.data && importFetcher.data.intent === "import"
      ? importFetcher.data.error
      : null;

  const onSavePricing = useCallback(
    (draft: PricingDraft) => {
      pricingFetcher.submit(
        {
          intent: "pricing",
          priceMultiplier: String(draft.priceMultiplier),
          priceFixedAdd: String(draft.priceFixedAdd),
          roundToCents: String(draft.roundToCents),
        },
        { method: "post" },
      );
    },
    [pricingFetcher],
  );

  const onImport = useCallback(
    (url: string) => {
      importFetcher.submit({ intent: "import", url }, { method: "post" });
    },
    [importFetcher],
  );

  const onCopyToken = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(data.extensionToken);
      shopify.toast.show("Extension token copied");
    } catch {
      shopify.toast.show("Couldn't copy. Select the token and copy it manually.", { isError: true });
    }
  }, [data.extensionToken, shopify]);

  const pricingState = useMemo(
    () => ({
      saving: pricingFetcher.state !== "idle",
      savedAt,
      errors: pricingErrors?.errors ?? {},
      formError: pricingErrors?.formError ?? null,
    }),
    [pricingFetcher.state, savedAt, pricingErrors],
  );

  return (
    <OnboardingView
      initialStep={data.initialStep}
      rules={rules}
      currency={data.currency}
      importedCount={data.importedCount}
      aliexpress={data.aliexpress}
      extensionToken={data.extensionToken}
      pricing={pricingState}
      importing={{ submitting: importFetcher.state !== "idle", error: importError }}
      onSavePricing={onSavePricing}
      onImport={onImport}
      onCopyToken={onCopyToken}
      onSkip={() => navigate("/app")}
      onFinish={() => navigate("/app")}
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
