import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData, useSubmit } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { ImportedProduct } from "@prisma/client";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { getSettings } from "../lib/settings.server";
import { parseImported } from "../lib/importer.server";
import { SyncSkipped, syncProduct, unpublishSoldOutFromEnv } from "../lib/sync.server";
import type { SourceName } from "../lib/types";
import {
  ProductsView,
  type ProductRow,
  type ProductSyncDiff,
  type ProductSyncOutcome,
  type ShopifyProductStatus,
} from "../components/views/ProductsView";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

const LIST_LIMIT = 250;
/** Shopify caps nodes(ids:) at 250 ids per query. */
const NODES_CHUNK = 250;
const SOURCES: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// ---------------------------------------------------------------------------
// Live Shopify data
// ---------------------------------------------------------------------------

const PRODUCTS_LIVE = `#graphql
  query dropflowProductsLive($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        title
        status
        onlineStoreUrl
        totalInventory
        featuredMedia {
          preview {
            image {
              url(transform: { maxWidth: 160, maxHeight: 160 })
            }
          }
        }
        variants(first: 1) {
          nodes {
            price
          }
        }
      }
    }
  }`;

interface LiveProduct {
  id: string;
  title: string;
  status: ShopifyProductStatus;
  onlineStoreUrl: string | null;
  totalInventory: number | null;
  image: string | null;
  firstPrice: number | null;
}

