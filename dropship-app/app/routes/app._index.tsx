import { useCallback, useEffect } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { ImportedProduct, SupplierOrder } from "@prisma/client";

import { authenticate } from "../shopify.server";
import db from "../db.server";
import { getSettings, rulesFrom } from "../lib/settings.server";
import { UPGRADE_HREF, canImport, getPlan, importsThisMonth } from "../lib/plan.server";
import { fetchFromUrl, saveToImportList } from "../lib/importer.server";
import { DEFAULT_RULES } from "../lib/pricing";
import { SOURCE_LABEL, detectSource } from "../lib/sources/detect";
import type { ImportVariant, SourceName, SupplierOrderLine } from "../lib/types";
import { formatMoney } from "../components/ui/format";
import {
  DashboardView,
  type DashboardPlan,
  type DashboardViewData,
  type QuickImportState,
  type SupplierMixItem,
} from "../components/views/DashboardView";
import type {
  ActivityItem,
  ImportListItem,
  OrderStatus,
  SetupStep,
} from "../components/views/types";

const DAY = 24 * 60 * 60 * 1000;
const SOURCES: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];
const ORDER_STATUSES: OrderStatus[] = ["pending", "placed", "shipped", "failed"];
const MAX_URL_LENGTH = 2048;

export const meta: MetaFunction = () => [{ title: "Home · DropFlow" }];

// ---------------------------------------------------------------------------
// Helpers (pure, server side)
// ---------------------------------------------------------------------------

function safeJson<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function asSource(value: string): SourceName {
  return (SOURCES as string[]).includes(value) ? (value as SourceName) : "other";
}

function asOrderStatus(value: string): OrderStatus {
  return (ORDER_STATUSES as string[]).includes(value) ? (value as OrderStatus) : "pending";
}

