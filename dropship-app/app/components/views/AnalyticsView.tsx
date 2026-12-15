import type { ReactNode } from "react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import {
  AnimatedNumber,
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  ProductThumb,
  SourceBadge,
  Tabs,
} from "../ui";
import { AreaChart } from "../features/charts/AreaChart";
import { BarList } from "../features/charts/BarList";
import { FunnelChart } from "../features/charts/FunnelChart";
import { Sparkline } from "../features/charts/Sparkline";
import {
  formatCount,
  formatDayKey,
  formatDuration,
  formatMoney,
  formatPercent,
} from "../features/charts/chartUtils";
import "../../styles/features/analytics.css";

// ---------------------------------------------------------------------------
// Data contract (plain, serialisable: produced by routes/app.analytics.tsx)
// ---------------------------------------------------------------------------

export type RangeDays = 7 | 30 | 90;
export const RANGE_OPTIONS: RangeDays[] = [7, 30, 90];

export type AnalyticsSource = "aliexpress" | "alibaba" | "temu" | "other";

/** A metric for the selected period and the equal-length period before it. */
export interface MetricPair {
  current: number;
  /** null when there was no activity in the previous period to compare with. */
  previous: number | null;
}

export interface NullableMetricPair {
  current: number | null;
  previous: number | null;
}

export interface DailyPoint {
  /** "YYYY-MM-DD" in the shop's timezone. */
  date: string;
  orders: number;
  revenue: number;
  profit: number;
}

export interface SupplierBreakdown {
  source: AnalyticsSource;
  orders: number;
  units: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface TopProduct {
  key: string;
  /** ImportedProduct id, when the product is still in the import list. */
  productId: string | null;
  title: string;
  image: string | null;
  source: AnalyticsSource;
  units: number;
  revenue: number;
  profit: number;
  /** Profit per bucket across the range, oldest first. */
  trend: number[];
}

export interface AnalyticsData {
  range: RangeDays;
  currency: string;
  timezone: string;
  /** Whether the shop has ever recorded a supplier order. */
  hasAnyOrders: boolean;
  totals: {
    revenue: MetricPair;
    cost: MetricPair;
    profit: MetricPair;
    /** Gross margin in percent (0-100); null when there was no revenue. */
    margin: NullableMetricPair;
    orders: MetricPair;
    /** Average hours from order to tracking; null when nothing shipped. */
    avgShipHours: NullableMetricPair;
    shippedCount: number;
  };
  daily: DailyPoint[];
  suppliers: SupplierBreakdown[];
  topProducts: TopProduct[];
  /** Days per sparkline bucket in topProducts[].trend. */
  trendBucketDays: number;
  funnel: { received: number; placed: number; shipped: number; failed: number };
  coverage: {
    lines: number;
    pricedLines: number;
    otherCurrencyLines: number;
    otherCurrencies: string[];
  };
}

export interface AnalyticsViewProps {
  data: AnalyticsData;
  onRangeChange: (range: RangeDays) => void;
  /** True while a new range is loading: the frame stays, dimmed. */
  pending?: boolean;
  importHref?: string;
  ordersHref?: string;
  productHref?: (productId: string) => string;
}

const SOURCE_LABEL: Record<AnalyticsSource, string> = {
  aliexpress: "AliExpress",
  alibaba: "Alibaba",
  temu: "Temu",
  other: "Other suppliers",
};

const SOURCE_DOT: Record<AnalyticsSource, string> = {
  aliexpress: "var(--df-src-aliexpress)",
  alibaba: "var(--df-src-alibaba)",
  temu: "var(--df-src-temu)",
  other: "var(--df-src-other)",
};

// ---------------------------------------------------------------------------
// Deltas
// ---------------------------------------------------------------------------

type DeltaKind = "percent-change" | "points" | "hours";

function Delta({
  current,
  previous,
  kind,
  goodWhen,
  periodLabel,
}: {
  current: number | null;
  previous: number | null;
  kind: DeltaKind;
  goodWhen: "up" | "down";
  periodLabel: string;
}) {
  if (current === null || previous === null) {
    return <span className="df-delta df-delta--neutral">No prior period to compare</span>;
  }
  let change: number;
  let text: string;
  if (kind === "percent-change") {
    if (previous === 0) {
      if (current === 0) return <span className="df-delta df-delta--neutral">Flat vs the {periodLabel}</span>;
      return <span className="df-delta df-delta--neutral">New since the {periodLabel}</span>;
    }
    change = ((current - previous) / Math.abs(previous)) * 100;
    text = `${Math.abs(change) >= 100 ? Math.abs(change).toFixed(0) : Math.abs(change).toFixed(1)}%`;
  } else if (kind === "points") {
    change = current - previous;
    text = `${Math.abs(change).toFixed(1)} pts`;
  } else {
    change = current - previous;
    text = formatDuration(Math.abs(change));
  }
  const flat = kind === "hours" ? Math.abs(change) < 1 : Math.abs(change) < 0.05;
  if (flat) return <span className="df-delta df-delta--neutral">Flat vs the {periodLabel}</span>;
  const up = change > 0;
  const good = goodWhen === "up" ? up : !up;
  const verb = kind === "hours" ? (up ? "slower" : "faster") : up ? "up" : "down";
  return (
    <span className={`df-delta ${good ? "df-delta--good" : "df-delta--bad"}`}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={up ? "" : "df-delta__down"}>
        <path d="M6 9.5V2.5M2.8 5.6 6 2.4l3.2 3.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>
        {text} {verb}
      </span>
      <span className="df-delta__period">vs the {periodLabel}</span>
    </span>
  );
}

const listVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04 } },
};
const itemVariants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 380, damping: 32, mass: 0.8 } },
};
const fadeVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.2 } },
};

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function StatTile({
  label,
  caption,
  children,
  delta,
  emphasis,
}: {
  label: string;
  caption?: string;
  children: ReactNode;
  delta: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <GlassCard padding="md" className={`df-analytics-stat${emphasis ? " df-analytics-stat--emphasis" : ""}`}>
      <div className="df-analytics-stat__label">{label}</div>
      <div className="df-analytics-stat__value">{children}</div>
      <div className="df-analytics-stat__delta">{delta}</div>
      {caption ? <div className="df-analytics-stat__caption">{caption}</div> : null}
    </GlassCard>
  );
}

