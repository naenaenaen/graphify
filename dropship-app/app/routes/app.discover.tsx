import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LinksFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getSettings, aliexpressToken, rulesFrom } from "../lib/settings.server";
import { aliexpressConfigured } from "../lib/sources/aliexpress.server";
import {
  BESTSELLER_FEED,
  isDiscoverSort,
  productUrl,
  recommendFeed,
  searchProducts,
  type DiscoverPage,
  type DiscoverSort,
} from "../lib/sources/aliexpress-discover.server";
import { fetchFromUrl, saveToImportList } from "../lib/importer.server";
import { canImport, getPlan } from "../lib/plan.server";
import {
  DiscoverView,
  type AddStatus,
  type DiscoverQuery,
} from "../components/views/DiscoverView";
import discoverStyles from "../styles/features/discover.css?url";

export const links: LinksFunction = () => [{ rel: "stylesheet", href: discoverStyles }];

// ---------------------------------------------------------------------------
// Query parsing (shared by the page load and "Load more" / search fetches)
// ---------------------------------------------------------------------------

function parsePrice(v: string | null): number | null {
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function parseQuery(url: URL): DiscoverQuery {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
  const sortParam = url.searchParams.get("sort");
  const sort: DiscoverSort = isDiscoverSort(sortParam) ? sortParam : "orders,desc";
  let minPrice = parsePrice(url.searchParams.get("min"));
  let maxPrice = parsePrice(url.searchParams.get("max"));
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    [minPrice, maxPrice] = [maxPrice, minPrice];
  }
  const page = Math.max(1, Math.min(60, Math.floor(Number(url.searchParams.get("page")) || 1)));
  return { q, sort, minPrice, maxPrice, page };
}

type LockReason = "app-not-configured" | "not-connected";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const settings = await getSettings(session.shop);
  const query = parseQuery(new URL(request.url));
  const base = {
    rules: rulesFrom(settings),
    currency: settings.targetCurrency,
    shipToCountry: settings.shipToCountry,
    query,
  };

  if (!aliexpressConfigured()) {
    return { ...base, locked: "app-not-configured" as LockReason, result: null, error: null };
  }
  const token = await aliexpressToken(settings);
  if (!token) {
    return { ...base, locked: "not-connected" as LockReason, result: null, error: null };
  }

  const common = {
    accessToken: token,
    page: query.page,
    sort: query.sort,
    shipToCountry: settings.shipToCountry,
    currency: settings.targetCurrency,
    minPrice: query.minPrice,
    maxPrice: query.maxPrice,
  };
  try {
    const result: DiscoverPage = query.q
      ? await searchProducts({ ...common, keywords: query.q })
      : await recommendFeed({ ...common, feedName: BESTSELLER_FEED });
    return { ...base, locked: null, result, error: null };
  } catch (e) {
    console.error("AliExpress discovery failed", e);
    const message =
      e instanceof Error ? e.message : "AliExpress didn't respond. Try again in a moment.";
    return { ...base, locked: null, result: null, error: message };
  }
};

export type DiscoverLoaderData = Awaited<ReturnType<typeof loader>>;

// ---------------------------------------------------------------------------
// Add to import list
// ---------------------------------------------------------------------------

type AddResult =
  | { ok: true; productId: string; importId: string; title: string }
  | { ok: false; productId: string; error: string };

export const action = async ({ request }: ActionFunctionArgs): Promise<AddResult> => {
  const { session, billing } = await authenticate.admin(request);
  const form = await request.formData();
  const productId = String(form.get("productId") ?? "").trim();

  if (form.get("intent") !== "add") {
    return { ok: false, productId, error: "Unknown action." };
  }
  if (!/^\d{6,20}$/.test(productId)) {
    return { ok: false, productId, error: "That product id isn't valid." };
  }

  try {
    // saveToImportList's upsert overwrites title, description and prices, so a
    // product already pushed to Shopify must not be re-imported over the
    // merchant's edits. Report it as already added instead.
    const existing = await db.importedProduct.findFirst({
      where: { shop: session.shop, source: "aliexpress", sourceId: productId },
      select: { id: true, title: true, status: true },
    });
    if (existing && existing.status !== "draft") {
      return { ok: true, productId, importId: existing.id, title: existing.title };
    }
    const allowance = await canImport(session.shop, await getPlan(billing));
    if (!allowance.ok) {
      return { ok: false, productId, error: allowance.message ?? "You've reached this month's import limit." };
    }
    const settings = await getSettings(session.shop);
    // Build the canonical URL server-side rather than trusting the client.
    const product = await fetchFromUrl(productUrl(productId), settings);
    const saved = await saveToImportList(session.shop, product, settings);
    return { ok: true, productId, importId: saved.id, title: saved.title };
  } catch (e) {
    console.error("Discover add failed", e);
    return {
      ok: false,
      productId,
      error:
        e instanceof Error
          ? e.message
          : "Couldn't add this product. Try again, or paste its link on the Import page.",
    };
  }
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** One in-flight "Add to import list" request; reports back when settled. */
function AddRunner({
  productId,
  onDone,
}: {
  productId: string;
  onDone: (productId: string, result: AddResult) => void;
}) {
  // Unkeyed: each attempt (including a retry after an error) gets a fresh fetcher.
  const fetcher = useFetcher<AddResult>();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    fetcher.submit({ intent: "add", productId }, { method: "post" });
  }, [fetcher, productId]);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data) onDone(productId, fetcher.data);
  }, [fetcher.state, fetcher.data, onDone, productId]);

  return null;
}

