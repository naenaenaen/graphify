import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { exportImportedCsv } from "../lib/bulk.server";

/**
 * Resource route: CSV of every imported product for the current shop.
 * Fetched by the Bulk page with App Bridge's authenticated fetch, then saved
 * as a file; also works as a direct download inside an authenticated session.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const { csv, count } = await exportImportedCsv(session.shop);

  const shopSlug = session.shop.replace(/\.myshopify\.com$/i, "").replace(/[^a-z0-9-]/gi, "-");
  const date = new Date().toISOString().slice(0, 10);
  const filename = `dropflow-products-${shopSlug}-${date}.csv`;

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Row-Count": String(count),
    },
  });
};
