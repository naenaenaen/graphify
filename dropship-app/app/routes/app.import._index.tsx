import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useFetchers, useLoaderData, useSubmit } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { ImportedProduct } from "@prisma/client";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { getSettings } from "../lib/settings.server";
import { fetchFromUrl, parseImported, saveToImportList } from "../lib/importer.server";
import { UPGRADE_HREF, canImport, getPlan, importLimitMessage } from "../lib/plan.server";
import { pushToShopify } from "../lib/shopify-push.server";
import { detectSource } from "../lib/sources/detect";
import type { SourceName } from "../lib/types";
import { ImportView, MAX_LINKS, type ImportUrlResult } from "../components/views/ImportView";
import type { ImportListItem, ProductStatusDefault } from "../components/views/types";

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

const MAX_URL_LENGTH = 2048;
const MAX_PUSH = 50;
const MAX_DELETE = 200;
const LIST_LIMIT = 250;
const SOURCES: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

function toListItem(row: ImportedProduct): ImportListItem {
  const p = parseImported(row);
  const enabled = p.variants.filter((v) => v.enabled !== false);
  const priced = enabled.length > 0 ? enabled : p.variants;
  const costs = priced.map((v) => Number(v.cost) || 0);
  const prices = priced.map((v) => Number(v.price) || 0);
  const source: SourceName = (SOURCES as string[]).includes(p.source) ? (p.source as SourceName) : "other";
  return {
    id: p.id,
    source,
    sourceId: p.sourceId,
    sourceUrl: p.sourceUrl,
    title: p.title,
    image: p.images[0] ?? null,
    imageCount: p.images.length,
    variantCount: priced.length,
    currency: p.currency,
    costMin: costs.length ? Math.min(...costs) : 0,
    costMax: costs.length ? Math.max(...costs) : 0,
    priceMin: prices.length ? Math.min(...prices) : 0,
    priceMax: prices.length ? Math.max(...prices) : 0,
    status: p.status === "pushed" ? "pushed" : "draft",
    shopifyProductId: p.shopifyProductId,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function safeListItem(row: ImportedProduct): ImportListItem | null {
  try {
    return toListItem(row);
  } catch (e) {
    console.error(`Import list: skipping unreadable product ${row.id}`, e);
    return null;
  }
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const settings = await getSettings(shop);
  const plan = await getPlan(billing);

  const [rows, grouped, allowance] = await Promise.all([
    db.importedProduct.findMany({
      where: { shop, status: "draft" },
      orderBy: { createdAt: "desc" },
      take: LIST_LIMIT,
    }),
    db.importedProduct.groupBy({
      by: ["source"],
      where: { shop, status: "draft" },
      _count: { _all: true },
    }),
    canImport(shop, plan),
  ]);

  const counts: Record<SourceName, number> = { aliexpress: 0, alibaba: 0, temu: 0, other: 0 };
  for (const g of grouped) {
    const key: SourceName = (SOURCES as string[]).includes(g.source) ? (g.source as SourceName) : "other";
    counts[key] += g._count._all;
  }

  return {
    items: rows.map(safeListItem).filter((i): i is ImportListItem => i !== null),
    counts,
    currency: settings.targetCurrency,
    defaultProductStatus: (settings.defaultProductStatus === "ACTIVE" ? "ACTIVE" : "DRAFT") as ProductStatusDefault,
    aliexpressConnected: Boolean(settings.aliexpressAccessToken),
    importLimitReached: !allowance.ok,
    importLimit: plan.importsPerMonth,
    planName: plan.name,
    upgradeHref: UPGRADE_HREF,
  };
};

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

export type ImportActionData =
  | { intent: "import"; ok: true; id: string; title: string; source: SourceName }
  | { intent: "import"; ok: false; error: string }
  | { intent: "importMany"; ok: boolean; results: ImportUrlResult[]; skipped: number; error?: string }
  | { intent: "delete"; ok: boolean; deleted: number; error?: string }
  | {
      intent: "push";
      ok: boolean;
      pushed: Array<{ id: string; title: string; shopifyProductId: string }>;
      errors: Array<{ id: string; title: string; message: string }>;
    }
  | { intent: "unknown"; ok: false; error: string };

function friendly(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const clean = msg.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > 280 ? `${clean.slice(0, 277)}...` : clean;
}

/** Validate an untrusted link and return its normalised form. */
function validateUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("Paste a product link to import.");
  const value = raw.trim();
  if (value.length > MAX_URL_LENGTH) throw new Error("That link is too long to be a product page.");
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return detectSource(withScheme).url;
}

function idsFrom(form: FormData, max: number): string[] {
  const ids = new Set<string>();
  for (const v of [...form.getAll("ids"), ...form.getAll("id")]) {
    if (typeof v !== "string") continue;
    for (const part of v.split(",")) {
      const id = part.trim();
      if (id && id.length <= 64 && /^[A-Za-z0-9_-]+$/.test(id)) ids.add(id);
    }
  }
  return [...ids].slice(0, max);
}

export const action = async ({ request }: ActionFunctionArgs): Promise<ImportActionData> => {
  const { admin, session, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  switch (intent) {
    case "import": {
      let url: string;
      try {
        url = validateUrl(form.get("url"));
      } catch (e) {
        return { intent: "import", ok: false, error: friendly(e, "That doesn't look like a product link.") };
      }
      const allowance = await canImport(shop, await getPlan(billing));
      if (!allowance.ok) {
        return { intent: "import", ok: false, error: allowance.message ?? "You've reached this month's import limit." };
      }
      try {
        const settings = await getSettings(shop);
        const product = await fetchFromUrl(url, settings);
        const saved = await saveToImportList(shop, product, settings);
        return {
          intent: "import",
          ok: true,
          id: saved.id,
          title: saved.title,
          source: (SOURCES as string[]).includes(saved.source) ? (saved.source as SourceName) : "other",
        };
      } catch (e) {
        console.error("Import failed", { shop, url }, e);
        return {
          intent: "import",
          ok: false,
          error: friendly(e, "We couldn't read that product page. Check the link, or import it with the browser extension."),
        };
      }
    }

    case "importMany": {
      const raw = String(form.get("urls") ?? "");
      const lines = [...new Set(raw.split(/[\r\n,\s]+/).map((l) => l.trim()).filter(Boolean))];
      if (lines.length === 0) {
        return { intent: "importMany", ok: false, results: [], skipped: 0, error: "Paste at least one product link." };
      }
      const batch = lines.slice(0, MAX_LINKS);
      const skipped = lines.length - batch.length;
      const plan = await getPlan(billing);
      const allowance = await canImport(shop, plan, batch.length);
      if (allowance.remaining === 0) {
        return {
          intent: "importMany",
          ok: false,
          results: [],
          skipped,
          error: allowance.message ?? "You've reached this month's import limit.",
        };
      }
      // Import as many as the plan still allows; the rest are reported, not dropped silently.
      let left = allowance.remaining;
      const limitNote = importLimitMessage(plan, 0);
      const settings = await getSettings(shop);
      const results: ImportUrlResult[] = [];
      // Sequential on purpose: suppliers rate-limit bursts from one IP.
      for (const line of batch) {
        let url = line;
        if (left !== null && left <= 0) {
          results.push({ url: line.slice(0, MAX_URL_LENGTH), ok: false, error: limitNote });
          continue;
        }
        try {
          url = validateUrl(line);
          const product = await fetchFromUrl(url, settings);
          const saved = await saveToImportList(shop, product, settings);
          if (left !== null) left -= 1;
          results.push({
            url,
            ok: true,
            id: saved.id,
            title: saved.title,
            source: (SOURCES as string[]).includes(saved.source) ? (saved.source as SourceName) : "other",
          });
        } catch (e) {
          let source: SourceName | undefined;
          try {
            source = detectSource(url).source;
          } catch {
            source = undefined;
          }
          results.push({
            url: url.slice(0, MAX_URL_LENGTH),
            ok: false,
            source,
            error: friendly(e, "We couldn't read this product page."),
          });
        }
      }
      return { intent: "importMany", ok: results.some((r) => r.ok), results, skipped };
    }

    case "delete": {
      const ids = idsFrom(form, MAX_DELETE);
      if (ids.length === 0) return { intent: "delete", ok: false, deleted: 0, error: "Nothing to remove." };
      const res = await db.importedProduct.deleteMany({ where: { shop, id: { in: ids } } });
      return { intent: "delete", ok: res.count > 0, deleted: res.count };
    }

    case "push": {
      const ids = idsFrom(form, MAX_PUSH);
      if (ids.length === 0) return { intent: "push", ok: false, pushed: [], errors: [] };
      const settings = await getSettings(shop);
      const status: "DRAFT" | "ACTIVE" = settings.defaultProductStatus === "ACTIVE" ? "ACTIVE" : "DRAFT";
      const rows = await db.importedProduct.findMany({ where: { shop, id: { in: ids } } });
      const byId = new Map(rows.map((r) => [r.id, r]));

      const pushed: Array<{ id: string; title: string; shopifyProductId: string }> = [];
      const errors: Array<{ id: string; title: string; message: string }> = [];

      // Keep the merchant's selection order, one product at a time (productSet is heavy).
      for (const id of ids) {
        const row = byId.get(id);
        if (!row) {
          errors.push({ id, title: "Unknown product", message: "This product is no longer in your import list." });
          continue;
        }
        try {
          const parsed = parseImported(row);
          if (!parsed.variants.some((v) => v.enabled !== false)) {
            throw new Error("Turn on at least one variant before pushing.");
          }
          const result = await pushToShopify(admin.graphql, parsed, status);
          await db.importedProduct.updateMany({
            where: { id: row.id, shop },
            data: { status: "pushed", shopifyProductId: result.id, lastSyncedAt: new Date() },
          });
          pushed.push({ id: row.id, title: row.title, shopifyProductId: result.id });
        } catch (e) {
          console.error("Push to Shopify failed", { shop, id: row.id }, e);
          errors.push({
            id: row.id,
            title: row.title,
            message: friendly(e, "Shopify rejected this product. Open it to check its details."),
          });
        }
      }
      return { intent: "push", ok: errors.length === 0, pushed, errors };
    }

    default:
      return { intent: "unknown", ok: false, error: "Unknown action." };
  }
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function formIds(formData: FormData | undefined): string[] {
  if (!formData) return [];
  return formData
    .getAll("ids")
    .flatMap((v) => (typeof v === "string" ? v.split(",") : []))
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function ImportPage() {
  const data = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const submit = useSubmit();
  const fetchers = useFetchers();

  const importFetcher = useFetcher<ImportActionData>({ key: "import-single" });
  const manyFetcher = useFetcher<ImportActionData>({ key: "import-many" });

  const [importError, setImportError] = useState<string | null>(null);
  const [results, setResults] = useState<ImportUrlResult[] | null>(null);
  const [importedKey, setImportedKey] = useState<string | null>(null);

  // Single-link result.
  useEffect(() => {
    if (importFetcher.state !== "idle" || !importFetcher.data) return;
    const d = importFetcher.data;
    if (d.intent !== "import") return;
    if (d.ok) {
      setImportError(null);
      setImportedKey(d.id + ":" + Date.now());
      shopify.toast.show("Added to your import list");
    } else {
      setImportError(d.error);
    }
  }, [importFetcher.state, importFetcher.data, shopify]);

  // Multi-link results.
  useEffect(() => {
    if (manyFetcher.state !== "idle" || !manyFetcher.data) return;
    const d = manyFetcher.data;
    if (d.intent !== "importMany") return;
    setResults(d.results);
    const ok = d.results.filter((r) => r.ok).length;
    if (ok > 0) setImportedKey("many:" + Date.now());
    if (d.error) {
      shopify.toast.show(d.error, { isError: true });
    } else if (ok === d.results.length) {
      shopify.toast.show(`${ok} ${ok === 1 ? "product" : "products"} added`);
    } else {
      shopify.toast.show(`${ok} of ${d.results.length} imported`, { isError: ok === 0 });
    }
    if (d.skipped > 0) {
      shopify.toast.show(`${d.skipped} more ${d.skipped === 1 ? "link was" : "links were"} skipped. Import up to ${MAX_LINKS} at a time.`);
    }
  }, [manyFetcher.state, manyFetcher.data, shopify]);

  // Results of push and delete fetchers (keyed per request).
  const reported = useRef(new Set<string>());
  useEffect(() => {
    for (const f of fetchers) {
      if (f.state !== "idle" || !f.data || !f.key) continue;
      if (!f.key.startsWith("import-push-") && !f.key.startsWith("import-delete-")) continue;
      if (reported.current.has(f.key)) continue;
      reported.current.add(f.key);
      const d = f.data as ImportActionData;
      if (d.intent === "push") {
        if (d.pushed.length > 0) {
          shopify.toast.show(
            d.pushed.length === 1
              ? `"${d.pushed[0].title.slice(0, 48)}" pushed to Shopify`
              : `${d.pushed.length} products pushed to Shopify`,
          );
        }
        if (d.errors.length > 0) {
          const first = d.errors[0];
          shopify.toast.show(
            d.errors.length === 1
              ? `Couldn't push "${first.title.slice(0, 40)}": ${first.message}`
              : `${d.errors.length} products couldn't be pushed. ${first.message}`,
            { isError: true, duration: 8000 },
          );
        }
      } else if (d.intent === "delete") {
        if (d.ok) shopify.toast.show(d.deleted === 1 ? "Removed from import list" : `${d.deleted} products removed`);
        else if (d.error) shopify.toast.show(d.error, { isError: true });
      }
    }
  }, [fetchers, shopify]);

  // Optimistic state from in-flight fetchers.
  const { removingIds, pushingIds } = useMemo(() => {
    const removing: string[] = [];
    const pushing: string[] = [];
    for (const f of fetchers) {
      if (f.state === "idle" || !f.formData) continue;
      const intent = f.formData.get("intent");
      if (intent === "delete") removing.push(...formIds(f.formData));
      else if (intent === "push") pushing.push(...formIds(f.formData));
    }
    return { removingIds: removing, pushingIds: pushing };
  }, [fetchers]);

  const removingSet = useMemo(() => new Set(removingIds), [removingIds]);
  const items = useMemo(() => data.items.filter((i) => !removingSet.has(i.id)), [data.items, removingSet]);
  const counts = useMemo(() => {
    const c = { ...data.counts };
    for (const i of data.items) if (removingSet.has(i.id)) c[i.source] = Math.max(0, c[i.source] - 1);
    return c;
  }, [data.counts, data.items, removingSet]);

  const pendingSingle = importFetcher.state !== "idle" ? 1 : 0;
  const pendingMany =
    manyFetcher.state !== "idle" && manyFetcher.formData
      ? Math.min(MAX_LINKS, Math.max(1, Number(manyFetcher.formData.get("count")) || 1))
      : 0;

  const onImport = useCallback(
    (url: string) => {
      setImportError(null);
      importFetcher.submit({ intent: "import", url }, { method: "post" });
    },
    [importFetcher],
  );

  const onImportMany = useCallback(
    (urls: string[]) => {
      const batch = urls.slice(0, MAX_LINKS);
      setResults(null);
      manyFetcher.submit(
        { intent: "importMany", urls: batch.join("\n"), count: String(batch.length) },
        { method: "post" },
      );
    },
    [manyFetcher],
  );

  const onDelete = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      submit(
        { intent: "delete", ids: ids.join(",") },
        { method: "post", navigate: false, fetcherKey: `import-delete-${Date.now()}` },
      );
    },
    [submit],
  );

  const onPush = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const batch = ids.slice(0, MAX_PUSH);
      if (ids.length > MAX_PUSH) {
        shopify.toast.show(`Pushing the first ${MAX_PUSH}. Push the rest once these finish.`);
      }
      submit(
        { intent: "push", ids: batch.join(",") },
        { method: "post", navigate: false, fetcherKey: `import-push-${Date.now()}` },
      );
    },
    [submit, shopify],
  );

  return (
    <ImportView
      items={items}
      counts={counts}
      currency={data.currency}
      defaultProductStatus={data.defaultProductStatus}
      aliexpressConnected={data.aliexpressConnected}
      importLimitReached={data.importLimitReached}
      importLimit={data.importLimit}
      planName={data.planName}
      upgradeHref={data.upgradeHref}
      importing={pendingSingle + pendingMany}
      importError={importError}
      importResults={results}
      lastImportedKey={importedKey}
      pushingIds={pushingIds}
      removingIds={removingIds}
      onImport={onImport}
      onImportMany={onImportMany}
      onDelete={onDelete}
      onPush={onPush}
      onDismissResults={() => setResults(null)}
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
