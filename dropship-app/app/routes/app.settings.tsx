import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, useFetcher, useLoaderData, useLocation, useRouteError, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getSettings, newExtensionToken } from "../lib/settings.server";
import { aliexpressConfigured } from "../lib/sources/aliexpress.server";
import { appBaseUrl } from "../lib/aliexpress-oauth.server";
import {
  SettingsView,
  validateSettingsForm,
  type SettingsErrors,
  type SettingsField,
  type SettingsFormInput,
  type SettingsIntent,
  type SettingsNotice,
} from "../components/views/SettingsView";
import type { ProductStatusDefault, SettingsData } from "../components/views/types";

const CONNECT_URL = "/app/aliexpress/connect";

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const s = await getSettings(session.shop);
  const appUrl = appBaseUrl();
  const configured = aliexpressConfigured();

  const settings: SettingsData = {
    shop: s.shop,
    pricing: {
      priceMultiplier: s.priceMultiplier,
      priceFixedAdd: s.priceFixedAdd,
      compareAtMultiplier: s.compareAtMultiplier,
      roundToCents: s.roundToCents,
    },
    defaultProductStatus: (s.defaultProductStatus === "ACTIVE" ? "ACTIVE" : "DRAFT") as ProductStatusDefault,
    defaultVendor: s.defaultVendor,
    shipToCountry: s.shipToCountry,
    targetCurrency: s.targetCurrency,
    aliexpress: {
      // Access tokens never leave the server; the page only needs to know one exists.
      connected: Boolean(s.aliexpressAccessToken),
      account: s.aliexpressAccount,
      expiresAt: s.aliexpressTokenExpiresAt ? s.aliexpressTokenExpiresAt.toISOString() : null,
      connectUrl: CONNECT_URL,
    },
    extensionToken: s.extensionToken,
    extensionEndpoint: appUrl ? `${appUrl}/api/extension/import` : "",
    updatedAt: s.updatedAt.toISOString(),
  };

  return { settings, aliexpressConfigured: configured, appUrl };
};

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

export type SettingsActionResult =
  | { ok: true; intent: SettingsIntent; message: string }
  | { ok: false; intent: SettingsIntent | null; error: string; fieldErrors?: SettingsErrors };

const FIELDS: SettingsField[] = [
  "priceMultiplier",
  "priceFixedAdd",
  "compareAtMultiplier",
  "roundToCents",
  "defaultProductStatus",
  "defaultVendor",
  "shipToCountry",
  "targetCurrency",
];

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "pricing") {
    const input: Partial<Record<SettingsField, string>> = {};
    for (const f of FIELDS) {
      const v = form.get(f);
      input[f] = typeof v === "string" ? v.slice(0, 1000) : "";
    }
    const result = validateSettingsForm(input);
    if (!result.ok) {
      return data<SettingsActionResult>(
        {
          ok: false,
          intent: "pricing",
          error: "Some settings need a fix before they can be saved.",
          fieldErrors: result.errors,
        },
        { status: 400 },
      );
    }
    await getSettings(shop);
    await db.shopSettings.update({ where: { shop }, data: result.values });
    return data<SettingsActionResult>({ ok: true, intent: "pricing", message: "Settings saved" });
  }

  if (intent === "regenerateToken") {
    await getSettings(shop);
    await db.shopSettings.update({ where: { shop }, data: { extensionToken: newExtensionToken() } });
    return data<SettingsActionResult>({
      ok: true,
      intent: "regenerateToken",
      message: "New token created. Paste it into the extension.",
    });
  }

  if (intent === "disconnectAliexpress") {
    await db.shopSettings.updateMany({
      where: { shop },
      data: {
        aliexpressAccessToken: null,
        aliexpressRefreshToken: null,
        aliexpressTokenExpiresAt: null,
        aliexpressAccount: null,
      },
    });
    return data<SettingsActionResult>({ ok: true, intent: "disconnectAliexpress", message: "AliExpress disconnected" });
  }

  return data<SettingsActionResult>(
    { ok: false, intent: null, error: "That action isn't supported. Reload the page and try again." },
    { status: 400 },
  );
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const CONNECT_ERRORS: Record<string, SettingsNotice> = {
  denied: {
    tone: "warning",
    title: "AliExpress wasn't connected",
    body: "The sign-in was cancelled on AliExpress. Choose Connect AliExpress to try again.",
  },
  exchange: {
    tone: "critical",
    title: "AliExpress didn't accept the sign-in",
    body: "We couldn't exchange the sign-in for access. Try connecting again; if it keeps failing, check the app key and secret.",
  },
  config: {
    tone: "critical",
    title: "AliExpress API keys are missing",
    body: "Set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET on the server, then connect again.",
  },
  invalid: {
    tone: "critical",
    title: "AliExpress returned an unexpected response",
    body: "Try connecting again in a minute.",
  },
};

