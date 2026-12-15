// AliExpress product discovery through the Dropshipping (DS) API.
//
// Two entry points:
//   - searchProducts: keyword search ("aliexpress.ds.text.search")
//   - recommendFeed:  curated feeds such as "DS bestseller"
//                     ("aliexpress.ds.recommend.feed.get")
//
// Both normalise into DiscoveredProduct. AliExpress responses wrap lists in
// objects ({ products: { selection_search_product: [...] } }), mix camelCase
// and snake_case between methods, and send numbers as strings ("1,234",
// "96.8%", "US $3.20"), so every field is read defensively.

import { aliexpressCall, list } from "./aliexpress.server";

export interface DiscoveredProduct {
  productId: string;
  title: string;
  image: string | null;
  /** Current sale price in `currency`. 0 when AliExpress didn't send one. */
  price: number;
  /** Price before discount, or null when there is no discount. */
  originalPrice: number | null;
  currency: string;
  /** Lifetime / recent order volume as reported by AliExpress. */
  orders: number;
  /** 0-5 stars, or null when the item has no rating yet. */
  rating: number | null;
  url: string;
}

export interface DiscoverPage {
  items: DiscoveredProduct[];
  page: number;
  pageSize: number;
  /** Total matches AliExpress reports, when it reports one. */
  total: number | null;
  hasMore: boolean;
}

export type DiscoverSort =
  | "orders,desc"
  | "comments,desc"
  | "min_price,asc"
  | "min_price,desc";

export const DISCOVER_SORTS: DiscoverSort[] = [
  "orders,desc",
  "comments,desc",
  "min_price,asc",
  "min_price,desc",
];

export function isDiscoverSort(v: unknown): v is DiscoverSort {
  return typeof v === "string" && (DISCOVER_SORTS as string[]).includes(v);
}

export const PAGE_SIZE = 20;

// ---------------------------------------------------------------------------
// Defensive field readers
// ---------------------------------------------------------------------------

