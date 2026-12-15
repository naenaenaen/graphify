import type { ParsedImported } from "../../app/lib/importer.server";
import type { ImportVariant, ProductOption } from "../../app/lib/types";

/** Build an ImportedProduct row (as Prisma returns it) plus its parsed JSON. */
export function importedRow(
  over: {
    id?: string;
    shop?: string;
    source?: string;
    sourceId?: string;
    sourceUrl?: string;
    title?: string;
    images?: string[];
    options?: ProductOption[];
    variants?: ImportVariant[];
    shopifyProductId?: string | null;
    tags?: string;
    vendor?: string;
    productType?: string;
  } = {},
) {
  const images = over.images ?? [
    "https://ae01.alicdn.com/kf/S1a2b3c4d5e6f.jpg",
    "https://ae01.alicdn.com/kf/S7a8b9c0d1e2f.jpg",
  ];
  const options = over.options ?? [];
  const variants = over.variants ?? [];
  const now = new Date("2026-12-01T10:00:00Z");
  return {
    id: over.id ?? "clx0imp0001",
    shop: over.shop ?? "northpeak-outdoor.myshopify.com",
    source: over.source ?? "aliexpress",
    sourceId: over.sourceId ?? "1005006123456789",
    sourceUrl: over.sourceUrl ?? "https://www.aliexpress.com/item/1005006123456789.html",
    title: over.title ?? "Men's Lightweight Windbreaker Jacket",
    descriptionHtml: "<p>Breathable shell with a packable hood.</p>",
    vendor: over.vendor ?? "Northpeak",
    productType: over.productType ?? "Jackets",
    tags: over.tags ?? "outerwear, rain ,  , new-in",
    currency: "USD",
    imagesJson: JSON.stringify(images),
    optionsJson: JSON.stringify(options),
    variantsJson: JSON.stringify(variants),
    status: "pushed",
    shopifyProductId: over.shopifyProductId ?? null,
    lastSyncedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function parsed(over: Parameters<typeof importedRow>[0] = {}): ParsedImported {
  const row = importedRow(over);
  return {
    ...row,
    images: JSON.parse(row.imagesJson),
    options: JSON.parse(row.optionsJson),
    variants: JSON.parse(row.variantsJson),
  };
}

export const v = (
  sourceSkuId: string,
  optionValues: string[],
  over: Partial<ImportVariant> = {},
): ImportVariant => ({
  sourceSkuId,
  optionValues,
  cost: 12.4,
  price: 24.99,
  compareAtPrice: null,
  enabled: true,
  ...over,
});
