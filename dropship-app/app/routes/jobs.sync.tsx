// POST /jobs/sync: background supplier sync for every installed shop.
//
// Guarded by a shared secret. When CRON_SECRET is not set the endpoint does
// not exist (404), so a forgotten env var never exposes it.
//
//   curl -fsS -X POST "$SHOPIFY_APP_URL/jobs/sync" \
//     -H "Authorization: Bearer $CRON_SECRET"
//
// Optional query params: ?shop=<shop>.myshopify.com (sync one shop only),
// ?budget=<seconds> (total time budget, 5-280, default 50).
//
// Calling it on a schedule (every 15-60 minutes is plenty; each call works
// through the least recently synced products first, so repeated calls cover
// large catalogues over time):
//
// GitHub Actions (.github/workflows/dropflow-sync.yml):
//   on:
//     schedule: [{ cron: "*/30 * * * *" }]
//     workflow_dispatch: {}
//   jobs:
//     sync:
//       runs-on: ubuntu-latest
//       steps:
//         - run: |
//             curl -fsS --max-time 120 -X POST "${{ secrets.APP_URL }}/jobs/sync" \
//               -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}"
//
// Render: render.yaml defines the "dropflow-sync" cron job (hourly). It runs
//   curl -fsS --max-time 120 -X POST "$SHOPIFY_APP_URL/jobs/sync" -H "Authorization: Bearer $CRON_SECRET"
// with both values copied from the web service (fromService).
//
// Fly.io: run a scheduled Machine with a tiny curl image, e.g.
//   fly machine run curlimages/curl --schedule hourly -- \
//     -fsS --max-time 120 -X POST https://<app>.fly.dev/jobs/sync \
//     -H "Authorization: Bearer <CRON_SECRET>"
// (or use supercronic inside the app image with the same curl line).
//
// Only shops whose plan includes automatic sync (Scale) are synced; the rest
// are counted in totals.shopsNotOnPlan.
//
// Response: JSON { ok, startedAt, durationMs, shops: [...per-shop summary], totals }.
// The HTTP status is 200 even when individual products fail; inspect
// totals.failed / shops[].errors. 409 means a run is already in progress on
// this instance.

import crypto from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { syncShop, type SyncShopResult } from "../lib/sync.server";
import { getPlanForShop } from "../lib/plan.server";

const DEFAULT_BUDGET_S = 50;
const MIN_SHOP_BUDGET_MS = 10_000;

// One run per process at a time; overlapping cron calls would double-fetch.
let running = false;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

function notFound() {
  return new Response("Not Found", { status: 404 });
}

/** Constant-time comparison of the bearer token against CRON_SECRET. */
function authorized(request: Request, secret: string): boolean {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  // Hash both sides so lengths match and timingSafeEqual never throws.
  const a = crypto.createHash("sha256").update(match[1]).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

function cronSecret(): string | null {
  const s = process.env.CRON_SECRET?.trim();
  return s ? s : null;
}

export const loader = async (_args: LoaderFunctionArgs) => {
  if (!cronSecret()) return notFound();
  return json({ ok: false, error: "Use POST." }, 405, { Allow: "POST" });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const secret = cronSecret();
  if (!secret) return notFound();
  if (request.method !== "POST") {
    return json({ ok: false, error: "Use POST." }, 405, { Allow: "POST" });
  }
  if (!authorized(request, secret)) {
    return json({ ok: false, error: "Unauthorized." }, 401, { "WWW-Authenticate": "Bearer" });
  }
  if (running) {
    return json({ ok: false, error: "A sync run is already in progress." }, 409);
  }

  const url = new URL(request.url);
  const onlyShop = url.searchParams.get("shop")?.trim().toLowerCase() || null;
  if (onlyShop && !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(onlyShop)) {
    return json({ ok: false, error: "shop must be a *.myshopify.com domain." }, 400);
  }
  const budgetParam = Number(url.searchParams.get("budget") ?? DEFAULT_BUDGET_S);
  const budgetS = Number.isFinite(budgetParam) ? Math.min(280, Math.max(5, budgetParam)) : DEFAULT_BUDGET_S;

  running = true;
  const startedAt = new Date();
  const deadline = startedAt.getTime() + budgetS * 1000;
  try {
    // Shops with an offline session are the ones we can act for.
    const sessions = await db.session.findMany({
      where: { isOnline: false, ...(onlyShop ? { shop: onlyShop } : {}) },
      select: { shop: true },
      distinct: ["shop"],
    });
    const allShops = sessions.map((s) => s.shop);

    // Shops with pushed products only, stalest first so no shop starves.
    const stalest = await db.importedProduct.groupBy({
      by: ["shop"],
      where: { shop: { in: allShops }, status: "pushed", shopifyProductId: { not: null } },
      _min: { lastSyncedAt: true },
    });
    const candidates = stalest
      .sort((a, b) => {
        const ta = a._min.lastSyncedAt?.getTime() ?? 0;
        const tb = b._min.lastSyncedAt?.getTime() ?? 0;
        return ta - tb;
      })
      .map((g) => g.shop);

    // Automatic sync is a plan feature (Scale). Shops without it are skipped;
    // they can still sync products by hand in the app.
    const shops: string[] = [];
    let notOnPlan = 0;
    let notChecked = 0;
    for (let i = 0; i < candidates.length; i++) {
      if (Date.now() > deadline - MIN_SHOP_BUDGET_MS) {
        notChecked = candidates.length - i;
        break;
      }
      const plan = await getPlanForShop(candidates[i]);
      if (plan.features.autoSync) shops.push(candidates[i]);
      else notOnPlan += 1;
    }

    const results: (SyncShopResult | { shop: string; error: string })[] = [];
    let skipped = notChecked;
    for (let i = 0; i < shops.length; i++) {
      const left = deadline - Date.now();
      if (left < MIN_SHOP_BUDGET_MS) {
        skipped += shops.length - i;
        break;
      }
      // Share what is left fairly between the remaining shops, but give each
      // at least the minimum so a shop can make progress.
      const share = Math.max(MIN_SHOP_BUDGET_MS, Math.floor(left / (shops.length - i)));
      try {
        results.push(await syncShop(shops[i], { budgetMs: Math.min(share, left) }));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`[sync] shop ${shops[i]} failed: ${message}`);
        results.push({ shop: shops[i], error: message });
      }
    }

    const ok = results.filter((r): r is SyncShopResult => !("error" in r));
    const totals = {
      shops: shops.length,
      shopsSkipped: skipped,
      shopsNotOnPlan: notOnPlan,
      shopsFailed: results.length - ok.length,
      synced: ok.reduce((n, r) => n + r.synced, 0),
      failed: ok.reduce((n, r) => n + r.failed, 0),
      remaining: ok.reduce((n, r) => n + r.remaining, 0),
      priceUpdates: ok.reduce((n, r) => n + r.priceUpdates, 0),
      costChanges: ok.reduce((n, r) => n + r.costChanges.length, 0),
      outOfStock: ok.reduce((n, r) => n + r.outOfStock.length, 0),
    };

    return json({
      ok: true,
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      totals,
      shops: results,
    });
  } catch (e) {
    console.error("[sync] run failed", e);
    return json({ ok: false, error: e instanceof Error ? e.message : "Sync run failed." }, 500);
  } finally {
    running = false;
  }
};
