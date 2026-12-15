// AliExpress shipping estimates through the Dropshipping (DS) API.
//
//   freightQuery({ accessToken, productId, skuId, quantity, shipToCountry, currency })
//
// calls "aliexpress.ds.freight.query" with a `queryDeliveryReq` JSON parameter
// and normalises every delivery option into a ShippingOption.
//
// The request is signed with `signParams` from aliexpress.server.ts and posted
// here directly, so this module can report freight-specific errors (no
// delivery to that country, SKU not shippable) instead of a generic failure.
//
// AliExpress has shipped this response in several shapes over time:
//   { aliexpress_ds_freight_query_response: { result: { success, code, msg,
//       delivery_options: { delivery_option_d_t_o: [ ... ] } } } }
// with fields in snake_case or camelCase ("shipping_fee_cent" / "shippingFeeCent",
// "free_shipping" / "freeShipping"), numbers as strings, and delivery times as
// "min_delivery_days" / "max_delivery_days" or a "7-15" text. Everything is
// read defensively.

import { list, signParams } from "./aliexpress.server";

const GATEWAY = process.env.ALIEXPRESS_GATEWAY || "https://api-sg.aliexpress.com";
const METHOD = "aliexpress.ds.freight.query";
const TIMEOUT_MS = 15_000;

export interface ShippingOption {
  /** Logistics service code, e.g. "CAINIAO_STANDARD". Stable id for the method. */
  method: string;
  /** Human carrier name, e.g. "AliExpress Standard Shipping". */
  company: string;
  /** Shipping cost for the requested quantity, in `currency`. 0 when free. */
  cost: number;
  currency: string;
  /** Delivery window in days; null when AliExpress didn't say. */
  minDays: number | null;
  maxDays: number | null;
  tracking: boolean;
  free: boolean;
  /** Ship-from country code when AliExpress reports one (e.g. "CN", "US"). */
  shipFrom: string | null;
}

export interface FreightQueryInput {
  accessToken: string;
  productId: string;
  skuId: string;
  quantity: number;
  /** ISO 3166-1 alpha-2, e.g. "US". */
  shipToCountry: string;
  /** ISO 4217, e.g. "USD". */
  currency: string;
}

export class FreightError extends Error {
  constructor(
    message: string,
    readonly code:
      | "not_configured"
      | "invalid_input"
      | "unavailable"
      | "upstream"
      | "auth" = "upstream",
  ) {
    super(message);
    this.name = "FreightError";
  }
}

// ---------------------------------------------------------------------------
// Defensive readers

