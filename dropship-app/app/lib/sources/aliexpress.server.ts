// AliExpress Open Platform client for the Dropshipping (DS) API.
//
// You need an AliExpress Open Platform app with the "AliExpress-dropship" API
// group (https://openservice.aliexpress.com). Set ALIEXPRESS_APP_KEY and
// ALIEXPRESS_APP_SECRET; each merchant then connects their own AliExpress
// buyer account via OAuth from the Settings page.
//
// Response shapes are read defensively: AliExpress wraps lists in objects
// such as { ae_item_sku_info_d_t_o: [...] } and returns numbers as strings.

import crypto from "node:crypto";
import type {
  ImportVariant,
  NormalizedProduct,
  ProductOption,
  ShippingAddress,
  SupplierOrderLine,
} from "../types";

const GATEWAY = process.env.ALIEXPRESS_GATEWAY || "https://api-sg.aliexpress.com";

export function aliexpressConfigured() {
  return Boolean(process.env.ALIEXPRESS_APP_KEY && process.env.ALIEXPRESS_APP_SECRET);
}

function credentials() {
  const appKey = process.env.ALIEXPRESS_APP_KEY;
  const appSecret = process.env.ALIEXPRESS_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new Error(
      "AliExpress API is not configured: set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET.",
    );
  }
  return { appKey, appSecret };
}

/**
 * IOP HMAC-SHA256 signature: sort params by key, concatenate key+value,
 * prefix the API path for system APIs (e.g. /auth/token/create), then
 * HMAC with the app secret and upper-case the hex digest.
 */
export function signParams(
  params: Record<string, string>,
  secret: string,
  apiPath = "",
): string {
  const base =
    apiPath +
    Object.keys(params)
      .filter((k) => k !== "sign" && params[k] !== undefined && params[k] !== "")
      .sort()
      .map((k) => k + params[k])
      .join("");
  return crypto.createHmac("sha256", secret).update(base, "utf8").digest("hex").toUpperCase();
}

async function call(
  method: string,
  params: Record<string, string>,
  accessToken?: string,
): Promise<any> {
  const { appKey, appSecret } = credentials();
  const all: Record<string, string> = {
    app_key: appKey,
    method,
    timestamp: String(Date.now()),
    sign_method: "sha256",
    ...(accessToken ? { session: accessToken } : {}),
    ...params,
  };
  all.sign = signParams(all, appSecret);

  const res = await fetch(`${GATEWAY}/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams(all).toString(),
    // Never hang a request (or an order stuck in "placing") on a slow gateway.
    signal: AbortSignal.timeout(30_000),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json) {
    throw new Error(`AliExpress API ${method} failed with HTTP ${res.status}`);
  }
  if (json.error_response) {
    const e = json.error_response;
    throw new Error(`AliExpress: ${e.msg || e.message || e.code || "unknown error"}`);
  }
  if (json.code && json.code !== "0" && json.message) {
    throw new Error(`AliExpress: ${json.message}`);
  }
  return json;
}

// ---------------------------------------------------------------------------
// OAuth (connect a merchant's AliExpress account)
// ---------------------------------------------------------------------------

export function authorizeUrl(redirectUri: string, state: string) {
  const { appKey } = credentials();
  const u = new URL(`${GATEWAY}/oauth/authorize`);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("force_auth", "true");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("client_id", appKey);
  u.searchParams.set("state", state);
  return u.toString();
}

export interface AliexpressToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  account: string | null;
}

async function tokenCall(apiPath: string, params: Record<string, string>) {
  const { appKey, appSecret } = credentials();
  const all: Record<string, string> = {
    app_key: appKey,
    timestamp: String(Date.now()),
    sign_method: "sha256",
    ...params,
  };
  all.sign = signParams(all, appSecret, apiPath);
  const res = await fetch(`${GATEWAY}/rest${apiPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams(all).toString(),
    // Never hang a request (or an order stuck in "placing") on a slow gateway.
    signal: AbortSignal.timeout(30_000),
  });
  const json: any = await res.json().catch(() => null);
  if (!json?.access_token) {
    throw new Error(
      `AliExpress token request failed: ${json?.message || json?.code || res.status}`,
    );
  }
  const expiresIn = Number(json.expires_in);
  return {
    accessToken: String(json.access_token),
    refreshToken: json.refresh_token ? String(json.refresh_token) : null,
    expiresAt: Number.isFinite(expiresIn) ? new Date(Date.now() + expiresIn * 1000) : null,
    account: json.account ? String(json.account) : null,
  } satisfies AliexpressToken;
}

