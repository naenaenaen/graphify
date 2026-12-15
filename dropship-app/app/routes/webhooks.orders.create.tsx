// orders/create: turn a new Shopify order into a DropFlow supplier order when
// it contains products imported through DropFlow. Orders with no imported
// products are ignored. Shopify retries any non-2xx response, so this always
// answers 200 once the HMAC is verified, and logs anything it couldn't handle.

import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { recordOrder, type OrderWebhookPayload } from "../lib/orders.server";

type AdminGraphql = (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;

function isOrderPayload(p: unknown): p is OrderWebhookPayload {
  if (!p || typeof p !== "object") return false;
  const o = p as Record<string, unknown>;
  return (
    (typeof o.id === "number" || typeof o.id === "string") &&
    typeof o.name === "string" &&
    Array.isArray(o.line_items)
  );
}

export const action = async ({ request }: ActionFunctionArgs) => {
  // Throws a 401 Response for an invalid HMAC; let that propagate.
  const { shop, topic, admin, payload } = await authenticate.webhook(request);

  if (!isOrderPayload(payload)) {
    console.warn(`DropFlow ${topic} for ${shop}: payload is not an order, skipped.`);
    return new Response();
  }

  // Keep only well-formed line items so matching never trips on odd data.
  const order: OrderWebhookPayload = {
    ...payload,
    line_items: payload.line_items.filter(
      (li) =>
        li &&
        (typeof li.id === "number" || typeof li.id === "string") &&
        typeof li.quantity === "number" &&
        li.quantity > 0,
    ),
  };

  try {
    const graphql = (admin?.graphql as unknown as AdminGraphql | undefined) ?? null;
    let saved = null;
    try {
      saved = await recordOrder(shop, graphql, order);
    } catch (e) {
      // The SKU lookup through the Admin API can fail (throttling, revoked
      // session); fall back to matching by option values alone.
      if (!graphql) throw e;
      console.warn(`DropFlow ${topic} for ${shop}: SKU lookup failed, retrying without it.`, e);
      saved = await recordOrder(shop, null, order);
    }
    if (saved) {
      console.log(`DropFlow ${topic} for ${shop}: recorded ${order.name} as supplier order ${saved.id}.`);
    }
  } catch (e) {
    console.error(`DropFlow ${topic} for ${shop}: could not record order ${order.name}.`, e);
  }

  return new Response();
};
