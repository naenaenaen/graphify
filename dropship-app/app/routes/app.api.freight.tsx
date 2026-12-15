// Shipping estimate resource route (loader only).
//
// GET /app/api/freight?productId=<ImportedProduct id>&skuId=<sourceSkuId>&country=US&quantity=1
//
// The product must belong to the authenticated shop. skuId is optional: it
// defaults to the first enabled variant. country defaults to the shop's
// ship-to country, quantity to 1. Quotes are in the product's currency so they
// add directly to the supplier cost.

import type { LoaderFunctionArgs } from "react-router";
import { data } from "react-router";

import db from "../db.server";
import { authenticate } from "../shopify.server";
import { aliexpressToken, getSettings } from "../lib/settings.server";
import {
  FreightError,
  freightQuery,
  type ShippingOption,
} from "../lib/sources/aliexpress-freight.server";
import type { ImportVariant } from "../lib/types";

export type { ShippingOption };

export interface FreightVariantSummary {
  skuId: string;
  cost: number;
  price: number;
}

export type FreightResult =
  | {
      ok: true;
      productId: string;
      country: string;
      quantity: number;
      currency: string;
      variant: FreightVariantSummary;
      options: ShippingOption[];
      /** ISO timestamp of when AliExpress produced this quote. */
      quotedAt: string;
      cached: boolean;
    }
  | {
      ok: false;
      error: string;
      code:
        | "invalid_input"
        | "not_found"
        | "unsupported"
        | "not_connected"
        | "not_configured"
        | "unavailable"
        | "rate_limited"
        | "upstream";
      retryAfter?: number;
    };

// ---------------------------------------------------------------------------
// Small in-memory cache and per-shop rate limit (single instance).

const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 2_000;
const cache = new Map<string, { at: number; options: ShippingOption[] }>();

const RATE_LIMIT = 30;
const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

function rateLimit(shop: string): number | null {
  const now = Date.now();
  const recent = (hits.get(shop) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    hits.set(shop, recent);
    return Math.max(1, Math.ceil((WINDOW_MS - (now - recent[0])) / 1000));
  }
  recent.push(now);
  hits.set(shop, recent);
  if (hits.size > 5_000) {
    for (const [key, times] of hits) {
      if (!times.some((t) => now - t < WINDOW_MS)) hits.delete(key);
    }
  }
  return null;
}

function cacheGet(key: string) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit;
}

function cacheSet(key: string, options: ShippingOption[]) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), options });
}

// ---------------------------------------------------------------------------

function fail(
  error: string,
  code: Extract<FreightResult, { ok: false }>["code"],
  status: number,
  retryAfter?: number,
) {
  return data<FreightResult>(
    { ok: false, error, code, ...(retryAfter ? { retryAfter } : {}) },
    {
      status,
      headers: retryAfter ? { "Retry-After": String(retryAfter) } : undefined,
    },
  );
}

function parseVariants(json: string): ImportVariant[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v) => v && typeof v === "object") : [];
  } catch {
    return [];
  }
}

const money = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);

  const productId = (url.searchParams.get("productId") ?? "").trim();
  if (!productId || productId.length > 64) {
    return fail("Missing product id.", "invalid_input", 400);
  }
  const skuParam = (url.searchParams.get("skuId") ?? "").trim();
  if (skuParam.length > 64) return fail("That variant id isn't valid.", "invalid_input", 400);

  const quantityParam = url.searchParams.get("quantity");
  const quantity = quantityParam === null || quantityParam === "" ? 1 : Number(quantityParam);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return fail("Quantity must be a whole number between 1 and 999.", "invalid_input", 400);
  }

  const product = await db.importedProduct.findFirst({
    where: { id: productId, shop },
    select: { id: true, source: true, sourceId: true, currency: true, variantsJson: true },
  });
  if (!product) {
    return fail("That product isn't in your import list any more.", "not_found", 404);
  }
  if (product.source !== "aliexpress") {
    return fail(
      "Live shipping quotes are only available for AliExpress products.",
      "unsupported",
      422,
    );
  }

  const variants = parseVariants(product.variantsJson);
  const variant = skuParam
    ? variants.find((v) => String(v.sourceSkuId ?? "") === skuParam)
    : (variants.find((v) => v.enabled !== false) ?? variants[0]);
  if (!variant) {
    return fail(
      skuParam ? "That variant isn't part of this product." : "This product has no variants.",
      "not_found",
      404,
    );
  }

  const settings = await getSettings(shop);
  const countryParam = (url.searchParams.get("country") ?? "").trim().toUpperCase();
  const country = countryParam || settings.shipToCountry || "US";
  if (!/^[A-Z]{2}$/.test(country)) {
    return fail("Choose a valid destination country.", "invalid_input", 400);
  }
  const currency = /^[A-Z]{3}$/i.test(product.currency) ? product.currency.toUpperCase() : "USD";
  const skuId = String(variant.sourceSkuId ?? "");

  const summary: FreightVariantSummary = {
    skuId,
    cost: money(variant.cost),
    price: money(variant.price),
  };

  const cacheKey = [shop, product.sourceId, skuId, country, quantity, currency].join("|");
  const cached = cacheGet(cacheKey);
  if (cached) {
    return data<FreightResult>({
      ok: true,
      productId: product.id,
      country,
      quantity,
      currency,
      variant: summary,
      options: cached.options,
      quotedAt: new Date(cached.at).toISOString(),
      cached: true,
    });
  }

  const retryAfter = rateLimit(shop);
  if (retryAfter) {
    return fail(
      `Too many shipping quotes this minute. Try again in ${retryAfter}s.`,
      "rate_limited",
      429,
      retryAfter,
    );
  }

  const accessToken = await aliexpressToken(settings);
  if (!accessToken) {
    return fail(
      "Connect your AliExpress account in Settings to see shipping quotes.",
      "not_connected",
      409,
    );
  }

  try {
    const options = await freightQuery({
      accessToken,
      productId: product.sourceId,
      skuId,
      quantity,
      shipToCountry: country,
      currency,
    });
    cacheSet(cacheKey, options);
    return data<FreightResult>({
      ok: true,
      productId: product.id,
      country,
      quantity,
      currency,
      variant: summary,
      options,
      quotedAt: new Date().toISOString(),
      cached: false,
    });
  } catch (error) {
    if (error instanceof FreightError) {
      switch (error.code) {
        case "not_configured":
          return fail(error.message, "not_configured", 503);
        case "auth":
          return fail(error.message, "not_connected", 409);
        case "invalid_input":
          return fail(error.message, "invalid_input", 400);
        case "unavailable":
          return fail(error.message, "unavailable", 422);
        default:
          return fail(error.message, "upstream", 502);
      }
    }
    console.error("[app.api.freight] failed", error);
    return fail("Something went wrong while quoting shipping. Try again.", "upstream", 500);
  }
};
