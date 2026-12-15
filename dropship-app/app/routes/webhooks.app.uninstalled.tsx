import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { newExtensionToken } from "../lib/settings.server";

// app/uninstalled: the shop removed DropFlow. Drop its Shopify sessions and
// revoke our copy of its AliExpress credentials and its extension token. Imported products, orders and
// pricing rules are kept until Shopify sends shop/redact (48 hours later), so
// a quick reinstall picks up where the merchant left off.
//
// Shopify may deliver this more than once, and after the sessions are gone,
// so every step is idempotent.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  await db.$transaction([
    db.session.deleteMany({ where: { shop } }),
    db.shopSettings.updateMany({
      where: { shop },
      data: {
        aliexpressAccessToken: null,
        aliexpressRefreshToken: null,
        aliexpressTokenExpiresAt: null,
        aliexpressAccount: null,
        // The old extension token must stop working once the app is gone;
        // a reinstall shows a fresh one on the Settings page.
        extensionToken: newExtensionToken(),
      },
    }),
  ]);

  return new Response();
};
