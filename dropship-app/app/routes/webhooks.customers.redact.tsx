import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// customers/redact (GDPR compliance topic): erase the customer's personal
// data. DropFlow keeps a customer's name and shipping address only on
// SupplierOrder rows, so those rows are deleted for the listed orders.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  const ids: unknown = payload?.orders_to_redact;
  const orderIds = Array.isArray(ids)
    ? ids
        .map((id) => String(id ?? "").trim())
        .filter((id) => /^\d+$/.test(id))
        .map((id) => `gid://shopify/Order/${id}`)
    : [];

  let deleted = 0;
  if (orderIds.length) {
    const result = await db.supplierOrder.deleteMany({
      where: { shop, shopifyOrderId: { in: orderIds } },
    });
    deleted = result.count;
  }

  console.log(
    `Received ${topic} webhook for ${shop}: redacted ${deleted} supplier order(s) ` +
      `of ${orderIds.length} requested`,
  );
  return new Response();
};
