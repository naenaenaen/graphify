import db from "../db.server";
import type { ImportedProduct, ShopSettings } from "@prisma/client";
import { detectSource } from "./sources/detect";
import {
  aliexpressConfigured,
  fetchAliexpressProduct,
} from "./sources/aliexpress.server";
import { fetchProductPage, sanitizeHtml } from "./sources/page.server";
import { aliexpressToken, rulesFrom } from "./settings.server";
import { priceVariants } from "./pricing";
import type { ImportVariant, NormalizedProduct, ProductOption } from "./types";

/** Fetch a product from a supplier URL, using the best source available. */
export async function fetchFromUrl(
  url: string,
  settings: ShopSettings,
): Promise<NormalizedProduct> {
  const detected = detectSource(url);

  if (detected.source === "aliexpress") {
    if (!detected.productId) {
      throw new Error("Couldn't find the AliExpress product id in that link.");
    }
    const token = await aliexpressToken(settings);
    if (aliexpressConfigured() && token) {
      return fetchAliexpressProduct({
        productId: detected.productId,
        url: detected.url,
        accessToken: token,
        shipToCountry: settings.shipToCountry,
        currency: settings.targetCurrency,
      });
    }
    // Not connected yet: try the public page, and say how to get full data.
    try {
      return await fetchProductPage(detected.url, "aliexpress", detected.productId);
    } catch {
      throw new Error(
        "Connect your AliExpress account in Settings to import AliExpress products with all variants, or use the browser extension.",
      );
    }
  }

  return fetchProductPage(detected.url, detected.source, detected.productId);
}

/** Save (or refresh) a product in the import list, applying pricing rules. */
export async function saveToImportList(
  shop: string,
  product: NormalizedProduct,
  settings: ShopSettings,
): Promise<ImportedProduct> {
  const variants = priceVariants(product.variants, rulesFrom(settings));
  const data = {
    sourceUrl: product.sourceUrl,
    title: product.title,
    descriptionHtml: sanitizeHtml(product.descriptionHtml),
    vendor: settings.defaultVendor || product.vendor || "",
    currency: product.currency,
    imagesJson: JSON.stringify(product.images),
    optionsJson: JSON.stringify(product.options),
    variantsJson: JSON.stringify(variants),
  };
  const key = {
    shop_source_sourceId: {
      shop,
      source: product.source,
      sourceId: product.sourceId,
    },
  };
  // Re-importing something still in the import list refreshes it; pushed
  // products keep the merchant's edits (use "Sync" on the Products page).
  const existing = await db.importedProduct.findUnique({ where: key });
  if (existing && existing.status !== "draft") return existing;

  return db.importedProduct.upsert({
    where: key,
    update: data,
    create: {
      shop,
      source: product.source,
      sourceId: product.sourceId,
      ...data,
    },
  });
}

export function parseImported(p: ImportedProduct) {
  return {
    ...p,
    images: JSON.parse(p.imagesJson) as string[],
    options: JSON.parse(p.optionsJson) as ProductOption[],
    variants: JSON.parse(p.variantsJson) as ImportVariant[],
  };
}
export type ParsedImported = ReturnType<typeof parseImported>;