export const exchangeCode = (code: string) =>
  tokenCall("/auth/token/create", { code });

export const refreshToken = (refresh_token: string) =>
  tokenCall("/auth/token/refresh", { refresh_token });

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

/** Unwrap AliExpress list wrappers: {foo_d_t_o: [...]} or [...] or single obj. */
export function list<T = any>(v: any): T[] {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  if (typeof v === "object") {
    const inner = Object.values(v).find((x) => Array.isArray(x));
    if (inner) return inner as T[];
    // A one-item list can arrive as {foo_d_t_o: {...}} instead of an array.
    const keys = Object.keys(v);
    if (
      keys.length === 1 &&
      /(_d_t_o|_dto|_vo)$/i.test(keys[0]) &&
      v[keys[0]] &&
      typeof v[keys[0]] === "object"
    ) {
      return [v[keys[0]] as T];
    }
    return [v as T];
  }
  return [];
}

const num = (v: any) => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Convert an aliexpress.ds.product.get `result` into a NormalizedProduct. */
export function normalizeDsProduct(
  result: any,
  productId: string,
  sourceUrl: string,
): NormalizedProduct {
  const base = result?.ae_item_base_info_dto ?? {};
  const media = result?.ae_multimedia_info_dto ?? {};
  const store = result?.ae_store_info ?? {};

  const images = String(media.image_urls ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.startsWith("//") ? `https:${s}` : s));

  const skus = list(result?.ae_item_sku_info_dtos);
  const optionOrder: string[] = [];
  const optionValues = new Map<string, Set<string>>();

  const variants: ImportVariant[] = skus.map((sku: any) => {
    const props = list(sku.ae_sku_property_dtos);
    const values: string[] = [];
    let image: string | null = null;
    for (const p of props) {
      const name = String(p.sku_property_name ?? "Option").trim();
      // property_value_definition_name is the seller's custom label ("Navy").
      const value = String(
        p.property_value_definition_name || p.sku_property_value || "",
      ).trim();
      if (!optionValues.has(name)) {
        optionOrder.push(name);
        optionValues.set(name, new Set());
      }
      optionValues.get(name)!.add(value);
      values.push(value);
      if (!image && p.sku_image) image = String(p.sku_image);
    }
    const cost = num(sku.offer_sale_price) || num(sku.sku_price);
    return {
      sourceSkuId: String(sku.sku_id ?? sku.id ?? ""),
      sourceSkuAttr: sku.id ? String(sku.id) : undefined,
      optionValues: values,
      cost,
      price: cost,
      compareAtPrice: null,
      stock: sku.sku_available_stock != null ? num(sku.sku_available_stock) : null,
      image,
      sku: `AE-${productId}-${sku.sku_id ?? ""}`.replace(/-$/, ""),
      enabled: true,
    };
  });

  const options: ProductOption[] = optionOrder.map((name) => ({
    name,
    values: [...optionValues.get(name)!],
  }));

  return {
    source: "aliexpress",
    sourceId: productId,
    sourceUrl,
    title: String(base.subject ?? `AliExpress product ${productId}`),
    descriptionHtml: String(base.detail ?? base.mobile_detail ?? ""),
    currency: String(skus[0]?.currency_code ?? base.currency_code ?? "USD"),
    images,
    options,
    variants: variants.length
      ? variants
      : [
          {
            sourceSkuId: "",
            optionValues: [],
            cost: 0,
            price: 0,
            enabled: true,
          },
        ],
    vendor: store.store_name ? String(store.store_name) : undefined,
  };
}