/** First non-empty value among several candidate keys. */
function pick(o: any, ...keys: string[]): any {
  if (!o || typeof o !== "object") return undefined;
  for (const k of keys) {
    const v = o[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

/** Parse "US $1,234.50", "1.234", "96.5%", 12 -> number, or null. */
export function parseNumber(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  // Ranges such as "3.20 - 5.10": take the low end.
  s = s.split(/\s*[-~]\s*(?=\D*\d)/)[0] ?? s;
  // "1,234.50" -> "1234.50"; "1.234,50" -> "1234.50"
  if (/\d,\d{1,2}$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\D*\d{1,3}(,\d{3})+(\.\d+)?\D*$/.test(s)) s = s.replace(/,/g, "");
  else if (/\d,\d{1,2}\D*$/.test(s)) s = s.replace(",", ".");
  const m = s.match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  let n = parseFloat(m[0]);
  if (!Number.isFinite(n)) return null;
  // Volume shorthand: "1.2k", "3w" (wan, 10k), "2m"
  const suffix = s.slice((m.index ?? 0) + m[0].length).trim().toLowerCase();
  if (suffix.startsWith("k") || suffix.startsWith("+k")) n *= 1_000;
  else if (suffix.startsWith("w")) n *= 10_000;
  else if (suffix.startsWith("m")) n *= 1_000_000;
  return n;
}

function httpsUrl(u: unknown): string | null {
  if (!u) return null;
  const s = String(u).trim();
  if (!s) return null;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("http://")) return `https://${s.slice(7)}`;
  if (s.startsWith("https://")) return s;
  return null;
}

/**
 * AliExpress reports rating either as a 0-5 score ("4.8") or as a positive
 * feedback percentage ("96.4%"). Normalise to 0-5 stars, one decimal.
 */
function parseRating(score: unknown, evaluateRate: unknown): number | null {
  const s = parseNumber(score);
  if (s !== null && s > 0 && s <= 5) return Math.round(s * 10) / 10;
  const r = parseNumber(evaluateRate);
  if (r !== null && r > 0) {
    const pct = r <= 1 ? r * 100 : r;
    if (pct <= 100) return Math.round((pct / 20) * 10) / 10;
  }
  if (s !== null && s > 5 && s <= 100) return Math.round((s / 20) * 10) / 10;
  return null;
}

const PRODUCT_ID = /^\d{6,20}$/;

export function productUrl(productId: string) {
  return `https://www.aliexpress.com/item/${productId}.html`;
}

/** Normalise one product from either the search or the feed response. */
export function normalizeDiscovered(raw: any, fallbackCurrency: string): DiscoveredProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const productId = String(
    pick(raw, "itemId", "item_id", "product_id", "productId", "id") ?? "",
  ).trim();
  if (!PRODUCT_ID.test(productId)) return null;

  const title = String(
    pick(raw, "title", "product_title", "subject", "productTitle") ?? "",
  ).trim();

  const image = httpsUrl(
    pick(raw, "itemMainPic", "item_main_pic", "product_main_image_url", "image", "imageUrl") ??
      list(pick(raw, "product_small_image_urls", "productSmallImageUrls"))[0],
  );

  const price =
    parseNumber(
      pick(
        raw,
        "targetSalePrice",
        "target_sale_price",
        "salePrice",
        "sale_price",
        "app_sale_price",
        "target_app_sale_price",
        "min_price",
      ),
    ) ?? 0;

  const original = parseNumber(
    pick(
      raw,
      "targetOriginalPrice",
      "target_original_price",
      "originalPrice",
      "original_price",
    ),
  );

  const currency = String(
    pick(
      raw,
      "targetSalePriceCurrency",
      "target_sale_price_currency",
      "salePriceCurrency",
      "sale_price_currency",
      "target_original_price_currency",
      "originalPriceCurrency",
    ) ?? fallbackCurrency,
  )
    .trim()
    .toUpperCase();

  const orders =
    parseNumber(pick(raw, "orders", "lastest_volume", "latest_volume", "volume", "sales")) ?? 0;

  const rating = parseRating(
    pick(raw, "score", "evaluate_score", "avg_evaluation_rating", "star"),
    pick(raw, "evaluateRate", "evaluate_rate", "positive_feedback_rate"),
  );

  const url =
    httpsUrl(pick(raw, "itemUrl", "item_url", "product_detail_url", "promotion_link")) ??
    productUrl(productId);

  return {
    productId,
    title: title || `AliExpress product ${productId}`,
    image,
    price: Math.round(price * 100) / 100,
    originalPrice:
      original !== null && original > price ? Math.round(original * 100) / 100 : null,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : fallbackCurrency,
    orders: Math.max(0, Math.round(orders)),
    rating,
    // Always link to the canonical item page: affiliate / tracking links in
    // the feed don't carry the product id in a form detectSource() reads.
    url: /\/item\/\d+\.html/.test(url) ? url.split("?")[0]! : productUrl(productId),
  };
}

/** Drop duplicates, products without a price, and out-of-range prices. */
function finalise(
  raw: any[],
  currency: string,
  minPrice?: number | null,
  maxPrice?: number | null,
): DiscoveredProduct[] {
  const seen = new Set<string>();
  const out: DiscoveredProduct[] = [];
  for (const r of raw) {
    const p = normalizeDiscovered(r, currency);
    if (!p || seen.has(p.productId)) continue;
    if (minPrice != null && p.price > 0 && p.price < minPrice) continue;
    if (maxPrice != null && p.price > maxPrice) continue;
    seen.add(p.productId);
    out.push(p);
  }
  return out;
}

/** Find the response body, trying the method's wrapper key first. */
function unwrap(json: any, method: string) {
  const key = `${method.replace(/\./g, "_")}_response`;
  return json?.[key] ?? json;
}

function assertOk(body: any) {
  const code = pick(body, "rsp_code", "resp_code", "code");
  const msg = pick(body, "rsp_msg", "resp_msg", "msg", "message");
  if (code !== undefined && !["0", "200", "00"].includes(String(code))) {
    throw new Error(`AliExpress: ${msg || `request failed (code ${code})`}`);
  }
}

// ---------------------------------------------------------------------------
// Keyword search
// ---------------------------------------------------------------------------

export interface SearchOptions {
  accessToken: string;
  keywords: string;
  page?: number;
  sort?: DiscoverSort;
  shipToCountry: string;
  currency: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  category?: string | null;
}

export async function searchProducts(opts: SearchOptions): Promise<DiscoverPage> {
  const keywords = opts.keywords.trim().slice(0, 120);
  if (!keywords) throw new Error("Enter a keyword to search AliExpress.");
  const page = clampPage(opts.page);
  const method = "aliexpress.ds.text.search";

  const params: Record<string, string> = {
    keyWord: keywords,
    local: "en_US",
    countryCode: opts.shipToCountry.toUpperCase(),
    currency: opts.currency.toUpperCase(),
    pageSize: String(PAGE_SIZE),
    pageIndex: String(page),
    sortBy: opts.sort ?? "orders,desc",
  };
  if (opts.category && /^\d+$/.test(opts.category)) params.categoryId = opts.category;

  const json = await aliexpressCall(method, params, opts.accessToken);
  const body = unwrap(json, method);
  assertOk(body);
  const data = body?.data ?? body?.result ?? body;
  assertOk(data);

  const rawItems = list(data?.products ?? data?.product_list ?? data?.items);
  const items = finalise(rawItems, opts.currency.toUpperCase(), opts.minPrice, opts.maxPrice);
  const total = parseNumber(pick(data, "totalCount", "total_count", "total_record_count"));

  return {
    items,
    page,
    pageSize: PAGE_SIZE,
    total,
    // Decide on the raw count: local price filtering can shrink a page
    // without meaning the results ran out.
    hasMore: total !== null ? page * PAGE_SIZE < total : rawItems.length >= PAGE_SIZE,
  };
}

// ---------------------------------------------------------------------------
// Curated feeds
// ---------------------------------------------------------------------------

export interface FeedOptions {
  accessToken: string;
  feedName?: string;
  page?: number;
  shipToCountry: string;
  currency: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  category?: string | null;
  sort?: DiscoverSort;
}

export const BESTSELLER_FEED = "DS bestseller";

export async function recommendFeed(opts: FeedOptions): Promise<DiscoverPage> {
  const page = clampPage(opts.page);
  const method = "aliexpress.ds.recommend.feed.get";
  const params: Record<string, string> = {
    feed_name: (opts.feedName || BESTSELLER_FEED).slice(0, 80),
    page_no: String(page),
    page_size: String(PAGE_SIZE),
    target_currency: opts.currency.toUpperCase(),
    target_language: "EN",
    country: opts.shipToCountry.toUpperCase(),
  };
  if (opts.category && /^\d+$/.test(opts.category)) params.category_id = opts.category;
  if (opts.sort) params.sort = feedSort(opts.sort);

  const json = await aliexpressCall(method, params, opts.accessToken);
  const body = unwrap(json, method);
  assertOk(body);
  const result = body?.result ?? body?.data ?? body;
  assertOk(result);

  const rawItems = list(result?.products ?? result?.product_list);
  const items = finalise(rawItems, opts.currency.toUpperCase(), opts.minPrice, opts.maxPrice);
  const total = parseNumber(pick(result, "total_record_count", "totalCount", "total_count"));

  return {
    items,
    page,
    pageSize: PAGE_SIZE,
    total,
    hasMore: total !== null ? page * PAGE_SIZE < total : rawItems.length >= PAGE_SIZE,
  };
}

/** The feed API uses "volumeDesc"-style sort names. */
function feedSort(sort: DiscoverSort): string {
  switch (sort) {
    case "min_price,asc":
      return "priceAsc";
    case "min_price,desc":
      return "priceDesc";
    case "comments,desc":
      return "DSRratingDesc";
    default:
      return "volumeDesc";
  }
}

function clampPage(p: unknown) {
  const n = Math.floor(Number(p));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 60) : 1;
}
