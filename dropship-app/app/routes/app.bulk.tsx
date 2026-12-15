import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LinksFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getSettings, rulesFrom } from "../lib/settings.server";
import { canImport, getPlan } from "../lib/plan.server";
import { aliexpressConfigured } from "../lib/sources/aliexpress.server";
import {
  importChunk,
  repriceDrafts,
  type BulkChunkResponse,
  type RepriceResponse,
} from "../lib/bulk.server";
import {
  BULK_CHUNK_SIZE,
  parseBulkInput,
  type BulkImportItem,
  type BulkRow,
} from "../lib/bulk";
import { BulkView, type BulkPhase } from "../components/views/BulkView";
import bulkStyles from "../styles/features/bulk.css?url";

export const links: LinksFunction = () => [{ rel: "stylesheet", href: bulkStyles }];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const settings = await getSettings(shop);
  const [drafts, pushed] = await Promise.all([
    db.importedProduct.count({ where: { shop, status: "draft" } }),
    db.importedProduct.count({ where: { shop, status: "pushed" } }),
  ]);
  return {
    counts: { drafts, pushed, total: drafts + pushed },
    rules: rulesFrom(settings),
    currency: settings.targetCurrency,
    aliexpressConnected: aliexpressConfigured() && Boolean(settings.aliexpressAccessToken),
  };
};

export type BulkLoaderData = Awaited<ReturnType<typeof loader>>;

type ActionResult =
  | BulkChunkResponse
  | RepriceResponse
  | { intent: "unknown"; error: string };

