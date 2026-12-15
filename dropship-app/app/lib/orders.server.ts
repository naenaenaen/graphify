// Turn Shopify orders into supplier orders, place them with AliExpress, and
// push tracking back to Shopify as a fulfillment.

import db from "../db.server";
import type { ImportVariant, ShippingAddress, SupplierOrderLine } from "./types";

type AdminGraphql = (
  query: string,
  options?: { variables?: Record<string, unknown> },
) => Promise<Response>;

/** Shape of the orders/create webhook payload we read. */
export interface OrderWebhookPayload {
  id: number | string;
  admin_graphql_api_id?: string;
  name: string;
  customer?: { first_name?: string; last_name?: string } | null;
  shipping_address?: {
    name?: string;
    first_name?: string;
    last_name?: string;
    address1?: string;
    address2?: string;
    city?: string;
    province?: string;
    province_code?: string;
    zip?: string;
    country?: string;
    country_code?: string;
    phone?: string;
  } | null;
  line_items: Array<{
    id: number | string;
    product_id: number | string | null;
    variant_id: number | string | null;
    title: string;
    variant_title?: string | null;
    quantity: number;
  }>;
}

export function addressFromPayload(p: OrderWebhookPayload): ShippingAddress | null {
  const a = p.shipping_address;
  if (!a?.address1) return null;
  return {
    name: a.name || [a.first_name, a.last_name].filter(Boolean).join(" "),
    address1: a.address1,
    address2: a.address2 || undefined,
    city: a.city || "",
    province: a.province || undefined,
    provinceCode: a.province_code || undefined,
    zip: a.zip || "",
    country: a.country || "",
    countryCode: a.country_code || "",
    phone: a.phone || undefined,
  };
}

/**
 * Match order line items to imported products by Shopify product id, then
 * to the supplier SKU by variant option values / position.
 */
export async function matchLines(
  shop: string,
  graphql: AdminGraphql | null,
  payload: OrderWebhookPayload,
): Promise<SupplierOrderLine[]> {
  const productGids = [
    ...new Set(
      payload.line_items
        .filter((l) => l.product_id)
        .map((l) => `gid://shopify/Product/${l.product_id}`),
    ),
  ];
  if (!productGids.length) return [];

  const imported = await db.importedProduct.findMany({
    where: { shop, shopifyProductId: { in: productGids } },
  });
  if (!imported.length) return [];

  // Read each order variant's source SKU metafield (set at push time).
  const skuByVariant = new Map<string, string>();
  if (graphql) {
    const ids = payload.line_items
      .filter((l) => l.variant_id)
      .map((l) => `gid://shopify/ProductVariant/${l.variant_id}`);
    if (ids.length) {
      const res = await graphql(
        `#graphql
        query dropflowVariantSkus($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on ProductVariant { id metafield(namespace: "dropflow", key: "source_sku") { value } }
          }
        }`,
        { variables: { ids } },
      );
      const json: any = await res.json();
      for (const n of json.data?.nodes ?? []) {
        if (n?.id && n.metafield?.value) skuByVariant.set(n.id, n.metafield.value);
      }
    }
  }

  const lines: SupplierOrderLine[] = [];
  for (const li of payload.line_items) {
    const product = imported.find(
      (p) => p.shopifyProductId === `gid://shopify/Product/${li.product_id}`,
    );
    if (!product) continue;
    const variants = JSON.parse(product.variantsJson) as ImportVariant[];
    const skuId = skuByVariant.get(`gid://shopify/ProductVariant/${li.variant_id}`);
    const title = (li.variant_title || "").split(" / ").map((s) => s.trim());
    const enabled = variants.filter((v) => v.enabled);
    // Only fall back to "the" enabled variant when there is exactly one;
    // guessing among several would send the wrong SKU to the supplier.
    const variant =
      variants.find((v) => skuId && v.sourceSkuId === skuId) ??
      enabled.find(
        (v) => v.optionValues.length && v.optionValues.join("|") === title.join("|"),
      ) ??
      (enabled.length === 1 ? enabled[0] : undefined);
    if (!variant) continue;
    lines.push({
      shopifyLineItemId: String(li.id),
      title: li.title,
      variantTitle: li.variant_title || "",
      quantity: li.quantity,
      source: product.source as SupplierOrderLine["source"],
      sourceUrl: product.sourceUrl,
      sourceId: product.sourceId,
      sourceSkuId: variant.sourceSkuId,
      sourceSkuAttr: variant.sourceSkuAttr,
      cost: variant.cost,
    });
  }
  return lines;
}

export async function recordOrder(
  shop: string,
  graphql: AdminGraphql | null,
  payload: OrderWebhookPayload,
) {
  const lines = await matchLines(shop, graphql, payload);
  if (!lines.length) return null;
  const shopifyOrderId =
    payload.admin_graphql_api_id || `gid://shopify/Order/${payload.id}`;
  const address = addressFromPayload(payload);
  const customerName =
    address?.name ||
    [payload.customer?.first_name, payload.customer?.last_name].filter(Boolean).join(" ");
  return db.supplierOrder.upsert({
    where: { shop_shopifyOrderId: { shop, shopifyOrderId } },
    // orders/create can be delivered more than once. A redelivery must not
    // rewrite an order the merchant may already have placed with a supplier.
    update: {},
    create: {
      shop,
      shopifyOrderId,
      orderName: payload.name,
      customerName,
      shippingJson: JSON.stringify(address ?? {}),
      linesJson: JSON.stringify(lines),
    },
  });
}

/** Create a Shopify fulfillment with tracking for every open fulfillment order. */
export async function fulfillWithTracking(
  graphql: AdminGraphql,
  orderId: string,
  tracking: { number: string; company?: string; url?: string },
  notifyCustomer = true,
) {
  const res = await graphql(
    `#graphql
    query dropflowFulfillmentOrders($id: ID!) {
      order(id: $id) {
        fulfillmentOrders(first: 20) {
          nodes { id status }
        }
      }
    }`,
    { variables: { id: orderId } },
  );
  const json: any = await res.json();
  const open = (json.data?.order?.fulfillmentOrders?.nodes ?? []).filter((fo: any) =>
    ["OPEN", "IN_PROGRESS", "SCHEDULED"].includes(fo.status),
  );
  if (!open.length) throw new Error("This order has nothing left to fulfill.");

  const out = await graphql(
    `#graphql
    mutation dropflowFulfill($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment { id status }
        userErrors { field message }
      }
    }`,
    {
      variables: {
        fulfillment: {
          notifyCustomer,
          trackingInfo: {
            number: tracking.number,
            company: tracking.company || undefined,
            url: tracking.url || undefined,
          },
          lineItemsByFulfillmentOrder: open.map((fo: any) => ({ fulfillmentOrderId: fo.id })),
        },
      },
    },
  );
  const outJson: any = await out.json();
  const errs = outJson.data?.fulfillmentCreate?.userErrors ?? outJson.errors ?? [];
  if (errs.length) throw new Error(errs.map((e: any) => e.message).join("; "));
}
