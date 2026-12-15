import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData, useRouteError, useSubmit } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { SupplierOrder } from "@prisma/client";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { aliexpressToken, getSettings } from "../lib/settings.server";
import { fulfillWithTracking } from "../lib/orders.server";
import { UPGRADE_HREF, featureLockedMessage, getPlan } from "../lib/plan.server";
import { getAliexpressOrder, placeAliexpressOrder } from "../lib/sources/aliexpress.server";
import type { ImportVariant, ShippingAddress, SourceName, SupplierOrderLine } from "../lib/types";
import {
  OrdersView,
  type ManualPurchaseLine,
  type OrderIntent,
  type OrderNotice,
  type TrackingInput,
} from "../components/views/OrdersView";
import type { OrderStatus, SupplierOrderView } from "../components/views/types";

// ---------------------------------------------------------------------------
// Constants and parsing
// ---------------------------------------------------------------------------

const LIST_LIMIT = 250;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SUPPLIER_ID_RE = /^[A-Za-z0-9-]{3,64}$/;
const TRACKING_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{3,63}$/;
const STATUSES: OrderStatus[] = ["pending", "placed", "shipped", "failed"];
/**
 * Transient status held while an AliExpress order is being placed. The
 * conditional pending -> placing transition is what stops a double click (or
 * two tabs) from placing the same order twice. A row stuck in "placing" for
 * longer than this (the server died mid-request) is shown as failed so the
 * merchant checks AliExpress before retrying.
 */
const PLACING = "placing";
const PLACING_STALE_MS = 5 * 60 * 1000;
const STALE_PLACING_ERROR =
  "DropFlow lost track of this order while placing it with AliExpress. Check your AliExpress orders before trying again, so it isn't bought twice.";

function isStalePlacing(row: { status: string; updatedAt: Date }, now = Date.now()): boolean {
  return row.status === PLACING && now - row.updatedAt.getTime() > PLACING_STALE_MS;
}
const SOURCES: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];

type AdminGraphql = (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;

function str(v: unknown, max = 500): string {
  return typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "";
}

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseLines(json: string): SupplierOrderLine[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l): l is Record<string, unknown> => Boolean(l) && typeof l === "object")
    .map((l) => {
      const source = str(l.source) as SourceName;
      return {
        shopifyLineItemId: str(l.shopifyLineItemId, 80),
        title: str(l.title, 255),
        variantTitle: str(l.variantTitle, 255),
        quantity: Math.max(1, Math.floor(num(l.quantity)) || 1),
        source: SOURCES.includes(source) ? source : "other",
        sourceUrl: str(l.sourceUrl, 2000),
        sourceId: str(l.sourceId, 80),
        sourceSkuId: str(l.sourceSkuId, 80),
        sourceSkuAttr: str(l.sourceSkuAttr, 500) || undefined,
        cost: num(l.cost),
      };
    });
}

function parseShipping(json: string): ShippingAddress {
  let raw: Record<string, unknown> = {};
  try {
    const v = JSON.parse(json);
    if (v && typeof v === "object") raw = v as Record<string, unknown>;
  } catch {
    /* empty address */
  }
  return {
    name: str(raw.name, 200),
    address1: str(raw.address1, 300),
    address2: str(raw.address2, 300) || undefined,
    city: str(raw.city, 120),
    province: str(raw.province, 120) || undefined,
    provinceCode: str(raw.provinceCode, 16) || undefined,
    zip: str(raw.zip, 32),
    country: str(raw.country, 120),
    countryCode: str(raw.countryCode, 4),
    phone: str(raw.phone, 40) || undefined,
  };
}

