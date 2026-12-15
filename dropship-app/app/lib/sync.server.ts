// Supplier auto-sync: price and stock monitoring for pushed products.
//
// syncProduct() re-fetches one product from its supplier, writes the new
// costs and stock onto the stored variants (matched by sourceSkuId), reprices
// only the variants whose cost moved, and pushes the result to Shopify.
// Variants the supplier no longer has, or has at zero stock, are made
// unsellable in Shopify (inventory tracked + DENY overselling). Optionally the
// whole product is moved to draft when every variant is sold out, and brought
// back to active when stock returns (only if DropFlow was the one that hid it).
//
// syncShop() runs syncProduct() over a shop's pushed products, least recently
// synced first, inside a time budget, isolating failures per product.

import db from "../db.server";
import type { ImportedProduct, ShopSettings } from "@prisma/client";
import { unauthenticated } from "../shopify.server";
import { fetchFromUrl, parseImported } from "./importer.server";
import { METAFIELD_NAMESPACE, pushToShopify } from "./shopify-push.server";
import { getSettings, rulesFrom } from "./settings.server";
import { compareAtPrice, sellingPrice } from "./pricing";
import type { ImportVariant, NormalizedProduct } from "./types";

export type AdminGraphql = (
  query: string,
  options?: { variables?: Record<string, unknown> },
) => Promise<Response>;

export interface CostChange {
  productId: string;
  productTitle: string;
  sourceSkuId: string;
  variantTitle: string;
  currency: string;
  oldCost: number;
  newCost: number;
  oldPrice: number;
  newPrice: number;
}

export interface StockChange {
  productId: string;
  productTitle: string;
  sourceSkuId: string;
  variantTitle: string;
  /** "missing" when the supplier no longer lists the SKU at all. */
  reason: "zero_stock" | "missing";
}

export interface SyncProductResult {
  costChanges: CostChange[];
  outOfStock: StockChange[];
  /** True when Shopify received updated prices (a push with repriced variants). */
  priceUpdated: boolean;
  /** True when anything was sent to Shopify on this run. */
  pushed: boolean;
  /** Variants that came back into stock since the last sync. */
  backInStock: StockChange[];
  /** Product status change applied by the sync, if any. */
  statusChange: "unpublished" | "republished" | null;
}

export interface SyncOptions {
  /** Move the product to draft when every enabled variant is sold out. */
  unpublishWhenSoldOut?: boolean;
  /** Ignore cost moves smaller than this (in product currency). Default 0.01. */
  minCostDelta?: number;
}

const AUTO_UNPUBLISHED_KEY = "auto_unpublished";
const SOURCE_SKU_KEY = "source_sku";