function pick(obj: any, ...keys: string[]): any {
  if (!obj || typeof obj !== "object") return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function toNumber(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  // "US $3.20", "1,234.50", "3,20 €"
  let s = String(v).replace(/[^0-9.,-]/g, "");
  if (!s) return null;
  if (s.includes(",") && !s.includes(".")) {
    // A lone comma followed by exactly two digits is a decimal separator.
    s = /,\d{2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else {
    s = s.replace(/,/g, "");
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

function toBool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "y";
}

function toDays(v: unknown): number | null {
  const n = toNumber(v);
  if (n === null || n < 0 || n > 365) return null;
  return Math.round(n);
}

/** "7-15", "7 ~ 15 days", "Estimated delivery 12 days" -> [min, max]. */
function parseDayRange(text: unknown): [number | null, number | null] {
  if (typeof text !== "string" || !text) return [null, null];
  const range = text.match(/(\d{1,3})\s*(?:-|~|–|to)\s*(\d{1,3})/i);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    return [Math.min(a, b), Math.max(a, b)];
  }
  const single = text.match(/(\d{1,3})\s*(?:business\s+)?days?/i);
  if (single) {
    const n = Number(single[1]);
    return [n, n];
  }
  return [null, null];
}

function normalizeOption(raw: any, fallbackCurrency: string): ShippingOption | null {
  if (!raw || typeof raw !== "object") return null;

  const method = String(
    pick(raw, "code", "service_name", "serviceName", "logistics_code", "logisticsCode") ?? "",
  ).trim();
  const company = String(
    pick(raw, "company", "company_name", "companyName", "service_name_desc", "serviceName") ??
      method,
  ).trim();
  if (!method && !company) return null;

  const free = toBool(pick(raw, "free_shipping", "freeShipping", "is_free_shipping"));
  // Despite its name, shipping_fee_cent carries the amount in major units
  // ("2.38"). Fall back to the formatted label when it's missing.
  const fee =
    toNumber(pick(raw, "shipping_fee_cent", "shippingFeeCent", "shipping_fee", "shippingFee")) ??
    toNumber(pick(raw, "shipping_fee_format", "shippingFeeFormat"));
  const cost = free ? 0 : fee;
  if (cost === null || cost < 0) return null;

  const currency = String(
    pick(raw, "shipping_fee_currency", "shippingFeeCurrency", "currency") ?? fallbackCurrency,
  )
    .trim()
    .toUpperCase();

  let minDays = toDays(pick(raw, "min_delivery_days", "minDeliveryDays"));
  let maxDays = toDays(pick(raw, "max_delivery_days", "maxDeliveryDays"));
  if (minDays === null && maxDays === null) {
    [minDays, maxDays] = parseDayRange(
      pick(
        raw,
        "delivery_date_desc",
        "deliveryDateDesc",
        "estimated_delivery_time",
        "estimatedDeliveryTime",
        "guaranteed_delivery_days",
        "guaranteedDeliveryDays",
      ),
    );
  }
  if (minDays !== null && maxDays === null) maxDays = minDays;
  if (maxDays !== null && minDays === null) minDays = maxDays;
  if (minDays !== null && maxDays !== null && minDays > maxDays) {
    [minDays, maxDays] = [maxDays, minDays];
  }

  const trackingRaw = pick(raw, "tracking", "tracking_available", "trackingAvailable");
  const shipFromRaw = pick(raw, "ship_from_country", "shipFromCountry", "ship_from");

  return {
    method: method || company,
    company: company || method,
    cost: Math.round(cost * 100) / 100,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : fallbackCurrency,
    minDays,
    maxDays,
    // AliExpress omits the flag on most standard services, which are tracked.
    tracking: trackingRaw === undefined ? true : toBool(trackingRaw),
    free: free || cost === 0,
    shipFrom: shipFromRaw ? String(shipFromRaw).trim().toUpperCase() : null,
  };
}

/** Exported for tests: turn a raw API JSON body into options. */
export function parseFreightResponse(json: any, fallbackCurrency: string): ShippingOption[] {
  const resp = json?.aliexpress_ds_freight_query_response ?? json ?? {};
  const result = resp.result ?? resp.data ?? resp;

  const success = pick(result, "success", "is_success", "isSuccess");
  if (success !== undefined && !toBool(success)) {
    const msg = String(pick(result, "msg", "message", "error_msg", "errorMsg") ?? "").trim();
    const code = String(pick(result, "code", "error_code", "errorCode") ?? "").trim();
    throw new FreightError(
      msg
        ? `AliExpress can't quote shipping: ${msg}`
        : `AliExpress can't quote shipping${code ? ` (${code})` : ""}.`,
      "unavailable",
    );
  }

  const rawOptions = list(
    pick(result, "delivery_options", "deliveryOptions", "freight_list", "freightList"),
  );
  const seen = new Set<string>();
  const options: ShippingOption[] = [];
  for (const raw of rawOptions) {
    const option = normalizeOption(raw, fallbackCurrency);
    if (!option) continue;
    const key = `${option.method}|${option.shipFrom ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(option);
  }
  return options.sort((a, b) => a.cost - b.cost || (a.maxDays ?? 999) - (b.maxDays ?? 999));
}

// ---------------------------------------------------------------------------

export async function freightQuery(input: FreightQueryInput): Promise<ShippingOption[]> {
  const appKey = process.env.ALIEXPRESS_APP_KEY;
  const appSecret = process.env.ALIEXPRESS_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new FreightError(
      "AliExpress API is not configured: set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET.",
      "not_configured",
    );
  }
  if (!input.accessToken) {
    throw new FreightError("Connect your AliExpress account in Settings first.", "auth");
  }
  if (!/^\d{4,25}$/.test(input.productId)) {
    throw new FreightError("That AliExpress product id isn't valid.", "invalid_input");
  }
  const country = input.shipToCountry.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    throw new FreightError("Choose a valid destination country.", "invalid_input");
  }
  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new FreightError("Currency must be a 3-letter code such as USD.", "invalid_input");
  }
  const quantity = Math.floor(input.quantity);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) {
    throw new FreightError("Quantity must be between 1 and 999.", "invalid_input");
  }

  const queryDeliveryReq: Record<string, unknown> = {
    quantity,
    shipToCountry: country,
    productId: input.productId,
    locale: "en_US",
    language: "en_US",
    currency,
  };
  if (input.skuId) queryDeliveryReq.selectedSkuId = input.skuId;

  const params: Record<string, string> = {
    app_key: appKey,
    method: METHOD,
    timestamp: String(Date.now()),
    sign_method: "sha256",
    session: input.accessToken,
    queryDeliveryReq: JSON.stringify(queryDeliveryReq),
  };
  params.sign = signParams(params, appSecret);

  let res: Response;
  try {
    res = await fetch(`${GATEWAY}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new FreightError(
      timedOut
        ? "AliExpress took too long to quote shipping. Try again."
        : "Couldn't reach AliExpress to quote shipping. Try again.",
      "upstream",
    );
  }

  const json: any = await res.json().catch(() => null);
  if (!json) {
    throw new FreightError(
      `AliExpress returned an unreadable response (HTTP ${res.status}).`,
      "upstream",
    );
  }
  if (json.error_response) {
    const e = json.error_response;
    const msg = String(e.msg || e.sub_msg || e.message || e.code || "unknown error");
    const authFailure = /session|token|auth/i.test(`${e.code ?? ""} ${msg}`);
    throw new FreightError(
      authFailure
        ? "Your AliExpress connection has expired. Reconnect it in Settings."
        : `AliExpress: ${msg}`,
      authFailure ? "auth" : "upstream",
    );
  }
  if (!res.ok) {
    throw new FreightError(`AliExpress freight query failed with HTTP ${res.status}.`, "upstream");
  }
  if (json.code && String(json.code) !== "0" && json.message) {
    throw new FreightError(`AliExpress: ${json.message}`, "upstream");
  }

  return parseFreightResponse(json, currency);
}
