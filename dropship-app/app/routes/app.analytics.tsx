import type { HeadersFunction, LinksFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useLocation, useNavigation, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getSettings } from "../lib/settings.server";
import type { ImportVariant, SupplierOrderLine } from "../lib/types";
import {
  AnalyticsView,
  RANGE_OPTIONS,
  type AnalyticsData,
  type AnalyticsSource,
  type DailyPoint,
  type RangeDays,
  type SupplierBreakdown,
  type TopProduct,
} from "../components/views/AnalyticsView";
import analyticsStyles from "../styles/features/analytics.css?url";

export const links: LinksFunction = () => [{ rel: "stylesheet", href: analyticsStyles }];

// ---------------------------------------------------------------------------
// Calendar helpers. Days are bucketed in the shop's own timezone so "today"
// matches what the merchant sees in Shopify admin.
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const TOP_PRODUCTS = 5;
const SOURCES: AnalyticsSource[] = ["aliexpress", "alibaba", "temu", "other"];

function parseRange(url: URL): RangeDays {
  const n = Number(url.searchParams.get("range"));
  return (RANGE_OPTIONS as number[]).includes(n) ? (n as RangeDays) : 30;
}

function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

type AdminGraphql = (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;

async function shopTimezone(graphql: AdminGraphql): Promise<string> {
  try {
    const res = await graphql(`#graphql
      query dropflowAnalyticsShopTimezone { shop { ianaTimezone } }`);
    const json: any = await res.json();
    const tz = json?.data?.shop?.ianaTimezone;
    return isValidTimezone(tz) ? tz : "UTC";
  } catch (e) {
    console.error("Analytics: could not read shop timezone, using UTC", e);
    return "UTC";
  }
}

/** "YYYY-MM-DD" shifted by whole calendar days (no DST drift). */
function shiftKey(key: string, days: number) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    const v = JSON.parse(raw);
    return (v ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function asSource(s: string): AnalyticsSource {
  return (SOURCES as string[]).includes(s) ? (s as AnalyticsSource) : "other";
}

function validQty(q: unknown) {
  const n = Number(q);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function validMoney(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The import-list variant a supplier order line was placed for. */
function matchVariant(variants: ImportVariant[], line: SupplierOrderLine): ImportVariant | null {
  return (
    (line.sourceSkuId ? variants.find((v) => v.sourceSkuId === line.sourceSkuId) : undefined) ??
    (line.sourceSkuAttr ? variants.find((v) => v.sourceSkuAttr === line.sourceSkuAttr) : undefined) ??
    (variants.length === 1 ? variants[0] : undefined) ??
    null
  );
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

interface PeriodAcc {
  orders: number;
  revenue: number;
  cost: number;
  shipHours: number[];
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const range = parseRange(new URL(request.url));

  const [settings, timezone, anyOrder] = await Promise.all([
    getSettings(shop),
    shopTimezone(admin.graphql as AdminGraphql),
    db.supplierOrder.findFirst({ where: { shop }, select: { id: true } }),
  ]);

  // Day keys for the current window (oldest first) and the one before it.
  const keyFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dayKey = (d: Date) => keyFmt.format(d);
  const now = new Date();
  const today = dayKey(now);
  const currentKeys = Array.from({ length: range }, (_, i) => shiftKey(today, i - (range - 1)));
  const currentIndex = new Map(currentKeys.map((k, i) => [k, i]));
  const previousStart = shiftKey(today, -(2 * range - 1));
  const previousEnd = shiftKey(today, -range);

  const orders = anyOrder
    ? await db.supplierOrder.findMany({
        where: { shop, createdAt: { gte: new Date(now.getTime() - (2 * range + 2) * DAY_MS) } },
        select: { id: true, status: true, linesJson: true, createdAt: true, updatedAt: true },
        orderBy: { createdAt: "asc" },
      })
    : [];

  // Parse lines once and load only the imported products they reference.
  const parsed = orders.map((o) => {
    const lines = safeJson<SupplierOrderLine[]>(o.linesJson, []);
    return { ...o, lines: Array.isArray(lines) ? lines : [], key: dayKey(o.createdAt) };
  });
  const sourceIds = [...new Set(parsed.flatMap((o) => o.lines.map((l) => String(l.sourceId ?? ""))).filter(Boolean))];
  const products = sourceIds.length
    ? await db.importedProduct.findMany({
        where: { shop, sourceId: { in: sourceIds } },
        select: { id: true, source: true, sourceId: true, title: true, imagesJson: true, variantsJson: true, currency: true },
      })
    : [];
  const productByKey = new Map(
    products.map((p) => [
      `${p.source}:${p.sourceId}`,
      { ...p, variants: safeJson<ImportVariant[]>(p.variantsJson, []), images: safeJson<string[]>(p.imagesJson, []) },
    ]),
  );

  // Price every line: selling price of the matched variant x quantity.
  type PricedLine = {
    productKey: string;
    product: (typeof productByKey extends Map<string, infer V> ? V : never) | null;
    line: SupplierOrderLine;
    source: AnalyticsSource;
    qty: number;
    revenue: number | null;
    cost: number | null;
    currency: string | null;
  };
  const pricedOrders = parsed.map((o) => ({
    ...o,
    priced: o.lines.map((line): PricedLine => {
      const productKey = `${line.source}:${line.sourceId}`;
      const product = productByKey.get(productKey) ?? null;
      const qty = validQty(line.quantity);
      const variant = product && Array.isArray(product.variants) ? matchVariant(product.variants, line) : null;
      const price = variant ? validMoney(variant.price) : null;
      const unitCost = validMoney(line.cost) ?? (variant ? validMoney(variant.cost) : null);
      const ok = product && variant && price !== null && price > 0 && unitCost !== null && qty > 0;
      return {
        productKey,
        product,
        line,
        source: asSource(line.source),
        qty,
        revenue: ok ? price! * qty : null,
        cost: ok ? unitCost! * qty : null,
        currency: product?.currency || null,
      };
    }),
  }));

  // Report in the dominant currency among priced lines; others are counted out.
  const currencyWeight = new Map<string, number>();
  for (const o of pricedOrders)
    for (const p of o.priced)
      if (p.revenue !== null && p.currency) currencyWeight.set(p.currency, (currencyWeight.get(p.currency) ?? 0) + 1);
  const currency =
    [...currencyWeight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || settings.targetCurrency || "USD";

  const cur: PeriodAcc = { orders: 0, revenue: 0, cost: 0, shipHours: [] };
  const prev: PeriodAcc = { orders: 0, revenue: 0, cost: 0, shipHours: [] };
  const daily: DailyPoint[] = currentKeys.map((date) => ({ date, orders: 0, revenue: 0, profit: 0 }));
  const suppliers = new Map<AnalyticsSource, SupplierBreakdown & { orderIds: Set<string> }>();
  const trendBucketDays = Math.ceil(range / 12);
  const trendBuckets = Math.ceil(range / trendBucketDays);
  const productAgg = new Map<string, TopProduct>();
  const funnel = { received: 0, placed: 0, shipped: 0, failed: 0 };
  const coverage = { lines: 0, pricedLines: 0, otherCurrencyLines: 0, otherCurrencies: new Set<string>() };

  for (const o of pricedOrders) {
    const idx = currentIndex.get(o.key);
    const inCurrent = idx !== undefined;
    const inPrevious = !inCurrent && o.key >= previousStart && o.key <= previousEnd;
    if (!inCurrent && !inPrevious) continue;
    const acc = inCurrent ? cur : prev;
    acc.orders += 1;
    if (o.status === "shipped") {
      const hours = (o.updatedAt.getTime() - o.createdAt.getTime()) / 3_600_000;
      if (hours >= 0) acc.shipHours.push(hours);
    }

    if (inCurrent) {
      daily[idx].orders += 1;
      funnel.received += 1;
      if (o.status === "placed" || o.status === "shipped") funnel.placed += 1;
      if (o.status === "shipped") funnel.shipped += 1;
      if (o.status === "failed") funnel.failed += 1;
    }

    for (const p of o.priced) {
      const sameCurrency = p.currency === currency;
      if (inCurrent) {
        coverage.lines += 1;
        if (p.revenue !== null && !sameCurrency && p.currency) {
          coverage.otherCurrencyLines += 1;
          coverage.otherCurrencies.add(p.currency);
        }
      }
      if (p.revenue === null || p.cost === null || !sameCurrency) continue;
      const profit = p.revenue - p.cost;
      acc.revenue += p.revenue;
      acc.cost += p.cost;
      if (!inCurrent) continue;

      coverage.pricedLines += 1;
      daily[idx].revenue += p.revenue;
      daily[idx].profit += profit;

      const s =
        suppliers.get(p.source) ??
        { source: p.source, orders: 0, units: 0, revenue: 0, cost: 0, profit: 0, orderIds: new Set<string>() };
      s.orderIds.add(o.id);
      s.orders = s.orderIds.size;
      s.units += p.qty;
      s.revenue += p.revenue;
      s.cost += p.cost;
      s.profit += profit;
      suppliers.set(p.source, s);

      const prod =
        productAgg.get(p.productKey) ??
        {
          key: p.productKey,
          productId: p.product?.id ?? null,
          title: p.product?.title || p.line.title || "Untitled product",
          image: (Array.isArray(p.product?.images) && typeof p.product.images[0] === "string" ? p.product.images[0] : null),
          source: p.source,
          units: 0,
          revenue: 0,
          profit: 0,
          trend: new Array(trendBuckets).fill(0),
        };
      prod.units += p.qty;
      prod.revenue += p.revenue;
      prod.profit += profit;
      prod.trend[Math.min(trendBuckets - 1, Math.floor(idx / trendBucketDays))] += profit;
      productAgg.set(p.productKey, prod);
    }
  }

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const hasPrev = prev.orders > 0;
  const curProfit = cur.revenue - cur.cost;
  const prevProfit = prev.revenue - prev.cost;
  const avgPrevShip = avg(prev.shipHours);

  const data: AnalyticsData = {
    range,
    currency,
    timezone,
    hasAnyOrders: !!anyOrder,
    totals: {
      revenue: { current: round2(cur.revenue), previous: hasPrev ? round2(prev.revenue) : null },
      cost: { current: round2(cur.cost), previous: hasPrev ? round2(prev.cost) : null },
      profit: { current: round2(curProfit), previous: hasPrev ? round2(prevProfit) : null },
      margin: {
        current: cur.revenue > 0 ? (curProfit / cur.revenue) * 100 : null,
        previous: prev.revenue > 0 ? (prevProfit / prev.revenue) * 100 : null,
      },
      orders: { current: cur.orders, previous: hasPrev ? prev.orders : null },
      avgShipHours: { current: avg(cur.shipHours), previous: avgPrevShip },
      shippedCount: cur.shipHours.length,
    },
    daily: daily.map((d) => ({ ...d, revenue: round2(d.revenue), profit: round2(d.profit) })),
    suppliers: [...suppliers.values()]
      .map(({ orderIds: _ids, ...s }) => ({
        ...s,
        revenue: round2(s.revenue),
        cost: round2(s.cost),
        profit: round2(s.profit),
      }))
      .sort((a, b) => b.profit - a.profit),
    topProducts: [...productAgg.values()]
      .sort((a, b) => b.profit - a.profit || b.units - a.units)
      .slice(0, TOP_PRODUCTS)
      .map((p) => ({
        ...p,
        revenue: round2(p.revenue),
        profit: round2(p.profit),
        trend: p.trend.map(round2),
      })),
    trendBucketDays,
    funnel,
    coverage: {
      lines: coverage.lines,
      pricedLines: coverage.pricedLines,
      otherCurrencyLines: coverage.otherCurrencyLines,
      otherCurrencies: [...coverage.otherCurrencies].sort(),
    },
  };
  return data;
};

export default function AnalyticsRoute() {
  const data = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const navigation = useNavigation();
  const location = useLocation();
  const pending = navigation.state === "loading" && navigation.location?.pathname === location.pathname;

  return (
    <AnalyticsView
      data={data}
      pending={pending}
      onRangeChange={(r) => {
        const next = new URLSearchParams(params);
        next.set("range", String(r));
        setParams(next, { preventScrollReset: true });
      }}
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