/** True when DROPFLOW_SYNC_UNPUBLISH_SOLD_OUT is "true" / "1". */
export function unpublishSoldOutFromEnv(): boolean {
  const v = (process.env.DROPFLOW_SYNC_UNPUBLISH_SOLD_OUT ?? "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function optionKey(values: string[]) {
  return values.map((v) => v.trim().toLowerCase()).join("\u0001");
}

export function variantTitle(v: Pick<ImportVariant, "optionValues" | "sourceSkuId">) {
  const t = v.optionValues.filter(Boolean).join(" / ");
  return t || "Default";
}

export function isOutOfStock(v: Pick<ImportVariant, "stock">): boolean {
  return v.stock != null && Number.isFinite(v.stock) && v.stock <= 0;
}

export interface MergeResult {
  variants: ImportVariant[];
  costChanges: Omit<CostChange, "productId" | "productTitle" | "currency">[];
  outOfStock: Omit<StockChange, "productId" | "productTitle">[];
  backInStock: Omit<StockChange, "productId" | "productTitle">[];
  /** Any enabled variant's in-stock / sold-out state differs from before. */
  stockStateChanged: boolean;
}

/**
 * Merge freshly fetched supplier variants into the stored ones. Keeps every
 * merchant edit (enabled flags, SKUs, images, manual prices) except the price
 * of variants whose supplier cost changed, which is recomputed from the rules.
 */
export function mergeSupplierVariants(
  stored: ImportVariant[],
  fetched: ImportVariant[],
  settings: ShopSettings,
  options: Pick<SyncOptions, "minCostDelta"> = {},
): MergeResult {
  const rules = rulesFrom(settings);
  const minDelta = options.minCostDelta ?? 0.01;

  const bySku = new Map<string, ImportVariant>();
  const byOptions = new Map<string, ImportVariant>();
  for (const f of fetched) {
    if (f.sourceSkuId) bySku.set(String(f.sourceSkuId), f);
    if (f.optionValues.length) byOptions.set(optionKey(f.optionValues), f);
  }
  const single = fetched.length === 1 ? fetched[0] : undefined;

  const costChanges: MergeResult["costChanges"] = [];
  const outOfStock: MergeResult["outOfStock"] = [];
  const backInStock: MergeResult["backInStock"] = [];
  let stockStateChanged = false;

  const variants = stored.map((v) => {
    const match =
      (v.sourceSkuId && bySku.get(String(v.sourceSkuId))) ||
      (v.optionValues.length ? byOptions.get(optionKey(v.optionValues)) : undefined) ||
      (stored.length === 1 ? single : undefined);

    const next: ImportVariant = { ...v };
    const title = variantTitle(v);
    const wasOut = isOutOfStock(v);

    if (!match) {
      next.stock = 0;
    } else {
      next.stock = match.stock == null || !Number.isFinite(match.stock) ? null : Math.max(0, Math.floor(match.stock));
      if (match.sourceSkuAttr && !next.sourceSkuAttr) next.sourceSkuAttr = match.sourceSkuAttr;

      const newCost = round2(match.cost);
      // A zero or invalid cost is a parse failure, not a free product: keep ours.
      if (Number.isFinite(newCost) && newCost > 0 && Math.abs(newCost - v.cost) >= minDelta) {
        const newPrice = sellingPrice(newCost, rules);
        if (newPrice > 0) {
          costChanges.push({
            sourceSkuId: v.sourceSkuId,
            variantTitle: title,
            oldCost: v.cost,
            newCost,
            oldPrice: v.price,
            newPrice,
          });
          next.cost = newCost;
          next.price = newPrice;
          next.compareAtPrice = compareAtPrice(newPrice, rules);
        }
      }
    }

    const isOut = isOutOfStock(next);
    if (v.enabled) {
      if (isOut) {
        outOfStock.push({
          sourceSkuId: v.sourceSkuId,
          variantTitle: title,
          reason: match ? "zero_stock" : "missing",
        });
      } else if (wasOut) {
        backInStock.push({ sourceSkuId: v.sourceSkuId, variantTitle: title, reason: "zero_stock" });
      }
      if (isOut !== wasOut) stockStateChanged = true;
    }
    return next;
  });

  return { variants, costChanges, outOfStock, backInStock, stockStateChanged };
}

// ---------------------------------------------------------------------------
// Shopify calls
// ---------------------------------------------------------------------------

async function gql<T = any>(
  graphql: AdminGraphql,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const res = await graphql(query, variables ? { variables } : undefined);
  const json: any = await res.json();
  if (json.errors?.length) {
    const msg = Array.isArray(json.errors)
      ? json.errors.map((e: any) => e.message).join("; ")
      : String(json.errors);
    throw new Error(`Shopify: ${msg}`);
  }
  return json.data as T;
}

function userErrors(payload: any, what: string) {
  const errs = payload?.userErrors;
  if (errs?.length) throw new Error(`${what}: ${errs.map((e: any) => e.message).join("; ")}`);
}

const PRODUCT_STATE = `#graphql
  query dropflowSyncProductState($id: ID!, $after: String) {
    product(id: $id) {
      id
      status
      autoUnpublished: metafield(namespace: "${METAFIELD_NAMESPACE}", key: "${AUTO_UNPUBLISHED_KEY}") { value }
      variants(first: 250, after: $after) {
        nodes {
          id
          selectedOptions { name value }
          sourceSku: metafield(namespace: "${METAFIELD_NAMESPACE}", key: "${SOURCE_SKU_KEY}") { value }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }`;

interface ShopifyVariantRef {
  id: string;
  options: string[];
  sourceSku: string | null;
}

interface ProductState {
  status: "ACTIVE" | "DRAFT" | "ARCHIVED" | "UNLISTED";
  autoUnpublished: boolean;
  variants: ShopifyVariantRef[];
}

async function readProductState(graphql: AdminGraphql, productId: string): Promise<ProductState | null> {
  let after: string | null = null;
  let state: ProductState | null = null;
  // 2048 variants max -> at most 9 pages.
  for (let page = 0; page < 10; page++) {
    const data: any = await gql(graphql, PRODUCT_STATE, { id: productId, after });
    const p = data?.product;
    if (!p) return null;
    if (!state) {
      state = {
        status: p.status,
        autoUnpublished: p.autoUnpublished?.value === "true",
        variants: [],
      };
    }
    for (const n of p.variants.nodes) {
      state.variants.push({
        id: n.id,
        options: (n.selectedOptions ?? []).map((o: any) => String(o.value)),
        sourceSku: n.sourceSku?.value && n.sourceSku.value !== "-" ? n.sourceSku.value : null,
      });
    }
    if (!p.variants.pageInfo.hasNextPage) break;
    after = p.variants.pageInfo.endCursor;
  }
  return state;
}

const VARIANTS_BULK_UPDATE = `#graphql
  mutation dropflowSyncVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants) {
      productVariants { id }
      userErrors { field message }
    }
  }`;

/**
 * Make sold-out variants unsellable: track inventory (variants created by
 * productSet start with 0 available) and deny overselling. The push resets
 * every variant to untracked, so this runs after each push.
 */
async function blockSoldOutVariants(
  graphql: AdminGraphql,
  productId: string,
  shopifyVariants: ShopifyVariantRef[],
  soldOut: ImportVariant[],
) {
  if (!soldOut.length) return;
  const skuSet = new Set(soldOut.map((v) => String(v.sourceSkuId)).filter(Boolean));
  const optSet = new Set(
    soldOut.map((v) => optionKey(v.optionValues.length ? v.optionValues : ["Default Title"])),
  );
  const ids = shopifyVariants
    .filter((sv) => (sv.sourceSku && skuSet.has(sv.sourceSku)) || (!sv.sourceSku && optSet.has(optionKey(sv.options))))
    .map((sv) => sv.id);

  for (let i = 0; i < ids.length; i += 250) {
    const chunk = ids.slice(i, i + 250).map((id) => ({
      id,
      inventoryPolicy: "DENY",
      inventoryItem: { tracked: true },
    }));
    const data: any = await gql(graphql, VARIANTS_BULK_UPDATE, { productId, variants: chunk });
    userErrors(data?.productVariantsBulkUpdate, "Couldn't mark sold-out variants");
  }
}

const METAFIELDS_SET = `#graphql
  mutation dropflowSyncFlag($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }`;

const METAFIELDS_DELETE = `#graphql
  mutation dropflowSyncUnflag($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      deletedMetafields { key }
      userErrors { field message }
    }
  }`;

async function setAutoUnpublished(graphql: AdminGraphql, productId: string, on: boolean) {
  if (on) {
    const data: any = await gql(graphql, METAFIELDS_SET, {
      metafields: [
        { ownerId: productId, namespace: METAFIELD_NAMESPACE, key: AUTO_UNPUBLISHED_KEY, type: "boolean", value: "true" },
      ],
    });
    userErrors(data?.metafieldsSet, "Couldn't flag the product as hidden by sync");
  } else {
    const data: any = await gql(graphql, METAFIELDS_DELETE, {
      metafields: [{ ownerId: productId, namespace: METAFIELD_NAMESPACE, key: AUTO_UNPUBLISHED_KEY }],
    });
    userErrors(data?.metafieldsDelete, "Couldn't clear the sync flag");
  }
}

// ---------------------------------------------------------------------------
// syncProduct
// ---------------------------------------------------------------------------

export class SyncSkipped extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncSkipped";
  }
}

