import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

// shop/redact (GDPR compliance topic): sent 48 hours after a shop uninstalls
// DropFlow. Erase everything we hold for that shop.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  const [orders, products, settings, sessions] = await db.$transaction([
    db.supplierOrder.deleteMany({ where: { shop } }),
    db.importedProduct.deleteMany({ where: { shop } }),
    db.shopSettings.deleteMany({ where: { shop } }),
    db.session.deleteMany({ where: { shop } }),
    db.aiUsage.deleteMany({ where: { shop } }),
  ]);

  console.log(
    `Received ${topic} webhook for ${shop}: deleted ${orders.count} order(s), ` +
      `${products.count} product(s), ${settings.count} settings row(s), ${sessions.count} session(s)`,
  );
  return new Response();
};