export async function fetchAliexpressProduct(opts: {
  productId: string;
  url: string;
  accessToken: string;
  shipToCountry: string;
  currency: string;
}): Promise<NormalizedProduct> {
  const json = await call(
    "aliexpress.ds.product.get",
    {
      product_id: opts.productId,
      ship_to_country: opts.shipToCountry,
      target_currency: opts.currency,
      target_language: "en",
    },
    opts.accessToken,
  );
  const resp = json.aliexpress_ds_product_get_response ?? json;
  if (resp.rsp_code && String(resp.rsp_code) !== "200" && !resp.result) {
    throw new Error(`AliExpress: ${resp.rsp_msg || "product not available"}`);
  }
  if (!resp.result) throw new Error("AliExpress returned no product data.");
  return normalizeDsProduct(resp.result, opts.productId, opts.url);
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export async function placeAliexpressOrder(opts: {
  accessToken: string;
  outOrderId: string;
  address: ShippingAddress;
  lines: SupplierOrderLine[];
  memo?: string;
}): Promise<string[]> {
  const a = opts.address;
  for (const l of opts.lines) {
    if (!/^\d{6,20}$/.test(l.sourceId) || !Number.isSafeInteger(Number(l.sourceId))) {
      throw new Error(`"${l.title}" doesn't have a valid AliExpress product id. Re-import it before ordering.`);
    }
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 999) {
      throw new Error(`"${l.title}" has an invalid quantity (${l.quantity}).`);
    }
  }
  const request = {
    out_order_id: opts.outOrderId,
    logistics_address: {
      full_name: a.name,
      contact_person: a.name,
      address: a.address1,
      address2: a.address2 ?? "",
      city: a.city,
      province: a.province ?? a.provinceCode ?? "",
      zip: a.zip,
      country: a.countryCode,
      mobile_no: (a.phone ?? "").replace(/[^0-9]/g, ""),
      phone_country: "",
      locale: "en_US",
    },
    product_items: opts.lines.map((l) => ({
      product_id: Number(l.sourceId),
      product_count: l.quantity,
      sku_attr: l.sourceSkuAttr ?? "",
      order_memo: opts.memo ?? "Please do not include invoices or promotional material.",
    })),
  };
  const json = await call(
    "aliexpress.ds.order.create",
    {
      param_place_order_request4_open_api_d_t_o: JSON.stringify(request),
      ds_extend_request: JSON.stringify({
        payment: { try_to_pay: "false", pay_currency: "USD" },
      }),
    },
    opts.accessToken,
  );
  const result = (json.aliexpress_ds_order_create_response ?? json).result ?? {};
  if (result.is_success === false || result.is_success === "false") {
    throw new Error(`AliExpress: ${result.error_msg || result.error_code || "order rejected"}`);
  }
  const ids = list(result.order_list).map(String).filter(Boolean);
  if (!ids.length) throw new Error("AliExpress did not return an order number.");
  return ids;
}

export interface AliexpressOrderStatus {
  status: string;
  trackingNumbers: string[];
  carrier: string | null;
}

export async function getAliexpressOrder(
  accessToken: string,
  orderId: string,
): Promise<AliexpressOrderStatus> {
  const json = await call(
    "aliexpress.trade.ds.order.get",
    { single_order_query: JSON.stringify({ order_id: orderId }) },
    accessToken,
  );
  const r = (json.aliexpress_trade_ds_order_get_response ?? json).result ?? {};
  const logistics = list(r.logistics_info_list);
  return {
    status: String(r.order_status ?? "UNKNOWN"),
    trackingNumbers: logistics.map((l: any) => String(l.logistics_no ?? "")).filter(Boolean),
    carrier: logistics[0]?.logistic_service_name ? String(logistics[0].logistic_service_name) : null,
  };
}

export const aliexpressCall = call;
