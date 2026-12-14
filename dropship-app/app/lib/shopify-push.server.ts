// Push an import-list product to Shopify with productSet (creates or updates
// in one call, including options, variants, images and cost per item).

import type { ParsedImported } from "./importer.server";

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
    price: v.price.toFixed(2),
    compareAtPrice: v.compareAtPrice ? v.compareAtPrice.toFixed(2) : null,
    sku: v.sku || undefined,
    inventoryPolicy: "DENY" as const,
    position: idx + 1,
    inventoryItem: { cost: v.cost.toFixed(2), tracked: false },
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

export async function pushToShopify(
  graphql: AdminGraphql,
  p: ParsedImported,
  status: "DRAFT" | "ACTIVE",
): Promise<{ id: string; handle: string }> {
  const input = buildProductSetInput(p, status);
  const res = await graphql(PRODUCT_SET, {
    variables: {
      input,
      identifier: p.shopifyProductId ? { id: p.shopifyProductId } : undefined,
    },
  });
  const json: any = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map((e: any) => e.message).join("; "));
  const payload = json.data?.productSet;
  if (payload?.userErrors?.length) {
    throw new Error(payload.userErrors.map((e: any) => e.message).join("; "));
  }
  if (!payload?.product) throw new Error("Shopify did not return the product.");
  return { id: payload.product.id, handle: payload.product.handle };
}