function CardHeader({ title, subtitle, aside }: { title: string; subtitle?: string; aside?: ReactNode }) {
  return (
    <div className="df-analytics-card__head">
      <div>
        <h2 className="df-analytics-card__title">{title}</h2>
        {subtitle ? <p className="df-analytics-card__subtitle">{subtitle}</p> : null}
      </div>
      {aside ? <div className="df-analytics-card__aside">{aside}</div> : null}
    </div>
  );
}

function InlineEmpty({ title, body }: { title: string; body: string }) {
  return (
    <div className="df-analytics-inline-empty">
      <svg width="56" height="40" viewBox="0 0 56 40" aria-hidden>
        <path d="M4 34C12 34 14 22 22 22S32 28 38 18 48 8 52 8" fill="none" stroke="var(--df-hairline-strong)" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5" />
        <circle cx="52" cy="8" r="4" fill="var(--df-fill-quaternary)" />
        <line x1="4" x2="52" y1="36" y2="36" stroke="var(--df-hairline)" />
      </svg>
      <div>
        <div className="df-analytics-inline-empty__title">{title}</div>
        <p className="df-analytics-inline-empty__body">{body}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function AnalyticsView({
  data,
  onRangeChange,
  pending = false,
  importHref = "/app/import",
  ordersHref = "/app/orders",
  productHref = (id) => `/app/import/${id}`,
}: AnalyticsViewProps) {
  const reduce = useReducedMotion();
  const { totals, currency, range } = data;
  const period = `previous ${range} days`;
  const money = (v: number) => formatMoney(v, currency);
  const lowData = totals.orders.current > 0 && totals.orders.current < 3;

  const header = (
    <PageHeader
      eyebrow="Analytics"
      title="Profit and fulfilment"
      subtitle={`Last ${range} days, compared with the ${range} days before. Days follow your store's timezone (${data.timezone}).`}
      actions={
        <Tabs
          label="Date range"
          tabs={RANGE_OPTIONS.map((r) => ({ id: String(r), label: `${r} days` }))}
          value={String(range)}
          onChange={(id: string) => {
            const n = Number(id);
            if (n === 7 || n === 30 || n === 90) onRangeChange(n);
          }}
        />
      }
    />
  );

  if (!data.hasAnyOrders) {
    return (
      <MotionPage>
        {header}
        <EmptyState
          art="orders"
          title="No supplier orders yet"
          body="Analytics fills in when customers buy products you imported. Push a product to your store and its orders will show revenue, supplier cost and profit here."
          action={
            <Button variant="primary" href={importHref} icon={<Icon name="import" />}>
              Import a product
            </Button>
          }
        />
      </MotionPage>
    );
  }

  const { coverage } = data;
  const unpriced = coverage.lines - coverage.pricedLines - coverage.otherCurrencyLines;
  const supplierItems = data.suppliers.map((s) => ({
    id: s.source,
    label: SOURCE_LABEL[s.source],
    sublabel: `${formatCount(s.orders)} ${s.orders === 1 ? "order" : "orders"} · ${formatCount(s.units)} units`,
    dot: SOURCE_DOT[s.source],
    value: s.profit,
    tooltip: [
      { key: "var(--df-chart-1)", label: "Gross profit", value: money(s.profit), strong: true },
      { label: "Revenue", value: money(s.revenue) },
      { label: "Supplier cost", value: money(s.cost) },
      { label: "Margin", value: s.revenue > 0 ? formatPercent((s.profit / s.revenue) * 100) : "-" },
    ],
  }));
  const maxTopProfit = Math.max(0, ...data.topProducts.map((p) => p.profit));

  return (
    <MotionPage>
      {header}

      {coverage.pricedLines < coverage.lines ? (
        <div className="df-analytics-note" role="note">
          <Icon name="info" />
          <span>
            {unpriced > 0
              ? `${formatCount(unpriced)} of ${formatCount(coverage.lines)} order lines have no matching variant in your import list, so their revenue and cost are left out. `
              : ""}
            {coverage.otherCurrencyLines > 0
              ? `${formatCount(coverage.otherCurrencyLines)} lines priced in ${coverage.otherCurrencies.join(", ")} are left out because totals are shown in ${currency}.`
              : ""}
          </span>
        </div>
      ) : null}

      <motion.div
        className="df-analytics"
        animate={{ opacity: pending ? 0.55 : 1 }}
        transition={{ duration: reduce ? 0 : 0.2 }}
        aria-busy={pending}
      >
        <motion.div className="df-analytics-stats" variants={listVariants} initial="hidden" animate="show">
          <motion.div variants={reduce ? fadeVariants : itemVariants}>
            <StatTile
              label="Revenue"
              caption="Estimate: selling price × quantity"
              delta={<Delta current={totals.revenue.current} previous={totals.revenue.previous} kind="percent-change" goodWhen="up" periodLabel={period} />}
            >
              <AnimatedNumber value={totals.revenue.current} format="currency" currency={currency} />
            </StatTile>
          </motion.div>
          <motion.div variants={reduce ? fadeVariants : itemVariants}>
            <StatTile
              label="Supplier cost"
              caption="What you paid suppliers"
              delta={<Delta current={totals.cost.current} previous={totals.cost.previous} kind="percent-change" goodWhen="down" periodLabel={period} />}
            >
              <AnimatedNumber value={totals.cost.current} format="currency" currency={currency} />
            </StatTile>
          </motion.div>
          <motion.div variants={reduce ? fadeVariants : itemVariants}>
            <StatTile
              label="Gross profit"
              emphasis
              delta={<Delta current={totals.profit.current} previous={totals.profit.previous} kind="percent-change" goodWhen="up" periodLabel={period} />}
            >
              <AnimatedNumber value={totals.profit.current} format="currency" currency={currency} />
            </StatTile>
          </motion.div>
          <motion.div variants={reduce ? fadeVariants : itemVariants}>
            <StatTile
              label="Margin"
              caption="Gross profit ÷ revenue"
              delta={<Delta current={totals.margin.current} previous={totals.margin.previous} kind="points" goodWhen="up" periodLabel={period} />}
            >
              {totals.margin.current === null ? (
                <span className="df-analytics-stat__na">-</span>
              ) : (
                <AnimatedNumber value={totals.margin.current / 100} format="percent" />
              )}
            </StatTile>
          </motion.div>
        </motion.div>

        <div className="df-analytics-grid">
          <GlassCard padding="lg" className="df-analytics-card df-analytics-card--wide">
            <CardHeader
              title="Orders per day"
              subtitle={lowData ? "A few more orders and the trend will start to say something." : `Supplier orders received in the last ${range} days`}
              aside={
                <div className="df-analytics-card__metric">
                  <span className="df-analytics-card__metric-value">
                    <AnimatedNumber value={totals.orders.current} format="number" />
                  </span>
                  <Delta current={totals.orders.current} previous={totals.orders.previous} kind="percent-change" goodWhen="up" periodLabel={period} />
                </div>
              }
            />
            <AreaChart
              data={data.daily.map((d) => ({
                key: d.date,
                value: d.orders,
                extra: [
                  { label: "Revenue", value: money(d.revenue) },
                  { label: "Profit", value: money(d.profit) },
                ],
              }))}
              seriesLabel="Orders"
              formatValue={(v) => formatCount(v)}
              formatAxis={(v) => formatCount(v, true)}
              integer
              height={252}
              emptyLabel={`No orders in the last ${range} days`}
              ariaLabel={`Orders per day over the last ${range} days, ${formatCount(totals.orders.current)} in total. Use the arrow keys to move between days.`}
            />
            <details className="df-analytics-table">
              <summary>View as table</summary>
              <div className="df-analytics-table__scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Day</th>
                      <th scope="col">Orders</th>
                      <th scope="col">Revenue</th>
                      <th scope="col">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.daily].reverse().map((d) => (
                      <tr key={d.date}>
                        <th scope="row">{formatDayKey(d.date, true)}</th>
                        <td>{formatCount(d.orders)}</td>
                        <td>{money(d.revenue)}</td>
                        <td>{money(d.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </GlassCard>

          <GlassCard padding="lg" className="df-analytics-card">
            <CardHeader title="Fulfilment" subtitle="How far this period's orders have travelled" />
            {data.funnel.received === 0 ? (
              <InlineEmpty title="Nothing to fulfil" body={`No orders arrived in the last ${range} days.`} />
            ) : (
              <FunnelChart
                ariaLabel="Fulfilment funnel"
                stages={[
                  { id: "received", label: "Received", value: data.funnel.received },
                  { id: "placed", label: "Placed with supplier", value: data.funnel.placed },
                  { id: "shipped", label: "Shipped with tracking", value: data.funnel.shipped },
                ]}
              />
            )}
            <div className="df-analytics-ship">
              <div>
                <div className="df-analytics-stat__label">Average time to ship</div>
                <div className="df-analytics-ship__value">
                  {totals.avgShipHours.current === null ? "-" : formatDuration(totals.avgShipHours.current)}
                </div>
                <div className="df-analytics-stat__caption">
                  {totals.shippedCount > 0
                    ? `Order received to tracking added, ${formatCount(totals.shippedCount)} shipped`
                    : "Shows once an order has tracking"}
                </div>
              </div>
              <Delta current={totals.avgShipHours.current} previous={totals.avgShipHours.previous} kind="hours" goodWhen="down" periodLabel={period} />
            </div>
            {data.funnel.failed > 0 ? (
              <Link to={`${ordersHref}?status=failed`} className="df-analytics-failed">
                <Badge tone="critical">
                  {formatCount(data.funnel.failed)} failed
                </Badge>
                <span>Needs attention in Orders</span>
                <Icon name="arrow-right" />
              </Link>
            ) : null}
          </GlassCard>

          <GlassCard padding="lg" className="df-analytics-card">
            <CardHeader title="Profit by supplier" subtitle="Gross profit, largest first" />
            {supplierItems.length === 0 ? (
              <InlineEmpty title="No priced orders" body="Profit per supplier appears once orders match products in your import list." />
            ) : (
              <BarList items={supplierItems} formatValue={money} ariaLabel="Gross profit by supplier" />
            )}
          </GlassCard>

          <GlassCard padding="lg" className="df-analytics-card df-analytics-card--wide-2">
            <CardHeader
              title="Top products"
              subtitle={`Ranked by gross profit. Trend in ${data.trendBucketDays === 1 ? "daily" : `${data.trendBucketDays}-day`} steps.`}
            />
            {data.topProducts.length === 0 ? (
              <InlineEmpty title="No product sales yet" body={`Products that sell in the last ${range} days are ranked here by profit.`} />
            ) : (
              <motion.ol className="df-analytics-top" variants={listVariants} initial="hidden" animate="show" key={data.range}>
                {data.topProducts.map((p, i) => {
                  const margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : null;
                  const share = maxTopProfit > 0 ? Math.max(0, p.profit) / maxTopProfit : 0;
                  const body = (
                    <>
                      <span className="df-analytics-top__rank" aria-hidden>
                        {i + 1}
                      </span>
                      <ProductThumb src={p.image} alt="" size={44} />
                      <span className="df-analytics-top__main">
                        <span className="df-analytics-top__title">{p.title}</span>
                        <span className="df-analytics-top__meta">
                          <SourceBadge source={p.source} />
                          <span>
                            {formatCount(p.units)} sold · {money(p.revenue)} revenue
                          </span>
                        </span>
                        <span className="df-analytics-top__share" aria-hidden>
                          <span style={{ transform: `scaleX(${share})` }} />
                        </span>
                      </span>
                      <Sparkline
                        values={p.trend}
                        ariaLabel={`Profit trend for ${p.title}`}
                      />
                      <span className="df-analytics-top__figures">
                        <span className={`df-analytics-top__profit${p.profit < 0 ? " is-negative" : ""}`}>
                          {money(p.profit)}
                        </span>
                        <span className="df-analytics-top__margin">
                          {margin === null ? "No revenue" : `${formatPercent(margin)} margin`}
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <motion.li key={p.key} variants={reduce ? fadeVariants : itemVariants}>
                      {p.productId ? (
                        <Link to={productHref(p.productId)} className="df-analytics-top__row" aria-label={`${i + 1}. ${p.title}, ${money(p.profit)} profit`}>
                          {body}
                        </Link>
                      ) : (
                        <div className="df-analytics-top__row">{body}</div>
                      )}
                    </motion.li>
                  );
                })}
              </motion.ol>
            )}
          </GlassCard>
        </div>
      </motion.div>
    </MotionPage>
  );
}

// ---------------------------------------------------------------------------
// Preview data for /preview/Analytics (dev only). Illustrative numbers.
// ---------------------------------------------------------------------------

const previewDaily: DailyPoint[] = Array.from({ length: 30 }, (_, i) => {
  const orders = 6 + Math.round(4 * Math.sin(i / 3) + i / 4);
  const revenue = Math.round(orders * 38.5 * 100) / 100;
  const profit = Math.round(revenue * 0.41 * 100) / 100;
  const d = new Date(Date.UTC(2026, 10, 15 + i));
  return { date: d.toISOString().slice(0, 10), orders, revenue, profit };
});
const sum = (k: "orders" | "revenue" | "profit") => previewDaily.reduce((a, p) => a + p[k], 0);

export const previewProps: AnalyticsViewProps = {
  data: {
    range: 30,
    currency: "USD",
    timezone: "America/New_York",
    hasAnyOrders: true,
    totals: {
      revenue: { current: sum("revenue"), previous: sum("revenue") * 0.86 },
      cost: { current: sum("revenue") - sum("profit"), previous: (sum("revenue") - sum("profit")) * 0.88 },
      profit: { current: sum("profit"), previous: sum("profit") * 0.81 },
      margin: { current: 41, previous: 39.2 },
      orders: { current: sum("orders"), previous: Math.round(sum("orders") * 0.9) },
      avgShipHours: { current: 31, previous: 36 },
      shippedCount: 214,
    },
    daily: previewDaily,
    suppliers: [
      { source: "aliexpress", orders: 168, units: 231, revenue: 6480, cost: 3790, profit: 2690 },
      { source: "alibaba", orders: 41, units: 96, revenue: 2210, cost: 1360, profit: 850 },
      { source: "temu", orders: 27, units: 33, revenue: 890, cost: 560, profit: 330 },
    ],
    topProducts: [
      { key: "p1", productId: null, title: "Rolltop Laptop Backpack 20L", image: "/mock/backpack-sage.svg", source: "aliexpress", units: 62, revenue: 4278, profit: 1830, trend: [120, 180, 210, 260, 300, 340] },
      { key: "p2", productId: null, title: "Ceramic Pour-Over Mug, 350 ml", image: "/mock/mug.svg", source: "aliexpress", units: 88, revenue: 1932, profit: 820, trend: [90, 110, 100, 140, 150, 170] },
      { key: "p3", productId: null, title: "Minimal Arc Desk Lamp", image: "/mock/lamp.svg", source: "alibaba", units: 31, revenue: 1519, profit: 610, trend: [60, 70, 110, 90, 120, 130] },
      { key: "p4", productId: null, title: "Insulated Steel Bottle, 750 ml", image: "/mock/bottle.svg", source: "temu", units: 40, revenue: 880, profit: 310, trend: [40, 60, 50, 70, 50, 80] },
    ],
    trendBucketDays: 5,
    funnel: { received: 236, placed: 228, shipped: 214, failed: 3 },
    coverage: { lines: 360, pricedLines: 352, otherCurrencyLines: 0, otherCurrencies: [] },
  },
  onRangeChange: () => {},
  importHref: "/app/import",
  ordersHref: "/app/orders",
};