export const action = async ({ request }: ActionFunctionArgs): Promise<ActionResult> => {
  const { session, billing } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const settings = await getSettings(session.shop);

  if (intent === "import-chunk") {
    const chunkId = String(form.get("chunkId") ?? "").slice(0, 64);
    let items: unknown;
    try {
      items = JSON.parse(String(form.get("items") ?? "[]"));
    } catch {
      return { intent: "import-chunk", chunkId, results: [], deferred: [], error: "The rows couldn't be read. Reload the page and try again." };
    }
    // Plan quota: import only what still fits this month; the rest of the
    // chunk comes back unreported with the limit message as the error.
    const allowance = await canImport(session.shop, await getPlan(billing), Array.isArray(items) ? items.length : 1);
    if (!allowance.ok) {
      const limitError = allowance.message ?? "You've reached this month's import limit.";
      if (!Array.isArray(items) || allowance.remaining === 0) {
        return { intent: "import-chunk", chunkId, results: [], deferred: [], error: limitError, limitReached: true };
      }
      const res = await importChunk(session.shop, settings, chunkId, items.slice(0, allowance.remaining ?? items.length));
      return { ...res, error: res.error ?? limitError, limitReached: true };
    }
    return importChunk(session.shop, settings, chunkId, items);
  }

  if (intent === "reprice") {
    try {
      return await repriceDrafts(session.shop, settings);
    } catch (e) {
      console.error("Bulk reprice failed", e);
      return {
        intent: "reprice",
        ok: false,
        drafts: 0,
        updated: 0,
        variants: 0,
        skippedNoCost: 0,
        error: "Repricing didn't finish, so some drafts may be unchanged. Try again.",
      };
    }
  }

  return { intent: "unknown", error: "Unknown action." };
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function toItem(r: BulkRow): BulkImportItem {
  return { key: r.key, url: r.url, title: r.title, price: r.price };
}

export default function BulkRoute() {
  const data = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const revalidator = useRevalidator();

  const [rows, setRows] = useState<BulkRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [headerDetected, setHeaderDetected] = useState(false);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [phase, setPhase] = useState<BulkPhase>("idle");
  const [chunkError, setChunkError] = useState<string | null>(null);
  const stopRequested = useRef(false);

  // --- Import: one fetcher, resubmitted chunk after chunk --------------------
  const importFetcher = useFetcher<ActionResult>();
  const pendingChunk = useRef<{ id: string; keys: string[] } | null>(null);
  const chunkSeq = useRef(0);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const submitNextChunk = useCallback(() => {
    if (stopRequested.current) {
      stopRequested.current = false;
      setPhase("stopped");
      return;
    }
    const next = rowsRef.current.filter((r) => r.status === "queued").slice(0, BULK_CHUNK_SIZE);
    if (next.length === 0) {
      setPhase("finished");
      const all = rowsRef.current;
      const done = all.filter((r) => r.status === "done").length;
      const failed = all.filter((r) => r.status === "failed").length;
      shopify.toast.show(
        failed
          ? `Imported ${done}, ${failed} failed`
          : `Imported ${done} ${done === 1 ? "product" : "products"} to your import list`,
        failed ? { isError: true } : undefined,
      );
      revalidator.revalidate();
      return;
    }
    const id = `c${++chunkSeq.current}`;
    const keys = new Set(next.map((r) => r.key));
    pendingChunk.current = { id, keys: [...keys] };
    setRows((prev) => prev.map((r) => (keys.has(r.key) ? { ...r, status: "importing", message: null } : r)));
    importFetcher.submit(
      { intent: "import-chunk", chunkId: id, items: JSON.stringify(next.map(toItem)) },
      { method: "post" },
    );
  }, [importFetcher, revalidator, shopify]);

  useEffect(() => {
    const d = importFetcher.data;
    const pending = pendingChunk.current;
    if (importFetcher.state !== "idle" || !pending) return;
    // Older data (a previous chunk) is still on the fetcher until this one lands.
    if (!d || d.intent !== "import-chunk" || d.chunkId !== pending.id) return;
    pendingChunk.current = null;

    const byKey = new Map(d.results.map((r) => [r.key, r]));
    const deferred = new Set(d.deferred);
    setRows((prev) =>
      prev.map((r) => {
        if (!pending.keys.includes(r.key)) return r;
        const res = byKey.get(r.key);
        if (res) {
          return { ...r, status: res.status, message: res.message, importId: res.importId, savedTitle: res.title };
        }
        if (deferred.has(r.key)) return { ...r, status: "queued" };
        // Over the plan's allowance: keep the row queued so it can resume after an upgrade.
        if (d.limitReached) return { ...r, status: "queued", message: null };
        return {
          ...r,
          status: "failed",
          message: d.error ?? "The server didn't report on this row. Retry it.",
        };
      }),
    );
    if (d.error) setChunkError(d.error);
    // Stop instead of sending every remaining chunk into the same limit.
    if (d.limitReached) {
      stopRequested.current = true;
      setPhase("stopping");
    }
  }, [importFetcher.state, importFetcher.data]);

  // After rows settle from a chunk, continue with the next one.
  useEffect(() => {
    if (phase !== "running" || pendingChunk.current || importFetcher.state !== "idle") return;
    if (rows.some((r) => r.status === "importing")) return;
    submitNextChunk();
  }, [phase, rows, importFetcher.state, submitNextChunk]);

  // A network failure leaves the fetcher idle with no new data.
  const lastState = useRef(importFetcher.state);
  useEffect(() => {
    const was = lastState.current;
    lastState.current = importFetcher.state;
    const pending = pendingChunk.current;
    if (was !== "idle" && importFetcher.state === "idle" && pending) {
      const d = importFetcher.data;
      if (!d || d.intent !== "import-chunk" || d.chunkId !== pending.id) {
        pendingChunk.current = null;
        const keys = new Set(pending.keys);
        setRows((prev) =>
          prev.map((r) =>
            keys.has(r.key)
              ? { ...r, status: "failed", message: "The connection dropped before this row finished. Retry it." }
              : r,
          ),
        );
        setChunkError("The connection to DropFlow was interrupted. Import paused.");
        setPhase("stopped");
      }
    }
  }, [importFetcher.state, importFetcher.data]);

  const onLoadText = useCallback((text: string, name: string | null) => {
    const parsed = parseBulkInput(text);
    setRows(parsed.rows);
    setWarnings(parsed.warnings);
    setHeaderDetected(parsed.headerDetected);
    setSourceName(name);
    setChunkError(null);
    setPhase(parsed.rows.length ? "preview" : "idle");
    if (!parsed.rows.length && !parsed.warnings.length) {
      shopify.toast.show("No product links found in that text", { isError: true });
    }
  }, [shopify]);

  const onStart = useCallback(() => {
    if (!rowsRef.current.some((r) => r.status === "queued")) return;
    stopRequested.current = false;
    setChunkError(null);
    setPhase("running");
  }, []);

  const onStop = useCallback(() => {
    stopRequested.current = true;
    setPhase((p) => (p === "running" ? "stopping" : p));
  }, []);

  const onRetryFailed = useCallback(() => {
    setRows((prev) => prev.map((r) => (r.status === "failed" ? { ...r, status: "queued", message: null } : r)));
    stopRequested.current = false;
    setChunkError(null);
    setPhase("running");
  }, []);

  const onRemoveRow = useCallback((key: string) => {
    setRows((prev) => prev.filter((r) => r.key !== key));
  }, []);

  const onReset = useCallback(() => {
    if (pendingChunk.current) return;
    setRows([]);
    setWarnings([]);
    setSourceName(null);
    setChunkError(null);
    setPhase("idle");
  }, []);

  // Stopping: the effect above calls submitNextChunk once the chunk lands,
  // which sees stopRequested and moves to "stopped".
  useEffect(() => {
    if (phase === "stopping" && !pendingChunk.current && importFetcher.state === "idle") {
      stopRequested.current = false;
      setPhase("stopped");
    }
  }, [phase, rows, importFetcher.state]);

  // --- Reprice --------------------------------------------------------------
  const repriceFetcher = useFetcher<ActionResult>();
  const repriceData = repriceFetcher.data?.intent === "reprice" ? repriceFetcher.data : null;
  const repriceSeen = useRef<unknown>(null);
  useEffect(() => {
    if (repriceFetcher.state !== "idle" || !repriceData || repriceSeen.current === repriceData) return;
    repriceSeen.current = repriceData;
    if (!repriceData.ok) {
      shopify.toast.show(repriceData.error ?? "Repricing failed", { isError: true });
    } else if (repriceData.updated === 0) {
      shopify.toast.show("All drafts already match your pricing rules");
    } else {
      shopify.toast.show(
        `Repriced ${repriceData.updated} ${repriceData.updated === 1 ? "draft" : "drafts"}`,
      );
    }
  }, [repriceFetcher.state, repriceData, shopify]);

  const onReprice = useCallback(() => {
    repriceFetcher.submit({ intent: "reprice" }, { method: "post" });
  }, [repriceFetcher]);

  // --- Export ---------------------------------------------------------------
  const [exporting, setExporting] = useState(false);
  const onExport = useCallback(async () => {
    setExporting(true);
    try {
      // App Bridge adds the session token to same-origin fetches.
      const res = await fetch("/app/bulk/export", { headers: { Accept: "text/csv" } });
      if (!res.ok) throw new Error(`Export failed (${res.status}).`);
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? "dropflow-products.csv";
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
      const count = Number(res.headers.get("X-Row-Count") ?? "NaN");
      shopify.toast.show(
        Number.isFinite(count) ? `Exported ${count} ${count === 1 ? "product" : "products"}` : "Export ready",
      );
    } catch (e) {
      console.error("Export failed", e);
      shopify.toast.show("Couldn't export products. Try again in a moment.", { isError: true });
    } finally {
      setExporting(false);
    }
  }, [shopify]);

  return (
    <BulkView
      counts={data.counts}
      rules={data.rules}
      currency={data.currency}
      aliexpressConnected={data.aliexpressConnected}
      rows={rows}
      warnings={chunkError ? [...warnings, chunkError] : warnings}
      headerDetected={headerDetected}
      sourceName={sourceName}
      phase={phase}
      onLoadText={onLoadText}
      onStart={onStart}
      onStop={onStop}
      onRetryFailed={onRetryFailed}
      onRemoveRow={onRemoveRow}
      onReset={onReset}
      exporting={exporting}
      onExport={onExport}
      repricing={repriceFetcher.state !== "idle"}
      repriceResult={repriceData}
      onReprice={onReprice}
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