function toSearch(query: DiscoverQuery) {
  const p = new URLSearchParams();
  if (query.q) p.set("q", query.q);
  p.set("sort", query.sort);
  if (query.minPrice !== null) p.set("min", String(query.minPrice));
  if (query.maxPrice !== null) p.set("max", String(query.maxPrice));
  p.set("page", String(query.page));
  return p.toString();
}

export default function DiscoverRoute() {
  const data = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const listFetcher = useFetcher<typeof loader>();

  const [query, setQuery] = useState<DiscoverQuery>(data.query);
  const [items, setItems] = useState(data.result?.items ?? []);
  const [hasMore, setHasMore] = useState(data.result?.hasMore ?? false);
  const [total, setTotal] = useState<number | null>(data.result?.total ?? null);
  const [error, setError] = useState<string | null>(data.error);
  const [pending, setPending] = useState<"replace" | "append" | null>(null);
  const [addStatus, setAddStatus] = useState<Record<string, AddStatus>>({});
  const [running, setRunning] = useState<string[]>([]);

  const load = useCallback(
    (next: DiscoverQuery, mode: "replace" | "append") => {
      setQuery(next);
      setPending(mode);
      if (mode === "replace") setError(null);
      listFetcher.load(`/app/discover?${toSearch(next)}`);
    },
    [listFetcher],
  );

  // Merge fetched pages into the list.
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const d = listFetcher.data;
    if (listFetcher.state !== "idle" || !d || handled.current === d || !pending) return;
    handled.current = d;
    if (d.error || !d.result) {
      setError(d.error ?? "AliExpress didn't return any results.");
      if (pending === "replace") {
        setItems([]);
        setHasMore(false);
      }
    } else {
      const page = d.result;
      setError(null);
      setTotal(page.total);
      setHasMore(page.hasMore);
      setItems((prev) => {
        if (pending === "replace") return page.items;
        const seen = new Set(prev.map((p) => p.productId));
        return [...prev, ...page.items.filter((p) => !seen.has(p.productId))];
      });
    }
    setPending(null);
  }, [listFetcher.state, listFetcher.data, pending]);

  const onAdd = useCallback((productId: string) => {
    setAddStatus((s) =>
      s[productId] === "adding" || s[productId] === "added" ? s : { ...s, [productId]: "adding" },
    );
    setRunning((r) => (r.includes(productId) ? r : [...r, productId]));
  }, []);

  const onAddDone = useCallback(
    (productId: string, result: AddResult) => {
      setRunning((r) => r.filter((id) => id !== productId));
      setAddStatus((s) => ({ ...s, [productId]: result.ok ? "added" : "error" }));
      if (result.ok) shopify.toast.show("Added to import list");
      else shopify.toast.show(result.error, { isError: true });
    },
    [shopify],
  );

  return (
    <>
      {running.map((id) => (
        <AddRunner key={id} productId={id} onDone={onAddDone} />
      ))}
      <DiscoverView
        locked={data.locked}
        rules={data.rules}
        currency={data.currency}
        shipToCountry={data.shipToCountry}
        query={query}
        items={items}
        total={total}
        hasMore={hasMore}
        error={error}
        loading={pending}
        addStatus={addStatus}
        onSearch={(next) => load({ ...next, page: 1 }, "replace")}
        onLoadMore={() => {
          if (pending || !hasMore) return;
          load({ ...query, page: query.page + 1 }, "append");
        }}
        onRetry={() => load({ ...query, page: 1 }, "replace")}
        onAdd={onAdd}
      />
    </>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