/** "northwind-goods.myshopify.com" -> "Northwind Goods" */
function prettyShopName(shop: string): string {
  const handle = shop.replace(/\.myshopify\.com$/i, "");
  return handle
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function variantKey(source: string, sourceId: string, skuId: string) {
  return `${source}\u0000${sourceId}\u0000${skuId}`;
}

/** Growth ratio between two periods; 0 when there is no base to compare to. */
function growth(current: number, previous: number): number {
  if (!Number.isFinite(previous) || previous <= 0) return 0;
  return Math.round(((current - previous) / previous) * 1000) / 1000;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function rangeOf(values: number[]) {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return { min: 0, max: 0 };
  return { min: Math.min(...finite), max: Math.max(...finite) };
}

function toImportListItem(p: ImportedProduct): ImportListItem {
  const images = safeJson<string[]>(p.imagesJson, []);
  const variants = safeJson<ImportVariant[]>(p.variantsJson, []);
  const live = variants.filter((v) => v.enabled !== false);
  const pool = live.length > 0 ? live : variants;
  const cost = rangeOf(pool.map((v) => Number(v.cost)));
  const price = rangeOf(pool.map((v) => Number(v.price)));
  return {
    id: p.id,
    source: asSource(p.source),
    sourceId: p.sourceId,
    sourceUrl: p.sourceUrl,
    title: p.title,
    image: images[0] ?? null,
    imageCount: images.length,
    variantCount: variants.length,
    currency: p.currency,
    costMin: cost.min,
    costMax: cost.max,
    priceMin: price.min,
    priceMax: price.max,
    status: p.status === "pushed" ? "pushed" : "draft",
    shopifyProductId: p.shopifyProductId,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

/**
 * Revenue and profit of an order's lines, priced with the selling price of the
 * matching pushed variant (by supplier SKU). Lines whose variant can't be found
 * are left out of revenue and profit, so the estimate never invents margin.
 */
function priceOrder(
  lines: SupplierOrderLine[],
  prices: Map<string, number>,
): { revenue: number; profit: number; cost: number; items: number } {
  let revenue = 0;
  let profit = 0;
  let cost = 0;
  let items = 0;
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(Number(line.quantity) || 0));
    const unitCost = Number(line.cost) || 0;
    items += qty;
    cost += unitCost * qty;
    const price = prices.get(variantKey(line.source, String(line.sourceId), String(line.sourceSkuId)));
    if (price !== undefined) {
      revenue += price * qty;
      profit += (price - unitCost) * qty;
    }
  }
  return { revenue, profit, cost, items };
}

function orderActivity(
  o: SupplierOrder,
  lines: SupplierOrderLine[],
  currency: string,
): ActivityItem {
  const status = asOrderStatus(o.status);
  const items = lines.reduce((n, l) => n + (Number(l.quantity) || 0), 0);
  const cost = lines.reduce((n, l) => n + (Number(l.cost) || 0) * (Number(l.quantity) || 0), 0);
  const sources = Array.from(new Set(lines.map((l) => asSource(l.source))));
  const source = sources[0];
  const from = sources.length === 1 ? ` from ${SOURCE_LABEL[sources[0]]}` : "";
  const itemsLabel = `${items} ${items === 1 ? "item" : "items"}`;
  const base = { id: `order_${o.id}_${status}`, source, href: "/app/orders" };

  switch (status) {
    case "placed":
      return {
        ...base,
        kind: "placed",
        title: `Order ${o.orderName} placed with the supplier`,
        detail: o.supplierOrderIds
          ? `Supplier order ${o.supplierOrderIds.split(",")[0]}, waiting for tracking`
          : `${itemsLabel}${from}, waiting for tracking`,
        at: o.updatedAt.toISOString(),
      };
    case "shipped":
      return {
        ...base,
        kind: "shipped",
        title: `Order ${o.orderName} shipped`,
        detail: o.trackingNumber
          ? `${o.trackingCompany ? `${o.trackingCompany} ` : ""}${o.trackingNumber}, tracking sent to customer`
          : "Tracking sent to customer",
        at: o.updatedAt.toISOString(),
      };
    case "failed":
      return {
        ...base,
        kind: "error",
        title: `Order ${o.orderName} could not be placed`,
        detail: o.error ? o.error.slice(0, 140) : "Open the order to see what the supplier said",
        at: o.updatedAt.toISOString(),
      };
    default:
      return {
        ...base,
        kind: "order",
        title: `New order ${o.orderName} needs fulfilment`,
        detail: `${itemsLabel}${from}, ${formatMoney(cost, currency)} supplier cost`,
        at: o.createdAt.toISOString(),
      };
  }
}

async function loadShopName(
  admin: Awaited<ReturnType<typeof authenticate.admin>>["admin"],
  shop: string,
): Promise<string> {
  try {
    const res = await admin.graphql(`#graphql
      query DropFlowShopName { shop { name } }`);
    const json = (await res.json()) as { data?: { shop?: { name?: string } } };
    const name = json.data?.shop?.name?.trim();
    return name || prettyShopName(shop);
  } catch {
    return prettyShopName(shop);
  }
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin, billing } = await authenticate.admin(request);
  const shop = session.shop;
  // Started first so the billing call runs alongside the dashboard queries.
  // Never rejects (a failure just hides the plan card), so it can't go unhandled.
  const planPromise: Promise<DashboardPlan | undefined> = Promise.all([getPlan(billing), importsThisMonth(shop)])
    .then(([shopPlan, importsUsed]) => ({
      name: shopPlan.name,
      importsUsed,
      importsLimit: shopPlan.importsPerMonth,
      upgradeHref: UPGRADE_HREF,
    }))
    .catch((error: unknown) => {
      console.error("Plan usage unavailable", { shop, error });
      return undefined;
    });
  const now = Date.now();
  const since30 = new Date(now - 30 * DAY);
  const since60 = new Date(now - 60 * DAY);

  const [
    settings,
    shopName,
    draftCount,
    pushedCount,
    pushedLast30,
    totalImported,
    mixGroups,
    orderGroups,
    orders,
    recentDrafts,
    recentImports,
    recentPushes,
    recentOrders,
  ] = await Promise.all([
    getSettings(shop),
    loadShopName(admin, shop),
    db.importedProduct.count({ where: { shop, status: "draft" } }),
    db.importedProduct.count({ where: { shop, status: "pushed" } }),
    db.importedProduct.count({ where: { shop, status: "pushed", updatedAt: { gte: since30 } } }),
    db.importedProduct.count({ where: { shop } }),
    db.importedProduct.groupBy({
      by: ["source", "status"],
      where: { shop },
      _count: { _all: true },
    }),
    db.supplierOrder.groupBy({
      by: ["status"],
      where: { shop },
      _count: { _all: true },
    }),
    // Open orders (for estimated profit) plus everything from the last 60 days
    // (for 30-day revenue and the comparison period).
    db.supplierOrder.findMany({
      where: {
        shop,
        OR: [{ status: { in: ["pending", "placed"] } }, { createdAt: { gte: since60 } }],
      },
      select: { id: true, status: true, linesJson: true, createdAt: true },
    }),
    db.importedProduct.findMany({
      where: { shop, status: "draft" },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    db.importedProduct.findMany({
      where: { shop },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, title: true, source: true, variantsJson: true, createdAt: true },
    }),
    db.importedProduct.findMany({
      where: { shop, status: "pushed" },
      orderBy: { updatedAt: "desc" },
      take: 6,
      select: { id: true, title: true, source: true, variantsJson: true, updatedAt: true },
    }),
    db.supplierOrder.findMany({
      where: { shop },
      orderBy: { updatedAt: "desc" },
      take: 6,
    }),
  ]);

  const currency = settings.targetCurrency || "USD";

  // --- Selling prices for every supplier SKU that appears in an order -------
  const parsedOrders = orders.map((o) => ({
    ...o,
    status: asOrderStatus(o.status),
    lines: safeJson<SupplierOrderLine[]>(o.linesJson, []),
  }));
  const referencedIds = Array.from(
    new Set(parsedOrders.flatMap((o) => o.lines.map((l) => String(l.sourceId)))),
  );
  const pricedProducts =
    referencedIds.length > 0
      ? await db.importedProduct.findMany({
          where: { shop, sourceId: { in: referencedIds } },
          select: { source: true, sourceId: true, variantsJson: true },
        })
      : [];
  const prices = new Map<string, number>();
  for (const p of pricedProducts) {
    for (const v of safeJson<ImportVariant[]>(p.variantsJson, [])) {
      const price = Number(v.price);
      if (v.sourceSkuId && Number.isFinite(price)) {
        prices.set(variantKey(p.source, p.sourceId, String(v.sourceSkuId)), price);
      }
    }
  }

  // --- Money ----------------------------------------------------------------
  let openProfit = 0;
  let revenue30 = 0;
  let profit30 = 0;
  let revenuePrev = 0;
  let profitPrev = 0;
  const seriesDays = 14;
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const seriesStart = dayStart.getTime() - (seriesDays - 1) * DAY;
  const series = Array.from({ length: seriesDays }, (_, i) => ({
    date: new Date(seriesStart + i * DAY).toISOString().slice(0, 10),
    revenue: 0,
    orders: 0,
  }));

  for (const o of parsedOrders) {
    const priced = priceOrder(o.lines, prices);
    if (o.status === "pending" || o.status === "placed") openProfit += priced.profit;
    if (o.status === "failed") continue;
    const at = o.createdAt.getTime();
    if (at >= since30.getTime()) {
      revenue30 += priced.revenue;
      profit30 += priced.profit;
    } else if (at >= since60.getTime()) {
      revenuePrev += priced.revenue;
      profitPrev += priced.profit;
    }
    const idx = Math.floor((at - seriesStart) / DAY);
    if (idx >= 0 && idx < seriesDays) {
      series[idx].revenue = round2(series[idx].revenue + priced.revenue);
      series[idx].orders += 1;
    }
  }

  const margin = revenue30 > 0 ? Math.round((profit30 / revenue30) * 1000) / 1000 : 0;
  const marginPrev = revenuePrev > 0 ? profitPrev / revenuePrev : 0;

  // --- Order and supplier counts ----------------------------------------------
  const ordersByStatus: Record<OrderStatus, number> = { pending: 0, placed: 0, shipped: 0, failed: 0 };
  for (const g of orderGroups) ordersByStatus[asOrderStatus(g.status)] += g._count._all;

  const mix = new Map<SourceName, SupplierMixItem>();
  for (const g of mixGroups) {
    const source = asSource(g.source);
    const item = mix.get(source) ?? { source, pushed: 0, drafts: 0 };
    if (g.status === "pushed") item.pushed += g._count._all;
    else item.drafts += g._count._all;
    mix.set(source, item);
  }
  const supplierMix = Array.from(mix.values()).sort(
    (a, b) => b.pushed + b.drafts - (a.pushed + a.drafts),
  );

  // --- Recent activity ---------------------------------------------------------
  const activity: ActivityItem[] = [
    ...recentImports.map((p): ActivityItem => {
      const count = safeJson<ImportVariant[]>(p.variantsJson, []).length;
      return {
        id: `import_${p.id}`,
        kind: "import",
        title: `Imported ${p.title}`,
        detail: `${count} ${count === 1 ? "variant" : "variants"} from ${SOURCE_LABEL[asSource(p.source)]}, priced with your rules`,
        at: p.createdAt.toISOString(),
        source: asSource(p.source),
        href: `/app/import/${encodeURIComponent(p.id)}`,
      };
    }),
    ...recentPushes.map((p): ActivityItem => {
      const count = safeJson<ImportVariant[]>(p.variantsJson, []).filter((v) => v.enabled !== false).length;
      return {
        id: `push_${p.id}`,
        kind: "push",
        title: `Pushed ${p.title} to your store`,
        detail: `${count} ${count === 1 ? "variant" : "variants"} live in Shopify`,
        at: p.updatedAt.toISOString(),
        source: asSource(p.source),
        href: "/app/products",
      };
    }),
    ...recentOrders.map((o) =>
      orderActivity(o, safeJson<SupplierOrderLine[]>(o.linesJson, []), currency),
    ),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);

  // --- Setup checklist ---------------------------------------------------------
  const rules = rulesFrom(settings);
  const pricingCustomised = (Object.keys(DEFAULT_RULES) as Array<keyof typeof DEFAULT_RULES>).some(
    (k) => rules[k] !== DEFAULT_RULES[k],
  );
  const setup: SetupStep[] = [
    {
      id: "connect-aliexpress",
      title: "Connect AliExpress",
      body: "Link your AliExpress account to import every variant and place orders for you.",
      done: Boolean(settings.aliexpressAccessToken),
      href: "/app/settings#aliexpress",
      cta: "Connect",
    },
    {
      id: "pricing",
      title: "Set your pricing rules",
      body: "Choose a markup and a price ending. New imports are priced automatically.",
      done: pricingCustomised,
      href: "/app/settings#pricing",
      cta: "Set pricing",
    },
    {
      id: "first-import",
      title: "Import your first product",
      body: "Paste a supplier link above, or send one from the browser extension while you browse.",
      done: totalImported > 0,
      href: "/app/settings#extension",
      cta: "Get extension",
    },
    {
      id: "push",
      title: "Push a product to your store",
      body: "Review variants and prices, then publish to Shopify in one step.",
      done: pushedCount > 0,
      href: "/app/import",
      cta: "Review import list",
    },
  ];

  const data: DashboardViewData = {
    shopName,
    stats: {
      importedCount: draftCount,
      pushedCount,
      pendingOrders: ordersByStatus.pending,
      revenue30d: round2(revenue30),
      profit30d: round2(profit30),
      margin,
      currency,
      deltas: {
        revenue30d: growth(revenue30, revenuePrev),
        profit30d: growth(profit30, profitPrev),
        margin: revenuePrev > 0 ? Math.round((margin - marginPrev) * 1000) / 1000 : 0,
        pushedCount: growth(pushedCount, pushedCount - pushedLast30),
      },
    },
    revenueSeries: series,
    recentActivity: activity,
    setup,
    recentImports: recentDrafts.map(toImportListItem),
    ordersByStatus,
    openProfit: round2(openProfit),
    supplierMix,
    aliexpressConnected: Boolean(settings.aliexpressAccessToken),
  };

  const plan = await planPromise;
  return { data, plan };
};

// ---------------------------------------------------------------------------
// Action: quick import by URL
// ---------------------------------------------------------------------------

type ActionResult = { ok: false; error: string; url: string };

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, redirect, billing } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "quick-import");
  const raw = form.get("url");
  const url = typeof raw === "string" ? raw.trim() : "";

  if (intent !== "quick-import") {
    return { ok: false, error: "That action isn't supported here.", url } satisfies ActionResult;
  }
  if (!url) {
    return { ok: false, error: "Paste a product link from AliExpress, Alibaba or Temu.", url } satisfies ActionResult;
  }
  if (url.length > MAX_URL_LENGTH) {
    return { ok: false, error: "That link is too long. Copy the product page address again.", url: "" } satisfies ActionResult;
  }

  try {
    // Validates the URL (http/https only) before anything is fetched.
    detectSource(url);
    const allowance = await canImport(shop, await getPlan(billing));
    if (!allowance.ok) {
      return { ok: false, error: allowance.message ?? "You've reached this month's import limit.", url } satisfies ActionResult;
    }
    const settings = await getSettings(shop);
    const product = await fetchFromUrl(url, settings);
    const saved = await saveToImportList(shop, product, settings);
    return redirect(`/app/import/${encodeURIComponent(saved.id)}`);
  } catch (error) {
    if (error instanceof Response) throw error;
    console.error("Quick import failed", { shop, error });
    const message =
      error instanceof Error && error.message
        ? error.message.slice(0, 240)
        : "We couldn't read that product page. Try again, or use the browser extension.";
    return { ok: false, error: message, url } satisfies ActionResult;
  }
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Dashboard() {
  const { data, plan } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  const submitting = fetcher.state !== "idle" && fetcher.formMethod?.toUpperCase() === "POST";
  const result = fetcher.data && "error" in fetcher.data ? fetcher.data : null;

  useEffect(() => {
    if (fetcher.state === "idle" && result?.error) {
      shopify.toast.show("Import didn't work", { isError: true });
    }
  }, [fetcher.state, result, shopify]);

  const onQuickImport = useCallback(
    (url: string) => {
      fetcher.submit({ intent: "quick-import", url }, { method: "POST" });
    },
    [fetcher],
  );

  const quickImport: QuickImportState = {
    submitting,
    error: submitting ? null : (result?.error ?? null),
    lastUrl: result?.url ?? "",
  };

  return <DashboardView data={data} plan={plan} quickImport={quickImport} onQuickImport={onQuickImport} />;
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