/**
 * Sync one pushed product with its supplier. Throws with a merchant-readable
 * message on failure; the stored product is only written on success.
 */
export async function syncProduct(
  shop: string,
  graphql: AdminGraphql,
  importedProduct: ImportedProduct,
  settings: ShopSettings,
  options: SyncOptions = {},
): Promise<SyncProductResult> {
  if (importedProduct.shop !== shop || settings.shop !== shop) {
    throw new Error("Product and settings belong to a different shop.");
  }
  if (importedProduct.status !== "pushed" || !importedProduct.shopifyProductId) {
    throw new SyncSkipped("Push this product to Shopify before syncing it.");
  }
  const shopifyProductId = importedProduct.shopifyProductId;
  const parsed = parseImported(importedProduct);

  let fresh: NormalizedProduct;
  try {
    fresh = await fetchFromUrl(importedProduct.sourceUrl, settings);
  } catch (e) {
    throw new Error(`Supplier fetch failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (fresh.sourceId && importedProduct.sourceId && String(fresh.sourceId) !== String(importedProduct.sourceId)) {
    throw new Error("The supplier link now points to a different product. Re-import it to keep syncing.");
  }
  if (!fresh.variants.length || !fresh.variants.some((v) => Number.isFinite(v.cost) && v.cost > 0)) {
    throw new Error("The supplier returned no prices for this product, so nothing was changed. It may be delisted.");
  }
  if (fresh.currency && parsed.currency && fresh.currency.toUpperCase() !== parsed.currency.toUpperCase()) {
    throw new Error(
      `The supplier now quotes ${fresh.currency} but this product is stored in ${parsed.currency}. Re-import it to sync prices.`,
    );
  }

  const merge = mergeSupplierVariants(parsed.variants, fresh.variants, settings, options);
  const meta = { productId: importedProduct.id, productTitle: importedProduct.title };
  const costChanges: CostChange[] = merge.costChanges.map((c) => ({ ...meta, currency: parsed.currency, ...c }));
  const outOfStock: StockChange[] = merge.outOfStock.map((s) => ({ ...meta, ...s }));
  const backInStock: StockChange[] = merge.backInStock.map((s) => ({ ...meta, ...s }));

  const enabled = merge.variants.filter((v) => v.enabled);
  const allSoldOut = enabled.length > 0 && enabled.every(isOutOfStock);
  const firstSync = !importedProduct.lastSyncedAt;
  // Only costs on enabled variants reach Shopify.
  const enabledCostChanged = merge.costChanges.some((c) =>
    enabled.some((v) => v.sourceSkuId === c.sourceSkuId),
  );

  const state = await readProductState(graphql, shopifyProductId);
  if (!state) {
    throw new Error("This product was deleted in Shopify. Remove it from DropFlow or push it again.");
  }

  let statusChange: SyncProductResult["statusChange"] = null;
  let targetStatus: "ACTIVE" | "DRAFT" | null =
    state.status === "ACTIVE" || state.status === "DRAFT" ? state.status : null;
  if (targetStatus === "ACTIVE" && allSoldOut && options.unpublishWhenSoldOut) {
    targetStatus = "DRAFT";
    statusChange = "unpublished";
  } else if (targetStatus === "DRAFT" && !allSoldOut && state.autoUnpublished) {
    targetStatus = "ACTIVE";
    statusChange = "republished";
  }

  const needsPush =
    targetStatus !== null &&
    (enabledCostChanged || merge.stockStateChanged || firstSync || statusChange !== null);

  let pushed = false;
  if (needsPush && targetStatus) {
    await pushToShopify(graphql, { ...parsed, variants: merge.variants }, targetStatus);
    pushed = true;
    // productSet resets every variant to untracked; re-apply sold-out blocks.
    const refreshed = (await readProductState(graphql, shopifyProductId)) ?? state;
    await blockSoldOutVariants(
      graphql,
      shopifyProductId,
      refreshed.variants,
      enabled.filter(isOutOfStock),
    );
    if (statusChange === "unpublished") await setAutoUnpublished(graphql, shopifyProductId, true);
    if (statusChange === "republished") await setAutoUnpublished(graphql, shopifyProductId, false);
  }

  // Shop-scoped write; the stored data mirrors the supplier even when the
  // Shopify product is archived (no push), so the merchant sees current costs.
  await db.importedProduct.updateMany({
    where: { id: importedProduct.id, shop },
    data: {
      variantsJson: JSON.stringify(merge.variants),
      lastSyncedAt: new Date(),
    },
  });

  return {
    costChanges,
    outOfStock,
    backInStock,
    priceUpdated: pushed && enabledCostChanged,
    pushed,
    statusChange,
  };
}

// ---------------------------------------------------------------------------
// syncShop
// ---------------------------------------------------------------------------

export interface SyncShopError {
  productId: string;
  title: string;
  message: string;
}

export interface SyncShopResult {
  shop: string;
  /** Products checked successfully. */
  synced: number;
  failed: number;
  /** Pushed products left for the next run because the budget ran out. */
  remaining: number;
  pushed: number;
  priceUpdates: number;
  costChanges: CostChange[];
  outOfStock: StockChange[];
  backInStock: StockChange[];
  errors: SyncShopError[];
  timedOut: boolean;
  durationMs: number;
}

export interface SyncShopOptions extends SyncOptions {
  /** Total time this shop may use. Default 50 s. */
  budgetMs?: number;
  /** A product is only started if at least this much budget remains. Default 8 s. */
  perProductReserveMs?: number;
  /** Max products considered per run. Default 500. */
  maxProducts?: number;
  /** Pause between products to stay polite to supplier sites. Default 250 ms. */
  pauseMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sync a shop's pushed products, least recently synced first. Each product's
 * failure is recorded and does not stop the run; failed products still get
 * lastSyncedAt bumped so one broken listing can't starve the rest.
 */
export async function syncShop(shop: string, opts: SyncShopOptions = {}): Promise<SyncShopResult> {
  const started = Date.now();
  const budgetMs = opts.budgetMs ?? 50_000;
  const reserve = opts.perProductReserveMs ?? 8_000;
  const pauseMs = opts.pauseMs ?? 250;
  const deadline = started + budgetMs;

  const result: SyncShopResult = {
    shop,
    synced: 0,
    failed: 0,
    remaining: 0,
    pushed: 0,
    priceUpdates: 0,
    costChanges: [],
    outOfStock: [],
    backInStock: [],
    errors: [],
    timedOut: false,
    durationMs: 0,
  };

  const { admin } = await unauthenticated.admin(shop);
  const graphql: AdminGraphql = (query, options) => admin.graphql(query, options as any);
  const settings = await getSettings(shop);
  const options: SyncOptions = {
    unpublishWhenSoldOut: opts.unpublishWhenSoldOut ?? unpublishSoldOutFromEnv(),
    minCostDelta: opts.minCostDelta,
  };

  const products = await db.importedProduct.findMany({
    where: { shop, status: "pushed", shopifyProductId: { not: null } },
    orderBy: [{ lastSyncedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: opts.maxProducts ?? 500,
  });

  for (let i = 0; i < products.length; i++) {
    if (Date.now() + reserve > deadline) {
      result.timedOut = true;
      result.remaining = products.length - i;
      break;
    }
    const product = products[i];
    try {
      const r = await syncProduct(shop, graphql, product, settings, options);
      result.synced++;
      if (r.pushed) result.pushed++;
      if (r.priceUpdated) result.priceUpdates++;
      result.costChanges.push(...r.costChanges);
      result.outOfStock.push(...r.outOfStock);
      result.backInStock.push(...r.backInStock);
    } catch (e) {
      result.failed++;
      const message = e instanceof Error ? e.message : String(e);
      result.errors.push({ productId: product.id, title: product.title, message });
      console.error(`[sync] ${shop} ${product.id}: ${message}`);
      await db.importedProduct
        .updateMany({ where: { id: product.id, shop }, data: { lastSyncedAt: new Date() } })
        .catch(() => undefined);
    }
    if (pauseMs > 0 && i < products.length - 1) await sleep(pauseMs);
  }

  result.durationMs = Date.now() - started;
  return result;
}