export default function SettingsRoute() {
  const { settings, aliexpressConfigured: configured, appUrl } = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const [params, setParams] = useSearchParams();

  const pricing = useFetcher<SettingsActionResult>({ key: "settings-pricing" });
  const token = useFetcher<SettingsActionResult>({ key: "settings-token" });
  const aliexpress = useFetcher<SettingsActionResult>({ key: "settings-aliexpress" });

  // Banner after returning from AliExpress; read once, then clean the URL.
  const [notice, setNotice] = useState<SettingsNotice | null>(() => {
    if (params.get("connected") === "1") {
      return {
        tone: "success",
        title: "AliExpress is connected",
        body: "New imports use the official API, and supplier orders can be placed for you.",
      };
    }
    const err = params.get("aliexpress_error");
    return err ? CONNECT_ERRORS[err] ?? CONNECT_ERRORS.invalid : null;
  });
  useEffect(() => {
    if (!params.has("connected") && !params.has("aliexpress_error")) return;
    const next = new URLSearchParams(params);
    next.delete("connected");
    next.delete("aliexpress_error");
    setParams(next, { replace: true, preventScrollReset: true });
  }, [params, setParams]);

  // Deep links (/app/settings#pricing, #aliexpress, #extension) arrive after the
  // page-transition exit, when ScrollRestoration has already run, so scroll here.
  const { hash } = useLocation();
  useEffect(() => {
    const id = hash.replace(/^#/, "");
    if (!/^[a-z-]{1,32}$/.test(id)) return;
    const frame = requestAnimationFrame(() => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  // Toast each finished action once.
  const seen = useRef(new WeakSet<object>());
  useEffect(() => {
    for (const f of [pricing, token, aliexpress]) {
      const r = f.data;
      if (!r || f.state !== "idle" || seen.current.has(r)) continue;
      seen.current.add(r);
      if (r.ok) shopify.toast.show(r.message);
      else shopify.toast.show(r.error, { isError: true });
      if (r.ok && r.intent === "disconnectAliexpress") setNotice(null);
    }
  }, [pricing, token, aliexpress, shopify]);

  const pending: SettingsIntent | null =
    pricing.state !== "idle"
      ? "pricing"
      : token.state !== "idle"
        ? "regenerateToken"
        : aliexpress.state !== "idle"
          ? "disconnectAliexpress"
          : null;

  const errors = useMemo<SettingsErrors | undefined>(() => {
    const r = pricing.data;
    return pricing.state === "idle" && r && !r.ok ? r.fieldErrors : undefined;
  }, [pricing.data, pricing.state]);

  const onSave = useCallback(
    (input: SettingsFormInput) => {
      pricing.submit({ intent: "pricing", ...input }, { method: "post" });
    },
    [pricing],
  );

  return (
    <SettingsView
      settings={settings}
      aliexpressConfigured={configured}
      appUrl={appUrl}
      pending={pending}
      errors={errors}
      notice={notice}
      onDismissNotice={() => setNotice(null)}
      onSave={onSave}
      onRegenerateToken={() => token.submit({ intent: "regenerateToken" }, { method: "post" })}
      onDisconnectAliexpress={() => aliexpress.submit({ intent: "disconnectAliexpress" }, { method: "post" })}
      onCopied={(what) => shopify.toast.show(`${what} copied`)}
    />
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
