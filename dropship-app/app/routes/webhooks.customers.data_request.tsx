import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// customers/data_request (GDPR compliance topic).
//
// The only customer data DropFlow stores is the name and shipping address on
// SupplierOrder rows, copied from the Shopify order so the supplier can ship
// it. Shopify already holds that data and gives it to the merchant, so we
// acknowledge the request and log which of our records it covers, for audit.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  const orderIds = orderGids(payload?.orders_requested);
  const held = orderIds.length
    ? await db.supplierOrder.count({ where: { shop, shopifyOrderId: { in: orderIds } } })
    : 0;

  const requestId = payload?.data_request?.id ?? "unknown";
  const customerId = payload?.customer?.id ?? "unknown";
  console.log(
    `Received ${topic} webhook for ${shop}: data request ${requestId}, customer ${customerId}, ` +
      `${orderIds.length} order(s) requested, ${held} supplier order record(s) held by DropFlow`,
  );

  return new Response();
};

function orderGids(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return ids
    .map((id) => String(id ?? "").trim())
    .filter((id) => /^\d+$/.test(id))
    .map((id) => `gid://shopify/Order/${id}`);
}
