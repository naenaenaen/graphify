// Server side of bulk operations: chunked import, reprice drafts, CSV export.

import type { ImportedProduct, ShopSettings } from "@prisma/client";
import db from "../db.server";
import { fetchFromUrl, saveToImportList } from "./importer.server";
import { compareAtPrice, priceVariants } from "./pricing";
import { rulesFrom } from "./settings.server";
import { detectSource, SOURCE_LABEL } from "./sources/detect";
import { toCsv, type CsvCell } from "./csv";
import {
  BULK_CHUNK_SIZE,
  validateBulkItem,
  type BulkImportItem,
  type BulkItemResult,
} from "./bulk";
import type { ImportVariant, SourceName } from "./types";

/** Stop starting new rows after this long; the client re-queues the rest. */
const CHUNK_BUDGET_MS = 45_000;

function safeVariants(json: string): ImportVariant[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as ImportVariant[]) : [];
  } catch {
    return [];
  }
}

function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return "The supplier page couldn't be read. Check the link, or try again later.";
}

async function findExisting(shop: string, source: SourceName, sourceId: string) {
  return db.importedProduct.findUnique({
    where: { shop_source_sourceId: { shop, source, sourceId } },
    select: { id: true, status: true, title: true },
  });
}

async function importOne(
  shop: string,
  item: BulkImportItem,
  settings: ShopSettings,
): Promise<BulkItemResult> {
  const base = { key: item.key, importId: null, title: null };
  let detected;
  try {
    detected = detectSource(item.url);
  } catch (e) {
    return { ...base, status: "failed", message: errorMessage(e) };
  }

  const pushedResult = (p: { id: string; title: string }): BulkItemResult => ({
    key: item.key,
    status: "skipped",
    message: "Already pushed to Shopify, so it was left unchanged. Use Sync on the Products page to refresh it.",
    importId: p.id,
    title: p.title,
  });

  // Cheap check before hitting the supplier when the id is in the link.
  if (detected.productId) {
    const existing = await findExisting(shop, detected.source, detected.productId);
    if (existing?.status === "pushed") return pushedResult(existing);
  }

  try {
    const product = await fetchFromUrl(detected.url, settings);
    const existing = await findExisting(shop, product.source, product.sourceId);
    if (existing?.status === "pushed") return pushedResult(existing);

    if (item.title) product.title = item.title;
    let saved: ImportedProduct = await saveToImportList(shop, product, settings);

    if (item.price !== null) {
      const rules = rulesFrom(settings);
      const variants = safeVariants(saved.variantsJson).map((v) => ({
        ...v,
        price: item.price as number,
        compareAtPrice: compareAtPrice(item.price as number, rules),
      }));
      saved = await db.importedProduct.update({
        where: { id: saved.id },
        data: { variantsJson: JSON.stringify(variants) },
      });
      const belowCost = variants.some((v) => v.enabled && v.cost > (item.price as number));
      if (belowCost) {
        return {
          key: item.key,
          status: "done",
          message: "Imported, but the price override is below the supplier cost for some variants.",
          importId: saved.id,
          title: saved.title,
        };
      }
    }
    return {
      key: item.key,
      status: "done",
      message: existing ? "Refreshed the existing draft." : null,
      importId: saved.id,
      title: saved.title,
    };
  } catch (e) {
    console.error("Bulk import row failed", item.url, e);
    return { ...base, status: "failed", message: errorMessage(e) };
  }
}

export interface BulkChunkResponse {
  intent: "import-chunk";
  chunkId: string;
  results: BulkItemResult[];
  /** Keys not attempted because the time budget ran out; send them again. */
  deferred: string[];
  error: string | null;
  /** The plan's monthly import allowance is used up; rows not reported stay queued. */
  limitReached?: boolean;
}

/** Import up to BULK_CHUNK_SIZE rows one after another. */
export async function importChunk(
  shop: string,
  settings: ShopSettings,
  chunkId: string,
  rawItems: unknown,
): Promise<BulkChunkResponse> {
  const empty = { intent: "import-chunk" as const, chunkId, results: [], deferred: [] };
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ...empty, error: "No rows were sent." };
  }
  if (rawItems.length > BULK_CHUNK_SIZE) {
    return { ...empty, error: `Send at most ${BULK_CHUNK_SIZE} rows per request.` };
  }

  const started = Date.now();
  const results: BulkItemResult[] = [];
  const deferred: string[] = [];
  for (const raw of rawItems) {
    const item = validateBulkItem(raw);
    if (typeof item === "string") {
      const key = raw && typeof raw === "object" && typeof (raw as { key?: unknown }).key === "string"
        ? String((raw as { key: string }).key)
        : "";
      if (key) results.push({ key, status: "failed", message: item, importId: null, title: null });
      continue;
    }
    if (Date.now() - started > CHUNK_BUDGET_MS) {
      deferred.push(item.key);
      continue;
    }
    results.push(await importOne(shop, item, settings));
  }
  return { intent: "import-chunk", chunkId, results, deferred, error: null };
}