function splitIds(v: string): string[] {
  return [...new Set(v.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function friendly(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const clean = msg.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > 280 ? `${clean.slice(0, 277)}...` : clean;
}

function manualFrom(lines: SupplierOrderLine[]): ManualPurchaseLine[] {
  return lines.map((l) => ({
    title: l.title,
    variantTitle: l.variantTitle,
    quantity: l.quantity,
    source: l.source,
    sourceUrl: l.sourceUrl,
    cost: l.cost,
  }));
}

/** AliExpress out_order_id: order name plus a suffix of our row id, unique per shop. */
function outOrderId(row: SupplierOrder): string {
  const name = row.orderName.replace(/[^A-Za-z0-9]/g, "") || "order";
  return `${name}-${row.id.slice(-8)}`.slice(0, 64);
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const [settings, plan] = await Promise.all([getSettings(shop), getPlan(billing)]);

  const rows = await db.supplierOrder.findMany({
    where: { shop },
    orderBy: [{ createdAt: "desc" }],
    take: LIST_LIMIT,
  });

  const parsed = rows.map((r) => ({ row: r, lines: parseLines(r.linesJson) }));

  // What the customer paid per line, from the imported variant's selling price.
  const sourceIds = [...new Set(parsed.flatMap((p) => p.lines.map((l) => l.sourceId)).filter(Boolean))];
  const priceBySku = new Map<string, number>();
  if (sourceIds.length) {
    const imported = await db.importedProduct.findMany({
      where: { shop, sourceId: { in: sourceIds } },
      select: { source: true, sourceId: true, variantsJson: true },
    });
    for (const p of imported) {
      try {
        const variants = JSON.parse(p.variantsJson) as ImportVariant[];
        for (const v of variants) {
          if (v?.sourceSkuId && Number.isFinite(Number(v.price))) {
            priceBySku.set(`${p.source}:${p.sourceId}:${v.sourceSkuId}`, Number(v.price));
          }
        }
      } catch {
        /* unreadable variants: revenue stays unknown */
      }
    }
  }

  const orders: SupplierOrderView[] = parsed.map(({ row, lines }) => {
    const totalCost = round2(lines.reduce((s, l) => s + l.cost * l.quantity, 0));
    const prices = lines.map((l) => priceBySku.get(`${l.source}:${l.sourceId}:${l.sourceSkuId}`));
    const totalRevenue = prices.every((p) => typeof p === "number")
      ? round2(lines.reduce((s, l, i) => s + (prices[i] as number) * l.quantity, 0))
      : 0;
    const stale = isStalePlacing(row);
    const status: OrderStatus = stale
      ? "failed"
      : (STATUSES as string[]).includes(row.status)
        ? (row.status as OrderStatus)
        : "pending";
    return {
      id: row.id,
      shopifyOrderId: row.shopifyOrderId,
      orderName: row.orderName,
      customerName: row.customerName,
      shipping: parseShipping(row.shippingJson),
      lines,
      status,
      supplierOrderIds: splitIds(row.supplierOrderIds),
      trackingNumber: row.trackingNumber,
      trackingCompany: row.trackingCompany,
      error: stale ? STALE_PLACING_ERROR : row.error,
      totalCost,
      totalRevenue,
      currency: settings.targetCurrency,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  return {
    orders,
    aliexpressConnected: Boolean(settings.aliexpressAccessToken),
    autoOrderLocked: !plan.features.autoOrderAliexpress,
    billingHref: UPGRADE_HREF,
    currency: settings.targetCurrency,
    now: new Date().toISOString(),
  };
};

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

export interface OrdersActionData {
  intent: OrderIntent | "unknown";
  id: string;
  ok: boolean;
  message: string;
  /** Lines the merchant must buy on the supplier's site. */
  manual?: ManualPurchaseLine[];
}

const INTENTS: OrderIntent[] = ["place", "markPlaced", "refresh", "fulfill", "retry"];

export const action = async ({ request }: ActionFunctionArgs): Promise<OrdersActionData> => {
  const { admin, session, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const rawIntent = String(form.get("intent") ?? "");
  const rawId = String(form.get("id") ?? "").trim();
  const id = ID_RE.test(rawId) ? rawId : "";
  const intent = (INTENTS as string[]).includes(rawIntent) ? (rawIntent as OrderIntent) : null;

  if (!intent) return { intent: "unknown", id, ok: false, message: "Unknown action." };
  if (!id) return { intent, id: "", ok: false, message: "That order reference isn't valid." };

  const row = await db.supplierOrder.findFirst({ where: { id, shop } });
  if (!row) return { intent, id, ok: false, message: "This order is no longer in DropFlow." };
  const lines = parseLines(row.linesJson);

  // -- place ---------------------------------------------------------------
  if (intent === "place") {
    if (row.status === PLACING && !isStalePlacing(row)) {
      return { intent, id, ok: false, message: `${row.orderName} is being placed with AliExpress right now.` };
    }
    if (row.status !== "pending") {
      return { intent, id, ok: false, message: `${row.orderName} has already been ${row.status}.` };
    }
    const aeLines = lines.filter((l) => l.source === "aliexpress" && l.sourceId);
    const manualLines = lines.filter((l) => !aeLines.includes(l));
    const manual = manualLines.length ? manualFrom(manualLines) : undefined;

    if (!aeLines.length) {
      return {
        intent,
        id,
        ok: true,
        manual: manualFrom(lines),
        message: "These items can't be ordered automatically. Buy them on the supplier's site, then mark the order as placed.",
      };
    }

    // A mixed order whose AliExpress part is already placed only needs the rest bought by hand.
    if (splitIds(row.supplierOrderIds).some((s) => /^\d{6,24}$/.test(s))) {
      return {
        intent,
        id,
        ok: true,
        manual: manual ?? manualFrom(lines),
        message: "The AliExpress items are already ordered. Buy the remaining items by hand, then mark the order as placed.",
      };
    }

    // Auto-ordering on AliExpress is a paid feature; buying by hand stays free.
    const plan = await getPlan(billing);
    if (!plan.features.autoOrderAliexpress) {
      return {
        intent,
        id,
        ok: false,
        manual: manualFrom(lines),
        message: featureLockedMessage("autoOrderAliexpress"),
      };
    }

    const settings = await getSettings(shop);
    const token = await aliexpressToken(settings);
    if (!token) {
      return {
        intent,
        id,
        ok: false,
        manual: manualFrom(lines),
        message: "Connect AliExpress in Settings to place orders automatically, or buy the items by hand.",
      };
    }

    const address = parseShipping(row.shippingJson);
    if (!address.address1 || !address.countryCode) {
      return { intent, id, ok: false, message: "This order has no shipping address, so it can't be sent to AliExpress." };
    }

    // Claim the order (pending -> placing) so a double click, a second tab or
    // a retried request can't place it twice while AliExpress is answering.
    const claimed = await db.supplierOrder.updateMany({
      where: { id, shop, status: "pending", updatedAt: row.updatedAt },
      data: { status: PLACING, error: null },
    });
    if (!claimed.count) {
      return { intent, id, ok: false, message: "This order changed while you were working. Refresh and try again." };
    }

    try {
      const ids = await placeAliexpressOrder({
        accessToken: token,
        outOrderId: outOrderId(row),
        address,
        lines: aeLines,
      });
      const existing = splitIds(row.supplierOrderIds);
      const all = [...new Set([...existing, ...ids])];
      // A mixed order stays pending until the other suppliers' lines are bought.
      await db.supplierOrder.updateMany({
        where: { id, shop, status: PLACING },
        data: {
          supplierOrderIds: all.join(","),
          status: manual ? "pending" : "placed",
          error: null,
        },
      });
      return {
        intent,
        id,
        ok: true,
        manual,
        message: manual
          ? `AliExpress order ${ids.join(", ")} placed. Buy the remaining items by hand to finish this order.`
          : `Placed with AliExpress as order ${ids.join(", ")}. Pay for it in your AliExpress account to ship.`,
      };
    } catch (e) {
      const message = friendly(e, "AliExpress didn't accept the order. Try again in a moment.");
      console.error(`Orders: AliExpress placement failed for ${row.orderName} (${shop})`, e);
      await db.supplierOrder.updateMany({
        where: { id, shop, status: PLACING },
        data: { status: "failed", error: message },
      });
      return { intent, id, ok: false, message };
    }
  }

  // -- markPlaced ----------------------------------------------------------
  if (intent === "markPlaced") {
    if (row.status !== "pending" && row.status !== "failed" && !isStalePlacing(row)) {
      return { intent, id, ok: false, message: `${row.orderName} has already been ${row.status}.` };
    }
    const entered = splitIds(String(form.get("supplierOrderIds") ?? "").slice(0, 600));
    if (!entered.length || !entered.every((s) => SUPPLIER_ID_RE.test(s))) {
      return { intent, id, ok: false, message: "Add each supplier order number (letters, digits and dashes), separated by commas." };
    }
    const all = [...new Set([...splitIds(row.supplierOrderIds), ...entered])].slice(0, 20);
    const marked = await db.supplierOrder.updateMany({
      where: { id, shop, status: row.status, updatedAt: row.updatedAt },
      data: { supplierOrderIds: all.join(","), status: "placed", error: null },
    });
    if (!marked.count) {
      return { intent, id, ok: false, message: "This order changed while you were working. Refresh and try again." };
    }
    return { intent, id, ok: true, message: `${row.orderName} marked as placed.` };
  }

  // -- refresh -------------------------------------------------------------
  if (intent === "refresh") {
    const supplierIds = splitIds(row.supplierOrderIds);
    if (!supplierIds.length) {
      return { intent, id, ok: false, message: "There's no supplier order number to check yet." };
    }
    const settings = await getSettings(shop);
    const token = await aliexpressToken(settings);
    if (!token) {
      return { intent, id, ok: false, message: "Connect AliExpress in Settings to check tracking automatically." };
    }
    const numbers: string[] = [];
    let carrier: string | null = null;
    let checked = 0;
    let lastError: unknown = null;
    // AliExpress order numbers are all digits; ids typed in for other suppliers are skipped.
    for (const sid of supplierIds.filter((s) => /^\d{6,24}$/.test(s))) {
      try {
        const st = await getAliexpressOrder(token, sid);
        checked += 1;
        for (const n of st.trackingNumbers) if (!numbers.includes(n)) numbers.push(n);
        carrier = carrier ?? st.carrier;
      } catch (e) {
        lastError = e;
        console.error(`Orders: AliExpress lookup failed for ${sid} (${shop})`, e);
      }
    }
    if (!checked) {
      return {
        intent,
        id,
        ok: false,
        message: lastError
          ? friendly(lastError, "AliExpress didn't answer. Try again in a moment.")
          : "None of this order's supplier numbers are AliExpress orders.",
      };
    }
    if (!numbers.length) {
      return { intent, id, ok: true, message: "No tracking yet. Suppliers usually add it 2 to 5 days after payment." };
    }
    const trackingNumber = numbers[0].slice(0, 64);
    const trackingCompany = carrier ? carrier.slice(0, 64) : null;
    // Stays "placed" with tracking filled in: ready to fulfil in Shopify.
    await db.supplierOrder.updateMany({
      where: { id, shop, status: { in: ["placed", "pending"] } },
      data: { trackingNumber, trackingCompany, status: "placed" },
    });
    const extra = numbers.length > 1 ? ` (${numbers.length - 1} more parcel${numbers.length > 2 ? "s" : ""}: ${numbers.slice(1).join(", ")})` : "";
    return {
      intent,
      id,
      ok: true,
      message: `Tracking ${trackingNumber}${trackingCompany ? ` via ${trackingCompany}` : ""} is ready to send to Shopify${extra}.`,
    };
  }

  // -- fulfill -------------------------------------------------------------
  if (intent === "fulfill") {
    if (row.status === "shipped") {
      return { intent, id, ok: false, message: `${row.orderName} is already fulfilled.` };
    }
    const trackingNumber = String(form.get("trackingNumber") ?? "").trim();
    const company = String(form.get("company") ?? "").trim().slice(0, 64);
    const rawUrl = String(form.get("url") ?? "").trim();
    const notify = ["true", "on", "1"].includes(String(form.get("notify") ?? "true"));
    if (!TRACKING_RE.test(trackingNumber)) {
      return { intent, id, ok: false, message: "Enter the carrier's tracking number (4-64 letters or digits)." };
    }
    let url: string | undefined;
    if (rawUrl) {
      try {
        const u = new URL(rawUrl);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("bad protocol");
        url = u.toString().slice(0, 500);
      } catch {
        return { intent, id, ok: false, message: "The tracking link must be a full web address starting with https://." };
      }
    }
    try {
      await fulfillWithTracking(
        admin.graphql as unknown as AdminGraphql,
        row.shopifyOrderId,
        { number: trackingNumber, company: company || undefined, url },
        notify,
      );
    } catch (e) {
      console.error(`Orders: fulfillment failed for ${row.orderName} (${shop})`, e);
      return { intent, id, ok: false, message: friendly(e, "Shopify didn't accept the fulfillment. Try again.") };
    }
    await db.supplierOrder.updateMany({
      where: { id, shop },
      data: { status: "shipped", trackingNumber, trackingCompany: company || null, error: null },
    });
    return {
      intent,
      id,
      ok: true,
      message: notify
        ? `${row.orderName} fulfilled. The customer has their tracking link.`
        : `${row.orderName} fulfilled in Shopify.`,
    };
  }

  // -- retry ---------------------------------------------------------------
  const stale = isStalePlacing(row);
  if (row.status !== "failed" && !stale) {
    return { intent, id, ok: false, message: `${row.orderName} isn't marked as failed.` };
  }
  await db.supplierOrder.updateMany({
    where: { id, shop, status: row.status, updatedAt: row.updatedAt },
    data: { status: "pending", error: null },
  });
  return { intent, id, ok: true, message: `${row.orderName} is back in Pending, ready to place again.` };
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

type Tracker = (key: string, state: string, data: OrdersActionData | undefined) => void;

const fetcherKey = (id: string, intent: OrderIntent) => `orders:${intent}:${id}`;

/** Observes one keyed fetcher and reports its state to the page. */
function FetcherWatch({ fetcherKey: key, onChange }: { fetcherKey: string; onChange: Tracker }) {
  const fetcher = useFetcher<OrdersActionData>({ key });
  useEffect(() => {
    onChange(key, fetcher.state, fetcher.data);
  }, [key, fetcher.state, fetcher.data, onChange]);
  return null;
}

export default function OrdersPage() {
  const data = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const submit = useSubmit();

  const [pending, setPending] = useState<Record<string, OrderIntent>>({});
  const [notices, setNotices] = useState<Record<string, OrderNotice>>({});
  const [manual, setManual] = useState<Record<string, ManualPurchaseLine[]>>({});
  const [watching, setWatching] = useState<string[]>([]);
  const sawBusy = useRef<Set<string>>(new Set());

  const run = useCallback(
    (id: string, intent: OrderIntent, fields: Record<string, string> = {}) => {
      const key = fetcherKey(id, intent);
      setPending((p) => ({ ...p, [id]: intent }));
      setNotices((n) => {
        if (!n[id]) return n;
        const { [id]: _drop, ...rest } = n;
        return rest;
      });
      setWatching((w) => (w.includes(key) ? w : [...w, key]));
      sawBusy.current.delete(key);
      submit({ intent, id, ...fields }, { method: "post", navigate: false, fetcherKey: key });
    },
    [submit],
  );

  const onFetcher = useCallback<Tracker>(
    (key, state, result) => {
      if (state !== "idle") {
        sawBusy.current.add(key);
        return;
      }
      // Idle without having been busy means the submission hasn't started yet.
      if (!sawBusy.current.has(key)) return;
      sawBusy.current.delete(key);
      const [, , id] = key.split(":");
      setPending((p) => {
        const { [id]: _drop, ...rest } = p;
        return rest;
      });
      setWatching((w) => w.filter((k) => k !== key));
      if (!result) return;
      if (result.manual?.length) {
        setManual((m) => ({ ...m, [id]: result.manual as ManualPurchaseLine[] }));
      }
      shopify.toast.show(result.message, { isError: !result.ok, duration: result.ok ? 4000 : 6000 });
      // Keep a persistent note on the card for failures and for anything worth rereading.
      if (!result.ok || result.intent === "refresh" || result.manual?.length) {
        setNotices((n) => ({
          ...n,
          [id]: { tone: result.ok ? (result.intent === "refresh" ? "neutral" : "success") : "critical", message: result.message },
        }));
      }
    },
    [shopify],
  );

  const onDismissNotice = useCallback((id: string) => {
    setNotices((n) => {
      const { [id]: _drop, ...rest } = n;
      return rest;
    });
  }, []);

  return (
    <>
      {watching.map((key) => (
        <FetcherWatch key={key} fetcherKey={key} onChange={onFetcher} />
      ))}
      <OrdersView
        orders={data.orders}
        aliexpressConnected={data.aliexpressConnected}
        autoOrderLocked={data.autoOrderLocked}
        billingHref={data.billingHref}
        currency={data.currency}
        now={data.now}
        pending={pending}
        notices={notices}
        manualPurchases={manual}
        onPlace={(id) => run(id, "place")}
        onMarkPlaced={(id, ids) => run(id, "markPlaced", { supplierOrderIds: ids })}
        onRefresh={(id) => run(id, "refresh")}
        onRetry={(id) => run(id, "retry")}
        onFulfill={(id, t: TrackingInput) =>
          run(id, "fulfill", {
            trackingNumber: t.trackingNumber,
            company: t.company,
            url: t.url,
            notify: t.notify ? "true" : "false",
          })
        }
        onDismissNotice={onDismissNotice}
      />
    </>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
