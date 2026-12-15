// Push an import-list product to Shopify with productSet (creates or updates
// in one call, including options, variants, images and cost per item).

import type { ParsedImported } from "./importer.server";
import { roundMoney } from "./pricing";
import db from "../db.server";

type AdminGraphql = (
  query: string,
  options?: { variables?: Record<string, unknown> },
) => Promise<Response>;

const PRODUCT_SET = `#graphql
  mutation dropflowProductSet($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
    productSet(input: $input, identifier: $identifier, synchronous: true) {
      product { id handle status }
      userErrors { field message code }
    }
  }`;

export const METAFIELD_NAMESPACE = "dropflow";

export function buildProductSetInput(p: ParsedImported, status: "DRAFT" | "ACTIVE") {
  const enabled = p.variants.filter((v) => v.enabled);
  if (!enabled.length) throw new Error("Select at least one variant to push.");
  if (enabled.length > 2048) throw new Error("Shopify allows at most 2048 variants per product.");

  const hasOptions = p.options.length > 0;
  if (hasOptions) validateOptions(p, enabled);
  const options = hasOptions
    ? p.options.map((o, i) => ({
        name: o.name,
        position: i + 1,
        // Only values used by enabled variants, in their original order.
        values: o.values
          .filter((val) => enabled.some((v) => v.optionValues[i] === val))
          .map((name) => ({ name })),
      }))
    : [{ name: "Title", position: 1, values: [{ name: "Default Title" }] }];

  // Images: product gallery plus each distinct variant image.
  const gallery = [...new Set([...p.images, ...enabled.map((v) => v.image).filter(Boolean)])] as string[];
  const files = gallery.slice(0, 250).map((src) => ({
    originalSource: src,
    contentType: "IMAGE" as const,
    alt: p.title.slice(0, 255),
  }));

  const variants = enabled.map((v, idx) => ({
    optionValues: hasOptions
      ? p.options.map((o, i) => ({ optionName: o.name, name: v.optionValues[i] }))
      : [{ optionName: "Title", name: "Default Title" }],
    price: money(v.price, "price"),
    // null clears a compare-at price left over from an earlier push. Shopify
    // only shows a sale when compare-at is above the price, so anything else
    // is dropped rather than sent.
    compareAtPrice:
      v.compareAtPrice && Number.isFinite(v.compareAtPrice) && roundMoney(v.compareAtPrice) > roundMoney(v.price)
        ? money(v.compareAtPrice, "compare-at price")
        : null,
    sku: v.sku || undefined,
    inventoryPolicy: "DENY" as const,
    position: idx + 1,
    inventoryItem: { cost: money(v.cost, "cost"), tracked: false },
    ...(v.image ? { file: { originalSource: v.image, contentType: "IMAGE" as const } } : {}),
    metafields: [
      {
        namespace: METAFIELD_NAMESPACE,
        key: "source_sku",
        type: "single_line_text_field",
        value: v.sourceSkuId || "-",
      },
    ],
  }));

  return {
    title: p.title,
    descriptionHtml: p.descriptionHtml,
    vendor: p.vendor || undefined,
    productType: p.productType || undefined,
    tags: p.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    status,
    productOptions: options,
    files,
    variants,
    metafields: [
      { namespace: METAFIELD_NAMESPACE, key: "source", type: "single_line_text_field", value: p.source },
      { namespace: METAFIELD_NAMESPACE, key: "source_id", type: "single_line_text_field", value: p.sourceId },
      { namespace: METAFIELD_NAMESPACE, key: "source_url", type: "url", value: p.sourceUrl },
    ],
  };
}

/** Decimal string Shopify's Money scalar accepts; rejects NaN/negative. */
function money(n: number, label: string): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) {
    throw new Error(`A variant has an invalid ${label}. Fix it in the editor before pushing.`);
  }
  return roundMoney(n).toFixed(2);
}

/**
 * productSet rejects the whole call when a variant's optionValues don't match
 * productOptions, when two variants share the same combination, or when an
 * option name repeats. Check up front so the merchant gets a clear message.
 */
function validateOptions(p: ParsedImported, enabled: ParsedImported["variants"]) {
  const names = p.options.map((o) => o.name.trim().toLowerCase());
  if (names.some((n) => !n) || new Set(names).size !== names.length) {
    throw new Error("Each option needs a unique, non-empty name.");
  }
  if (p.options.length > 3) throw new Error("Shopify allows at most 3 options per product.");
  const seen = new Set<string>();
  for (const v of enabled) {
    if (v.optionValues.length !== p.options.length) {
      throw new Error("A variant is missing a value for one of the options.");
    }
    v.optionValues.forEach((val, i) => {
      if (!val || !val.trim()) throw new Error(`A variant has an empty "${p.options[i].name}" value.`);
      if (!p.options[i].values.includes(val)) {
        throw new Error(`"${val}" is not one of the "${p.options[i].name}" values.`);
      }
    });
    const key = JSON.stringify(v.optionValues);
    if (seen.has(key)) {
      throw new Error(`Two variants are both "${v.optionValues.join(" / ")}". Disable one before pushing.`);
    }
    seen.add(key);
  }
}

/**
 * Pushes in flight in this process, keyed by shop + import id. A double click,
 * a second tab or a bulk push overlapping an editor push would otherwise both
 * call productSet without an id and create two Shopify products. (The app
 * runs on one SQLite file, so one process is the unit that matters.)
 */
const inFlight = new Set<string>();

export async function pushToShopify(
  graphql: AdminGraphql,
  p: ParsedImported,
  status: "DRAFT" | "ACTIVE",
): Promise<{ id: string; handle: string }> {
  const input = buildProductSetInput(p, status);
  const key = `${p.shop}:${p.id}`;
  if (inFlight.has(key)) {
    throw new Error("This product is already being pushed to Shopify. Wait a moment and refresh.");
  }
  inFlight.add(key);
  try {
    // Re-read the link to Shopify: an earlier push may have finished after
    // the caller loaded this row, and must be updated rather than duplicated.
    const current = await db.importedProduct.findFirst({
      where: { id: p.id, shop: p.shop },
      select: { shopifyProductId: true },
    });
    if (!current) throw new Error("This product is no longer in DropFlow.");
    const existingId = current.shopifyProductId ?? p.shopifyProductId ?? null;

    const res = await graphql(PRODUCT_SET, {
      variables: {
        input,
        identifier: existingId ? { id: existingId } : undefined,
      },
    });
    const json: any = await res.json();
    if (json.errors?.length) throw new Error(json.errors.map((e: any) => e.message).join("; "));
    const payload = json.data?.productSet;
    if (payload?.userErrors?.length) {
      throw new Error(payload.userErrors.map((e: any) => e.message).join("; "));
    }
    if (!payload?.product) throw new Error("Shopify did not return the product.");

    // Record the link before releasing the lock so the next push updates it.
    if (payload.product.id !== existingId) {
      await db.importedProduct.updateMany({
        where: { id: p.id, shop: p.shop },
        data: { shopifyProductId: payload.product.id },
      });
    }
    return { id: payload.product.id, handle: payload.product.handle };
  } finally {
    inFlight.delete(key);
  }
}