type AdminGraphql = (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;

const STATUSES: ShopifyProductStatus[] = ["ACTIVE", "DRAFT", "ARCHIVED", "UNLISTED"];

/**
 * Look up the pushed products in Shopify. Returns a map keyed by product GID:
 * a LiveProduct, or null when Shopify says the product no longer exists.
 */
async function fetchLive(graphql: AdminGraphql, ids: string[]): Promise<Map<string, LiveProduct | null>> {
  const out = new Map<string, LiveProduct | null>();
  for (let i = 0; i < ids.length; i += NODES_CHUNK) {
    const chunk = ids.slice(i, i + NODES_CHUNK);
    const res = await graphql(PRODUCTS_LIVE, { variables: { ids: chunk } });
    const json: any = await res.json();
    if (json.errors?.length) {
      const msg = Array.isArray(json.errors) ? json.errors.map((e: any) => e.message).join("; ") : String(json.errors);
      throw new Error(msg);
    }
    const nodes: any[] = json.data?.nodes ?? [];
    chunk.forEach((id, idx) => {
      const n = nodes[idx];
      if (!n || !n.id) {
        out.set(id, null);
        return;
      }
      const price = Number(n.variants?.nodes?.[0]?.price);
      out.set(id, {
        id: n.id,
        title: typeof n.title === "string" ? n.title : "",
        status: STATUSES.includes(n.status) ? n.status : "DRAFT",
        onlineStoreUrl: typeof n.onlineStoreUrl === "string" ? n.onlineStoreUrl : null,
        totalInventory: typeof n.totalInventory === "number" ? n.totalInventory : null,
        image: n.featuredMedia?.preview?.image?.url ?? null,
        firstPrice: Number.isFinite(price) ? price : null,
      });
    });
  }
  return out;
}

function numericId(gid: string): string {
  return /(\d+)\s*$/.exec(gid)?.[1] ?? "";
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function toRow(row: ImportedProduct, live: LiveProduct | null | undefined): ProductRow {
  const p = parseImported(row);
  const enabled = p.variants.filter((v) => v.enabled !== false);
  const priced = enabled.length ? enabled : p.variants;
  const costs = priced.map((v) => Number(v.cost) || 0).filter((n) => n > 0);
  const prices = priced.map((v) => Number(v.price) || 0).filter((n) => n > 0);

  const revenue = priced.reduce((s, v) => s + (Number(v.price) || 0), 0);
  const cost = priced.reduce((s, v) => s + (Number(v.cost) || 0), 0);
  const margin = revenue > 0 ? (revenue - cost) / revenue : null;

  const stocks = enabled.map((v) => v.stock).filter((s): s is number => typeof s === "number" && Number.isFinite(s));
  const outOfStockCount = enabled.filter((v) => typeof v.stock === "number" && v.stock <= 0).length;

  const source: SourceName = (SOURCES as string[]).includes(p.source) ? (p.source as SourceName) : "other";
  const gid = p.shopifyProductId ?? "";
  const removed = live === null;

  let priceMin = prices.length ? Math.min(...prices) : 0;
  let priceMax = prices.length ? Math.max(...prices) : 0;
  // A single-variant product shows the price Shopify actually charges, which
  // includes any edit the merchant made in the Shopify admin.
  if (live && live.firstPrice !== null && priced.length === 1) {
    priceMin = live.firstPrice;
    priceMax = live.firstPrice;
  }

  return {
    id: p.id,
    source,
    sourceUrl: p.sourceUrl,
    title: (live?.title || p.title).slice(0, 255),
    image: live?.image ?? p.images[0] ?? null,
    variantCount: enabled.length,
    currency: p.currency,
    costMin: costs.length ? round2(Math.min(...costs)) : 0,
    priceMin: round2(priceMin),
    priceMax: round2(priceMax),
    shopifyProductId: gid,
    shopifyAdminUrl: `shopify://admin/products/${numericId(gid)}`,
    shopifyStatus: live ? live.status : null,
    removedInShopify: removed,
    onlineStoreUrl: live?.onlineStoreUrl ?? null,
    totalStock: stocks.length ? stocks.reduce((a, b) => a + b, 0) : null,
    outOfStockCount,
    margin: margin === null ? null : Math.round(margin * 1000) / 1000,
    lastSyncedAt: p.lastSyncedAt ? p.lastSyncedAt.toISOString() : null,
    costChanged: false,
    updatedAt: p.updatedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const settings = await getSettings(shop);

  const rows = await db.importedProduct.findMany({
    where: { shop, status: "pushed", shopifyProductId: { not: null } },
    orderBy: { updatedAt: "desc" },
    take: LIST_LIMIT,
  });

  const ids = [...new Set(rows.map((r) => r.shopifyProductId).filter((id): id is string => Boolean(id)))];
  let live = new Map<string, LiveProduct | null>();
  let shopifyError: string | null = null;
  if (ids.length) {
    try {
      live = await fetchLive(admin.graphql, ids);
    } catch (e) {
      // Throttling or a transient outage: show stored data, never mark rows removed.
      console.error("Products: live Shopify lookup failed", e);
      shopifyError = "Refresh the page to try again.";
    }
  }

  const products: ProductRow[] = [];
  for (const row of rows) {
    try {
      const l = shopifyError ? undefined : live.get(row.shopifyProductId ?? "");
      products.push(toRow(row, l));
    } catch (e) {
      console.error(`Products: skipping unreadable product ${row.id}`, e);
    }
  }

  return {
    products,
    currency: settings.targetCurrency,
    shopifyError,
    now: new Date().toISOString(),
  };
};

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

export type ProductsActionData =
  | { intent: "sync"; id: string; ok: true; diff: ProductSyncDiff }
  | { intent: "sync"; id: string; ok: false; error: string; at: string }
  | { intent: "unlink"; id: string; ok: boolean; error?: string }
  | { intent: "unknown"; id: string; ok: false; error: string };

function friendly(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const clean = msg.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > 280 ? `${clean.slice(0, 277)}...` : clean;
}

export const action = async ({ request }: ActionFunctionArgs): Promise<ProductsActionData> => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const rawId = form.get("id");
  const id = typeof rawId === "string" && ID_RE.test(rawId.trim()) ? rawId.trim() : "";

  if (!id) {
    return { intent: "unknown", id: "", ok: false, error: "That product reference isn't valid." };
  }

  if (intent === "unlink") {
    // Local record only; the Shopify product is left untouched.
    const { count } = await db.importedProduct.deleteMany({ where: { id, shop } });
    return count
      ? { intent: "unlink", id, ok: true }
      : { intent: "unlink", id, ok: false, error: "This product was already removed from DropFlow." };
  }

  if (intent === "sync") {
    const at = new Date().toISOString();
    const row = await db.importedProduct.findFirst({ where: { id, shop } });
    if (!row) {
      return { intent: "sync", id, ok: false, error: "This product is no longer in DropFlow.", at };
    }
    try {
      const settings = await getSettings(shop);
      const result = await syncProduct(shop, admin.graphql, row, settings, {
        unpublishWhenSoldOut: unpublishSoldOutFromEnv(),
      });
      const diff: ProductSyncDiff = {
        currency: row.currency,
        costChanges: result.costChanges.map((c) => ({
          sourceSkuId: c.sourceSkuId,
          variantTitle: c.variantTitle,
          oldCost: c.oldCost,
          newCost: c.newCost,
          oldPrice: c.oldPrice,
          newPrice: c.newPrice,
        })),
        outOfStock: result.outOfStock.map((s) => ({
          sourceSkuId: s.sourceSkuId,
          variantTitle: s.variantTitle,
          reason: s.reason,
        })),
        backInStock: result.backInStock.map((s) => ({
          sourceSkuId: s.sourceSkuId,
          variantTitle: s.variantTitle,
          reason: s.reason,
        })),
        priceUpdated: result.priceUpdated,
        pushed: result.pushed,
        statusChange: result.statusChange,
        syncedAt: new Date().toISOString(),
      };
      return { intent: "sync", id, ok: true, diff };
    } catch (e) {
      if (!(e instanceof SyncSkipped)) console.error(`Products: sync failed for ${id}`, e);
      return { intent: "sync", id, ok: false, error: friendly(e, "The sync failed. Try again in a moment."), at };
    }
  }

  return { intent: "unknown", id, ok: false, error: "Unknown action." };
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const syncKey = (id: string) => `products-sync:${id}`;
const unlinkKey = (id: string) => `products-unlink:${id}`;

type Tracker = (key: string, state: "idle" | "loading" | "submitting", data: ProductsActionData | undefined) => void;

/**
 * Observes one keyed fetcher and reports its state. Rendered per product so
 * several syncs can run at once without cancelling each other.
 */
function FetcherWatch({ fetcherKey, onChange }: { fetcherKey: string; onChange: Tracker }) {
  const fetcher = useFetcher<ProductsActionData>({ key: fetcherKey });
  useEffect(() => {
    onChange(fetcherKey, fetcher.state, fetcher.data);
  }, [fetcherKey, fetcher.state, fetcher.data, onChange]);
  return null;
}

export default function ProductsPage() {
  const { products, currency, shopifyError, now } = useLoaderData<typeof loader>();
  const submit = useSubmit();
  const shopify = useAppBridge();

  const [syncing, setSyncing] = useState<Set<string>>(() => new Set());
  const [unlinking, setUnlinking] = useState<Set<string>>(() => new Set());
  const [results, setResults] = useState<Record<string, ProductSyncOutcome | undefined>>({});
  // Product ids with an action this page started, so only those are watched.
  const [watched, setWatched] = useState<Array<{ key: string }>>([]);
  const handled = useRef(new WeakSet<object>());

  const watch = useCallback((key: string) => {
    setWatched((w) => (w.some((x) => x.key === key) ? w : [...w, { key }]));
  }, []);

  const onSync = useCallback(
    (id: string) => {
      setSyncing((s) => new Set(s).add(id));
      setResults((r) => ({ ...r, [id]: undefined }));
      watch(syncKey(id));
      submit({ intent: "sync", id }, { method: "post", navigate: false, fetcherKey: syncKey(id) });
    },
    [submit, watch],
  );

  const onUnlink = useCallback(
    (id: string) => {
      setUnlinking((s) => new Set(s).add(id));
      watch(unlinkKey(id));
      submit({ intent: "unlink", id }, { method: "post", navigate: false, fetcherKey: unlinkKey(id) });
    },
    [submit, watch],
  );

  const onDismissResult = useCallback((id: string) => {
    setResults((r) => ({ ...r, [id]: undefined }));
  }, []);

  const onFetcher = useCallback<Tracker>(
    (key, state, data) => {
      if (state !== "idle") return;
      const [kind, id] = key.split(":");
      if (!id) return;
      // Idle without data means the fetcher hasn't finished; each response is handled once.
      if (!data || handled.current.has(data)) return;
      handled.current.add(data);

      if (kind === "products-sync" && data.intent === "sync") {
        setSyncing((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        if (data.ok) {
          setResults((r) => ({ ...r, [id]: { ok: true, diff: data.diff } }));
          const changes = data.diff.costChanges.length + data.diff.outOfStock.length + data.diff.backInStock.length;
          shopify.toast.show(changes ? "Synced with supplier" : "Already up to date");
        } else {
          setResults((r) => ({ ...r, [id]: { ok: false, error: data.error, at: data.at } }));
          shopify.toast.show("Sync didn't finish", { isError: true });
        }
      } else if (kind === "products-unlink" && data.intent === "unlink") {
        if (data.ok) {
          shopify.toast.show("Unlinked from DropFlow");
        } else {
          setUnlinking((s) => {
            const n = new Set(s);
            n.delete(id);
            return n;
          });
          if (data.error) shopify.toast.show(data.error, { isError: true });
        }
      } else if (data.intent === "unknown") {
        setSyncing((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        setUnlinking((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        shopify.toast.show(data.error, { isError: true });
      }
    },
    [shopify],
  );

  // Once a product is gone from the loader data, stop tracking its unlink.
  useEffect(() => {
    const present = new Set(products.map((p) => p.id));
    setUnlinking((s) => {
      const next = new Set([...s].filter((id) => present.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [products]);

  const syncingIds = useMemo(() => [...syncing], [syncing]);
  const unlinkingIds = useMemo(() => [...unlinking], [unlinking]);

  return (
    <>
      {watched.map((w) => (
        <FetcherWatch key={w.key} fetcherKey={w.key} onChange={onFetcher} />
      ))}
      <ProductsView
        products={products}
        currency={currency}
        syncingIds={syncingIds}
        unlinkingIds={unlinkingIds}
        results={results}
        onSync={onSync}
        onUnlink={onUnlink}
        onDismissResult={onDismissResult}
        shopifyError={shopifyError}
        now={now}
      />
    </>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