// ---------------------------------------------------------------------------
// Reprice
// ---------------------------------------------------------------------------

export interface RepriceResponse {
  intent: "reprice";
  ok: boolean;
  /** Draft products looked at. */
  drafts: number;
  /** Products whose prices changed. */
  updated: number;
  /** Variants whose price or compare-at price changed. */
  variants: number;
  /** Variants left alone because their supplier cost is unknown. */
  skippedNoCost: number;
  error: string | null;
}

/**
 * Re-apply the shop's current pricing rules to every draft in the import
 * list. Variants without a known cost keep their price (rules would make it 0).
 */
export async function repriceDrafts(shop: string, settings: ShopSettings): Promise<RepriceResponse> {
  const rules = rulesFrom(settings);
  const drafts = await db.importedProduct.findMany({
    where: { shop, status: "draft" },
    select: { id: true, variantsJson: true },
  });

  let variantsChanged = 0;
  let skippedNoCost = 0;
  const updates: { id: string; variantsJson: string }[] = [];
  for (const d of drafts) {
    const current = safeVariants(d.variantsJson);
    if (current.length === 0) continue;
    const priced = priceVariants(current, rules);
    let changed = 0;
    const next = current.map((v, i) => {
      if (!(Number.isFinite(v.cost) && v.cost > 0)) {
        skippedNoCost++;
        return v;
      }
      const p = priced[i];
      if (p.price !== v.price || (p.compareAtPrice ?? null) !== (v.compareAtPrice ?? null)) changed++;
      return p;
    });
    if (changed > 0) {
      variantsChanged += changed;
      updates.push({ id: d.id, variantsJson: JSON.stringify(next) });
    }
  }

  // Batched transactions keep SQLite write locks short.
  for (let i = 0; i < updates.length; i += 50) {
    const batch = updates.slice(i, i + 50);
    await db.$transaction(
      batch.map((u) =>
        db.importedProduct.updateMany({
          // shop + status in the filter: never touch another shop's rows, nor
          // a product pushed while this ran.
          where: { id: u.id, shop, status: "draft" },
          data: { variantsJson: u.variantsJson },
        }),
      ),
    );
  }

  return {
    intent: "reprice",
    ok: true,
    drafts: drafts.length,
    updated: updates.length,
    variants: variantsChanged,
    skippedNoCost,
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export const EXPORT_HEADER = [
  "Title",
  "Source",
  "Source URL",
  "Status",
  "Variant count",
  "Min cost",
  "Min price",
  "Currency",
  "Shopify product ID",
  "Imported at",
] as const;

function minOf(values: number[]): number | null {
  const finite = values.filter((n) => Number.isFinite(n) && n > 0);
  return finite.length ? Math.min(...finite) : null;
}

/** CSV of every product the shop has imported (drafts and pushed). */
export async function exportImportedCsv(shop: string): Promise<{ csv: string; count: number }> {
  const products = await db.importedProduct.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
    select: {
      title: true,
      source: true,
      sourceUrl: true,
      status: true,
      variantsJson: true,
      currency: true,
      shopifyProductId: true,
      createdAt: true,
    },
  });

  const rows: CsvCell[][] = [Array.from(EXPORT_HEADER)];
  for (const p of products) {
    const all = safeVariants(p.variantsJson);
    const enabled = all.filter((v) => v.enabled !== false);
    const sell = enabled.length ? enabled : all;
    const minCost = minOf(sell.map((v) => Number(v.cost)));
    const minPrice = minOf(sell.map((v) => Number(v.price)));
    rows.push([
      p.title,
      SOURCE_LABEL[p.source as SourceName] ?? p.source,
      p.sourceUrl,
      p.status === "pushed" ? "Pushed" : "Draft",
      enabled.length,
      minCost === null ? null : minCost.toFixed(2),
      minPrice === null ? null : minPrice.toFixed(2),
      p.currency,
      p.shopifyProductId ?? "",
      p.createdAt.toISOString(),
    ]);
  }
  return { csv: toCsv(rows, { bom: true }), count: products.length };
}
