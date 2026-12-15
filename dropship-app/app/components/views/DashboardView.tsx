import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Icon,
  MotionPage,
  ProductThumb,
  Skeleton,
  SourceBadge,
  Stagger,
  StaggerItem,
  Stat,
  TextField,
  cx,
  formatMoney,
  formatNumber,
  formatRelative,
  gentleSpring,
  spring,
  staggerItemVariants,
  type IconName,
} from "../ui";
import type { ActivityItem, ActivityKind, DashboardData, SetupStep, SourceName } from "./types";
import { mockDashboard, mockDashboardEmpty } from "./mocks";
import { PLANS, type PlanDefinition } from "../../lib/billing";
import "../../styles/features/dashboard.css";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

/** Products per supplier, split into live (pushed) and still in the import list. */
export interface SupplierMixItem {
  source: SourceName;
  pushed: number;
  drafts: number;
}

export interface DashboardViewData extends DashboardData {
  /** Estimated profit across pending and placed orders. */
  openProfit?: number;
  supplierMix?: SupplierMixItem[];
  aliexpressConnected?: boolean;
}

export interface QuickImportState {
  submitting: boolean;
  error: string | null;
  /** The link the last failed attempt used, so the field keeps it. */
  lastUrl?: string;
}

/** The shop's plan and this month's import usage, for the plan-usage card. */
export interface DashboardPlan {
  /** Plan name as shown to the merchant, e.g. "Starter" or "Pro". */
  name: string;
  /** Imports used this calendar month. */
  importsUsed: number;
  /** Monthly import allowance; null means unlimited. */
  importsLimit: number | null;
  /** Where "Upgrade" goes (usually /app/billing). */
  upgradeHref: string;
  /**
   * A paid feature the merchant just reached for (e.g. "Auto-order on
   * AliExpress"). When set, the card shows it locked with an upgrade link,
   * whatever the usage.
   */
  lockedFeature?: string;
}

export interface DashboardViewProps {
  data: DashboardViewData;
  quickImport?: QuickImportState;
  onQuickImport?: (url: string) => void;
  /** Optional: renders the plan-usage card. Nothing is shown when absent. */
  plan?: DashboardPlan;
}

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

const SOURCE_ORDER: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];
const SOURCE_TITLE: Record<SourceName, string> = {
  aliexpress: "AliExpress",
  alibaba: "Alibaba",
  temu: "Temu",
  other: "Other stores",
};

const KIND_ICON: Record<ActivityKind, IconName> = {
  import: "import",
  push: "store",
  order: "cart",
  placed: "box",
  shipped: "truck",
  sync: "refresh",
  error: "alert",
};

const KIND_LABEL: Record<ActivityKind, string> = {
  import: "Imported",
  push: "Pushed",
  order: "New order",
  placed: "Placed",
  shipped: "Shipped",
  sync: "Supplier update",
  error: "Needs attention",
};

function plural(n: number, one: string, many: string) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** Recognise the supplier from a pasted link, client side, for the field badge. */
function sourceFromLink(value: string): SourceName | null {
  const v = value.trim();
  if (!/^https?:\/\//i.test(v)) return null;
  let host = "";
  try {
    host = new URL(v).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (/(^|\.)aliexpress\.[a-z.]+$/.test(host)) return "aliexpress";
  if (/(^|\.)alibaba\.com$/.test(host)) return "alibaba";
  if (/(^|\.)temu\.com$/.test(host)) return "temu";
  return "other";
}

function greetingFor(hour: number) {
  if (hour < 5) return "Working late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** Time-of-day greeting. Starts neutral so server and client markup match. */
function useGreeting() {
  const [greeting, setGreeting] = useState("Welcome back");
  useEffect(() => {
    setGreeting(greetingFor(new Date().getHours()));
  }, []);
  return greeting;
}

function heroSummary(data: DashboardViewData): string {
  const { stats, ordersByStatus } = data;
  const parts: string[] = [];
  if (ordersByStatus.pending > 0) {
    parts.push(
      `${plural(ordersByStatus.pending, "order is", "orders are")} waiting to be placed with suppliers.`,
    );
  }
  if (ordersByStatus.failed > 0) {
    parts.push(`${plural(ordersByStatus.failed, "order needs", "orders need")} your attention.`);
  }
  if (stats.importedCount > 0) {
    parts.push(`${plural(stats.importedCount, "product is", "products are")} ready to review in your import list.`);
  }
  if (parts.length > 0) return parts.slice(0, 2).join(" ");
  if (stats.pushedCount === 0) {
    return "Paste a product link from AliExpress, Alibaba or Temu to start your catalogue.";
  }
  return "Everything is up to date. Import something new whenever you are ready.";
}

function deriveMix(data: DashboardViewData): SupplierMixItem[] {
  if (data.supplierMix) return data.supplierMix;
  // Older loaders (and the preview mocks) don't send a mix: approximate it from
  // the recent imports so the chart still tells the right story.
  const map = new Map<SourceName, SupplierMixItem>();
  for (const p of data.recentImports) {
    const item = map.get(p.source) ?? { source: p.source, pushed: 0, drafts: 0 };
    if (p.status === "pushed") item.pushed += 1;
    else item.drafts += 1;
    map.set(p.source, item);
  }
  return Array.from(map.values());
}

// ---------------------------------------------------------------------------
// Hero with quick import
// ---------------------------------------------------------------------------

function QuickImportForm({
  state,
  onSubmit,
}: {
  state: QuickImportState;
  onSubmit?: (url: string) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [url, setUrl] = useState(state.lastUrl ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  const detected = sourceFromLink(url);
  const statusId = useId();

  useEffect(() => {
    if (state.lastUrl) setUrl(state.lastUrl);
  }, [state.lastUrl]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (state.submitting) return;
    const value = url.trim();
    if (!value) {
      setLocalError("Paste a product link from AliExpress, Alibaba or Temu.");
      return;
    }
    if (!/^https?:\/\//i.test(value)) {
      setLocalError("That doesn't look like a product link. Paste the full address, starting with https://");
      return;
    }
    setLocalError(null);
    onSubmit?.(value);
  };

  const error = localError ?? (state.submitting ? null : state.error);

  return (
    <form className="dfd-quick" onSubmit={submit} noValidate aria-describedby={statusId}>
      <div className="dfd-quick__row">
        <TextField
          className="dfd-quick__field"
          label="Product link"
          labelHidden
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste an AliExpress, Alibaba or Temu link"
          value={url}
          onChange={(e) => {
            setUrl(e.currentTarget.value);
            if (localError) setLocalError(null);
          }}
          prefix={<Icon name="link" size={16} />}
          suffix={
            <AnimatePresence initial={false}>
              {detected ? (
                <motion.span
                  key={detected}
                  className="dfd-quick__detected"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={spring}
                >
                  <SourceBadge source={detected} />
                </motion.span>
              ) : null}
            </AnimatePresence>
          }
          error={error ?? undefined}
          disabled={state.submitting}
          maxLength={2048}
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={state.submitting}
          iconEnd={state.submitting ? undefined : "arrow-right"}
        >
          {state.submitting ? "Importing" : "Import"}
        </Button>
      </div>
      <div id={statusId} className="dfd-quick__status" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {state.submitting ? (
            <motion.div
              key="busy"
              className="dfd-quick__busy"
              initial={{ opacity: 0, y: reduced ? 0 : 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <span className="dfd-quick__shimmer" aria-hidden="true" />
              Reading the product page and pricing every variant with your rules
            </motion.div>
          ) : (
            <motion.p
              key="hint"
              className="dfd-quick__hint"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
            >
              Works with
              <SourceBadge source="aliexpress" />
              <SourceBadge source="alibaba" />
              <SourceBadge source="temu" />
              <span className="df-subtle">and most product pages</span>
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </form>
  );
}

function Hero({
  data,
  quickImport,
  onQuickImport,
}: {
  data: DashboardViewData;
  quickImport: QuickImportState;
  onQuickImport?: (url: string) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const greeting = useGreeting();
  // The shop's own latest product images; no art when there are none yet.
  const showcase = data.recentImports.filter((p) => p.image).slice(0, 3);

  return (
    <motion.section
      className={showcase.length > 0 ? "dfd-hero" : "dfd-hero dfd-hero--plain"}
      variants={staggerItemVariants(reduced)}
      aria-labelledby="dfd-hero-title"
    >
      {showcase.length > 0 && (
        <div className={`dfd-hero__art dfd-hero__art--${showcase.length}`} aria-hidden="true">
          {showcase.map((p, i) => (
            <motion.span
              key={p.id}
              className="dfd-hero__tile"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...gentleSpring, delay: 0.08 * i, opacity: { duration: 0.5, delay: 0.08 * i } }}
            >
              <img src={p.image ?? undefined} alt="" draggable={false} loading="lazy" />
            </motion.span>
          ))}
        </div>
      )}
      <div className="dfd-hero__veil" aria-hidden="true" />
      <div className="dfd-hero__content">
        <span className="df-eyebrow">{data.shopName}</span>
        <h1 id="dfd-hero-title" className="dfd-hero__title">
          <motion.span
            key={greeting}
            className="dfd-hero__greeting"
            initial={{ opacity: 0, y: reduced ? 0 : 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring}
          >
            {greeting}.
          </motion.span>
        </h1>
        <p className="dfd-hero__summary">{heroSummary(data)}</p>
        <QuickImportForm state={quickImport} onSubmit={onQuickImport} />
      </div>
    </motion.section>
  );
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

function StatCard({
  icon,
  href,
  linkLabel,
  children,
}: {
  icon: IconName;
  href: string;
  linkLabel: string;
  children: ReactNode;
}) {
  return (
    <StaggerItem>
      <GlassCard className="dfd-stat" padding="md">
        <div className="dfd-stat__top">
          <span className="dfd-stat__icon" aria-hidden="true">
            <Icon name={icon} size={16} />
          </span>
          <Link to={href} className="dfd-stat__link" prefetch="intent" aria-label={linkLabel}>
            <Icon name="arrow-right" size={14} />
          </Link>
        </div>
        {children}
      </GlassCard>
    </StaggerItem>
  );
}

function StatRow({ data }: { data: DashboardViewData }) {
  const { stats, ordersByStatus } = data;
  const open = ordersByStatus.pending + ordersByStatus.placed;
  const hasOpenProfit = typeof data.openProfit === "number";
  const nonZero = (n: number) => (n !== 0 && Number.isFinite(n) ? n : undefined);

  return (
    <Stagger className="df-grid df-grid--4 dfd-stats" aria-label="Store at a glance">
      <StatCard icon="import" href="/app/import" linkLabel="Open the import list">
        <Stat
          label="In import list"
          value={stats.importedCount}
          hint={stats.importedCount === 0 ? "Nothing waiting for review" : "Ready to review and push"}
        />
      </StatCard>
      <StatCard icon="store" href="/app/products" linkLabel="Open products">
        <Stat
          label="Live in your store"
          value={stats.pushedCount}
          delta={nonZero(stats.deltas.pushedCount)}
          hint={stats.pushedCount === 0 ? "Push a product to go live" : "Pushed to Shopify"}
        />
      </StatCard>
      <StatCard icon="cart" href="/app/orders" linkLabel="Open orders">
        <Stat
          label="Open orders"
          value={open}
          hint={
            open === 0
              ? `${formatNumber(ordersByStatus.shipped)} shipped so far`
              : `${formatNumber(ordersByStatus.pending)} to place, ${formatNumber(ordersByStatus.placed)} awaiting tracking`
          }
        />
      </StatCard>
      <StatCard icon="sparkle" href="/app/orders" linkLabel="See orders behind this estimate">
        {hasOpenProfit ? (
          <Stat
            label="Estimated profit"
            value={data.openProfit ?? 0}
            format="currency"
            currency={stats.currency}
            hint="On pending and placed orders"
          />
        ) : (
          <Stat
            label="Profit, last 30 days"
            value={stats.profit30d}
            format="currency"
            currency={stats.currency}
            delta={nonZero(stats.deltas.profit30d)}
            hint={stats.revenue30d > 0 ? `${formatMoney(stats.revenue30d, stats.currency, { decimals: 0 })} revenue` : "No orders yet"}
          />
        )}
      </StatCard>
    </Stagger>
  );
}

// ---------------------------------------------------------------------------
// Setup checklist with progress ring
// ---------------------------------------------------------------------------

function ProgressRing({ done, total }: { done: number; total: number }) {
  const reduced = useReducedMotion() ?? false;
  const ratio = total > 0 ? done / total : 0;
  const size = 76;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const complete = total > 0 && done >= total;

  return (
    <div className={cx("dfd-ring", complete && "dfd-ring--complete")} role="img" aria-label={`${done} of ${total} steps done`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id="dfd-ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--dfd-ring-a)" />
            <stop offset="1" stopColor="var(--dfd-ring-b)" />
          </linearGradient>
        </defs>
        <circle className="dfd-ring__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <motion.circle
          className="dfd-ring__value"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          stroke="url(#dfd-ring-grad)"
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          initial={{ pathLength: reduced ? ratio : 0 }}
          animate={{ pathLength: ratio }}
          transition={reduced ? { duration: 0 } : { ...gentleSpring, delay: 0.15 }}
          style={{ opacity: ratio === 0 ? 0 : 1 }}
        />
      </svg>
      <span className="dfd-ring__label">
        {complete ? (
          <Icon name="check" size={22} />
        ) : (
          <span className="dfd-ring__count">
            <span className="dfd-ring__done df-num">{done}</span>
            <span className="dfd-ring__total df-num">/{total}</span>
          </span>
        )}
      </span>
    </div>
  );
}

function SetupCard({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length;
  const complete = steps.length > 0 && done === steps.length;
  const next = steps.find((s) => !s.done);

  return (
    <GlassCard as="section" padding="lg" className="dfd-setup" aria-labelledby="dfd-setup-title">
      <div className="dfd-setup__head">
        <ProgressRing done={done} total={steps.length} />
        <div className="df-stack" style={{ ["--df-gap" as string]: "4px" }}>
          <h2 id="dfd-setup-title" className="df-card__title">
            {complete ? "You're all set" : "Get set up"}
          </h2>
          <p className="df-caption df-muted">
            {complete
              ? "DropFlow is ready to import, price and fulfil for you."
              : `${done} of ${steps.length} done. ${next ? `Up next: ${next.title}.` : ""}`}
          </p>
        </div>
      </div>
      <Stagger as="ol" className="dfd-steps" stagger={0.05} delay={0.1}>
        {steps.map((step) => {
          const isNext = next?.id === step.id;
          return (
            <StaggerItem
              as="li"
              key={step.id}
              className={cx("dfd-step", step.done && "dfd-step--done", isNext && "dfd-step--next")}
            >
              <span className="dfd-step__check" aria-hidden="true">
                {step.done ? <Icon name="check" size={12} /> : null}
              </span>
              <div className="dfd-step__text">
                <span className="dfd-step__title">
                  {step.title}
                  <span className="df-visually-hidden">{step.done ? " (done)" : " (to do)"}</span>
                </span>
                {isNext ? <span className="dfd-step__body">{step.body}</span> : null}
              </div>
              {isNext ? (
                <Button href={step.href} size="sm" variant="outline" className="dfd-step__cta">
                  {step.cta}
                </Button>
              ) : !step.done ? (
                <Link to={step.href} className="dfd-step__link" prefetch="intent" aria-label={`${step.cta}: ${step.title}`}>
                  <Icon name="chevron-right" size={14} />
                </Link>
              ) : null}
            </StaggerItem>
          );
        })}
      </Stagger>
      {!complete ? (
        <div className="dfd-setup__finish">
          <Button href="/app/onboarding" variant="link" size="sm" iconEnd="arrow-right">
            Finish setup
          </Button>
        </div>
      ) : null}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Plan usage
// ---------------------------------------------------------------------------

/** Usage at which the card starts offering an upgrade. */
const UPSELL_AT = 0.6;
/** Usage at which the meter turns amber. */
const WARN_AT = 0.8;

function planTierFor(name: string): PlanDefinition | null {
  const n = name.trim().toLowerCase();
  return Object.values(PLANS).find((p) => n === p.name.toLowerCase() || n.startsWith(`${p.name.toLowerCase()} `)) ?? null;
}

/** The next plan up with more imports, from the real plan table. */
function nextPlanFor(name: string): PlanDefinition | null {
  const current = planTierFor(name);
  const order: PlanDefinition[] = [PLANS.starter, PLANS.pro, PLANS.scale];
  const idx = current ? order.indexOf(current) : 0;
  return order[idx + 1] ?? null;
}

function importAllowance(p: PlanDefinition): string {
  return p.importsPerMonth === null ? "unlimited imports" : `${formatNumber(p.importsPerMonth)} imports a month`;
}

function PlanCard({ plan }: { plan: DashboardPlan }) {
  const reduced = useReducedMotion() ?? false;
  const limit = plan.importsLimit;
  const used = Math.max(0, plan.importsUsed);
  const ratio = limit && limit > 0 ? Math.min(1, used / limit) : 0;
  const full = limit !== null && used >= limit;
  const tone = full ? "critical" : ratio >= WARN_AT ? "warning" : null;
  const next = nextPlanFor(plan.name);
  const showUpsell = Boolean(next) && (ratio >= UPSELL_AT || Boolean(plan.lockedFeature));
  const left = limit === null ? null : Math.max(0, limit - used);

  let note: string;
  if (limit === null) note = "Unlimited imports on your plan.";
  else if (full) note = "You've used every import this month. Your import list and store keep working, and imports reset on the 1st.";
  else if (ratio >= WARN_AT) note = `${plural(left ?? 0, "import", "imports")} left this month.`;
  else note = `${plural(left ?? 0, "import", "imports")} left this month. Resets on the 1st.`;

  return (
    <GlassCard as="section" padding="lg" className="dfd-plan" aria-labelledby="dfd-plan-title">
      <div className="dfd-plan__head">
        <div className="df-stack" style={{ ["--df-gap" as string]: "2px" }}>
          <h2 id="dfd-plan-title" className="df-card__title">
            Your plan
          </h2>
          <span className="df-small df-muted">Billed through Shopify</span>
        </div>
        <Badge>{plan.name}</Badge>
      </div>

      {limit !== null ? (
        <>
          <div className="dfd-plan__usage">
            <span>Imports this month</span>
            <span>
              <span className="dfd-plan__used df-num">{formatNumber(used)}</span>
              <span className="dfd-plan__of df-num">of {formatNumber(limit)}</span>
            </span>
          </div>
          <div
            className={cx("df-progress dfd-plan__meter", tone && `df-progress--${tone}`)}
            role="meter"
            aria-label="Imports used this month"
            aria-valuemin={0}
            aria-valuemax={limit}
            aria-valuenow={Math.min(used, limit)}
          >
            <motion.span
              className="df-progress__bar"
              initial={{ width: reduced ? `${ratio * 100}%` : "0%" }}
              animate={{ width: `${ratio * 100}%` }}
              transition={reduced ? { duration: 0 } : { ...gentleSpring, delay: 0.1 }}
            />
          </div>
        </>
      ) : null}

      <p className={cx("dfd-plan__note", tone && !full && "dfd-plan__note--warning")}>{note}</p>

      {plan.lockedFeature && next ? (
        <div className="dfd-plan__locked">
          <Icon name="key" size={14} />
          <span>
            <strong>{plan.lockedFeature}</strong> is included with {next.name}.
          </span>
        </div>
      ) : null}

      {showUpsell && next ? (
        <div className="dfd-plan__cta">
          {full ? (
            <Button href={plan.upgradeHref} variant="primary" size="md">
              Upgrade to {next.name}
            </Button>
          ) : (
            <Button href={plan.upgradeHref} variant="link" size="sm" iconEnd="arrow-right">
              {plan.lockedFeature ? `Unlock with ${next.name}` : `Get ${importAllowance(next)} with ${next.name}`}
            </Button>
          )}
        </div>
      ) : null}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Recent activity timeline
// ---------------------------------------------------------------------------

function ActivityRow({ item, now }: { item: ActivityItem; now: Date | null }) {
  const inner = (
    <>
      <span className={cx("dfd-activity__icon", `dfd-activity__icon--${item.kind}`)} aria-hidden="true">
        <Icon name={KIND_ICON[item.kind]} size={15} />
      </span>
      <div className="dfd-activity__body">
        <div className="dfd-activity__meta">
          <span className="dfd-activity__kind">{KIND_LABEL[item.kind]}</span>
          {item.source ? <SourceBadge source={item.source} /> : null}
          <time className="dfd-activity__time" dateTime={item.at} suppressHydrationWarning>
            {now ? formatRelative(item.at, now) : formatRelative(item.at)}
          </time>
        </div>
        <span className="dfd-activity__title">{item.title}</span>
        <span className="dfd-activity__detail">{item.detail}</span>
      </div>
      {item.href ? <Icon name="chevron-right" size={14} className="dfd-activity__chev" /> : null}
    </>
  );

  return (
    <StaggerItem as="li" className="dfd-activity__item">
      {item.href ? (
        <Link to={item.href} className="dfd-activity__row dfd-activity__row--link" prefetch="intent">
          {inner}
        </Link>
      ) : (
        <div className="dfd-activity__row">{inner}</div>
      )}
    </StaggerItem>
  );
}

function ActivityCard({ items }: { items: ActivityItem[] }) {
  // Relative times are refreshed every minute so the timeline never goes stale.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <GlassCard as="section" padding="lg" className="dfd-activity" aria-labelledby="dfd-activity-title">
      <div className="df-card__header">
        <div className="df-stack" style={{ ["--df-gap" as string]: "2px" }}>
          <h2 id="dfd-activity-title" className="df-card__title">
            Recent activity
          </h2>
          <span className="df-caption df-muted">Imports, pushes and orders, newest first</span>
        </div>
        <Button href="/app/orders" variant="ghost" size="sm" iconEnd="arrow-right">
          All orders
        </Button>
      </div>
      {items.length === 0 ? (
        <EmptyState
          art="import"
          title="Nothing has happened yet"
          body="Your imports, pushes and supplier orders will appear here as they happen."
          action={
            <Button href="/app/import" variant="secondary" icon="plus">
              Import a product
            </Button>
          }
        />
      ) : (
        <Stagger as="ol" className="dfd-activity__list" stagger={0.05} delay={0.05}>
          {items.map((item) => (
            <ActivityRow key={item.id} item={item} now={now} />
          ))}
        </Stagger>
      )}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Supplier mix mini chart
// ---------------------------------------------------------------------------

function SupplierMixCard({ mix }: { mix: SupplierMixItem[] }) {
  const reduced = useReducedMotion() ?? false;
  const rows = useMemo(
    () =>
      SOURCE_ORDER.map((source) => mix.find((m) => m.source === source))
        .filter((m): m is SupplierMixItem => Boolean(m) && (m!.pushed > 0 || m!.drafts > 0))
        .sort((a, b) => b.pushed + b.drafts - (a.pushed + a.drafts)),
    [mix],
  );
  const total = rows.reduce((n, r) => n + r.pushed + r.drafts, 0);
  const max = rows.reduce((n, r) => Math.max(n, r.pushed + r.drafts), 0);
  const empty = total === 0;

  // Designed placeholder: ghost bars in the supplier hues.
  const ghost: Array<{ source: SourceName; w: number }> = [
    { source: "aliexpress", w: 78 },
    { source: "alibaba", w: 46 },
    { source: "temu", w: 28 },
  ];

  return (
    <GlassCard as="section" padding="lg" className="dfd-mix" aria-labelledby="dfd-mix-title">
      <div className="df-card__header">
        <div className="df-stack" style={{ ["--df-gap" as string]: "2px" }}>
          <h2 id="dfd-mix-title" className="df-card__title">
            Supplier mix
          </h2>
          <span className="df-caption df-muted">
            {empty ? "Where your products come from" : `${plural(total, "product", "products")} across ${plural(rows.length, "supplier", "suppliers")}`}
          </span>
        </div>
      </div>

      {empty ? (
        <div className="dfd-mix__empty">
          <div className="dfd-mix__rows" aria-hidden="true">
            {ghost.map((g) => (
              <div key={g.source} className="dfd-mix__row dfd-mix__row--ghost">
                <span className="dfd-mix__label">
                  <span className={cx("dfd-mix__dot", `dfd-mix__dot--${g.source}`)} />
                  {SOURCE_TITLE[g.source]}
                </span>
                <svg className="dfd-mix__svg" viewBox="0 0 100 10" preserveAspectRatio="none">
                  <rect className="dfd-mix__track" x="0" y="0" width="100" height="10" rx="5" />
                  <rect className={cx("dfd-mix__bar", `dfd-mix__bar--${g.source}`)} x="0" y="0" width={g.w} height="10" rx="5" />
                </svg>
              </div>
            ))}
          </div>
          <p className="df-caption df-muted">Import from any supplier and your mix will show up here.</p>
        </div>
      ) : (
        <>
          <ul className="dfd-mix__rows" aria-label="Products by supplier">
            {rows.map((row, i) => {
              const sum = row.pushed + row.drafts;
              const live = max > 0 ? (row.pushed / max) * 100 : 0;
              const draft = max > 0 ? (row.drafts / max) * 100 : 0;
              const transition = reduced ? { duration: 0 } : { ...gentleSpring, delay: 0.12 + i * 0.06 };
              return (
                <li key={row.source} className="dfd-mix__row">
                  <span className="dfd-mix__label">
                    <span className={cx("dfd-mix__dot", `dfd-mix__dot--${row.source}`)} aria-hidden="true" />
                    {SOURCE_TITLE[row.source]}
                    <span className="dfd-mix__count df-num">{formatNumber(sum)}</span>
                  </span>
                  <svg
                    className="dfd-mix__svg"
                    viewBox="0 0 100 10"
                    preserveAspectRatio="none"
                    role="img"
                    aria-label={`${SOURCE_TITLE[row.source]}: ${row.pushed} live, ${row.drafts} in import list`}
                  >
                    <rect className="dfd-mix__track" x="0" y="0" width="100" height="10" rx="5" />
                    <motion.rect
                      className={cx("dfd-mix__bar dfd-mix__bar--draft", `dfd-mix__bar--${row.source}`)}
                      y="0"
                      height="10"
                      rx="5"
                      initial={{ width: reduced ? live + draft : 0 }}
                      animate={{ width: live + draft }}
                      transition={transition}
                    />
                    {row.pushed > 0 ? (
                      <motion.rect
                        className={cx("dfd-mix__bar", `dfd-mix__bar--${row.source}`)}
                        y="0"
                        height="10"
                        rx="5"
                        initial={{ width: reduced ? live : 0 }}
                        animate={{ width: live }}
                        transition={transition}
                      />
                    ) : null}
                  </svg>
                </li>
              );
            })}
          </ul>
          <div className="dfd-mix__legend" aria-hidden="true">
            <span>
              <span className="dfd-mix__key" /> Live in store
            </span>
            <span>
              <span className="dfd-mix__key dfd-mix__key--draft" /> In import list
            </span>
          </div>
        </>
      )}
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Waiting in the import list
// ---------------------------------------------------------------------------

function WaitingCard({ data }: { data: DashboardViewData }) {
  const items = data.recentImports.filter((p) => p.status === "draft").slice(0, 4);
  if (items.length === 0) return null;
  return (
    <GlassCard as="section" padding="lg" aria-labelledby="dfd-waiting-title">
      <div className="df-card__header">
        <div className="df-stack" style={{ ["--df-gap" as string]: "2px" }}>
          <h2 id="dfd-waiting-title" className="df-card__title">
            Waiting in your import list
          </h2>
          <span className="df-caption df-muted">Review prices and variants, then push to Shopify</span>
        </div>
        <Button href="/app/import" variant="ghost" size="sm" iconEnd="arrow-right">
          Import list
        </Button>
      </div>
      <Stagger as="ul" className="dfd-waiting" stagger={0.05}>
        {items.map((p) => {
          const margin = p.priceMin - p.costMin;
          return (
            <StaggerItem as="li" key={p.id}>
              <Link to={`/app/import/${encodeURIComponent(p.id)}`} className="dfd-waiting__item" prefetch="intent">
                <ProductThumb src={p.image} alt={p.title} size={56} radius={12} className="dfd-waiting__thumb" />
                <span className="dfd-waiting__text">
                  <span className="dfd-waiting__title df-truncate">{p.title}</span>
                  <span className="dfd-waiting__meta">
                    <SourceBadge source={p.source} />
                    <span className="df-num">
                      {formatMoney(p.priceMin, p.currency)}
                      {p.priceMax > p.priceMin ? ` to ${formatMoney(p.priceMax, p.currency)}` : ""}
                    </span>
                    {margin > 0 ? (
                      <Badge tone="success">+{formatMoney(margin, p.currency)} each</Badge>
                    ) : null}
                  </span>
                </span>
                <Icon name="chevron-right" size={14} className="dfd-waiting__chev" />
              </Link>
            </StaggerItem>
          );
        })}
      </Stagger>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

const IDLE: QuickImportState = { submitting: false, error: null };

export function DashboardView({ data, quickImport = IDLE, onQuickImport, plan }: DashboardViewProps) {
  const mix = deriveMix(data);
  const setupDone = data.setup.length > 0 && data.setup.every((s) => s.done);

  return (
    <MotionPage className="dfd">
      <Hero data={data} quickImport={quickImport} onQuickImport={onQuickImport} />
      <StatRow data={data} />
      <div className="df-grid df-grid--sidebar dfd-main">
        <div className="df-stack" style={{ ["--df-gap" as string]: "var(--df-space-4)" }}>
          <ActivityCard items={data.recentActivity} />
          <WaitingCard data={data} />
        </div>
        <aside className="df-stack" style={{ ["--df-gap" as string]: "var(--df-space-4)" }} aria-label="Setup, plan and suppliers">
          {setupDone ? (
            <>
              {plan ? <PlanCard plan={plan} /> : null}
              <SupplierMixCard mix={mix} />
              <SetupCard steps={data.setup} />
            </>
          ) : (
            <>
              <SetupCard steps={data.setup} />
              {plan ? <PlanCard plan={plan} /> : null}
              <SupplierMixCard mix={mix} />
            </>
          )}
        </aside>
      </div>
    </MotionPage>
  );
}

/** Shimmer layout matching the dashboard, for pending navigations. */
export function DashboardViewSkeleton() {
  return (
    <div className="df-page dfd" aria-busy="true" aria-label="Loading your dashboard">
      <div className="dfd-hero dfd-hero--skeleton">
        <div className="dfd-hero__content">
          <Skeleton width={120} height={12} />
          <Skeleton width="55%" height={44} radius={12} />
          <Skeleton width="70%" height={16} />
          <Skeleton width="100%" height={48} radius={12} />
        </div>
      </div>
      <div className="df-grid df-grid--4">
        {Array.from({ length: 4 }, (_, i) => (
          <GlassCard key={i} padding="md">
            <div className="df-stack" style={{ ["--df-gap" as string]: "10px" }}>
              <Skeleton width={32} height={32} radius={10} />
              <Skeleton width="50%" height={12} />
              <Skeleton width="60%" height={28} radius={8} />
            </div>
          </GlassCard>
        ))}
      </div>
      <div className="df-grid df-grid--sidebar">
        <GlassCard padding="lg">
          <div className="df-stack">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="df-row df-row--nowrap">
                <Skeleton width={34} height={34} radius={999} />
                <div className="df-stack" style={{ flex: 1, ["--df-gap" as string]: "6px" }}>
                  <Skeleton width="40%" height={11} />
                  <Skeleton width="80%" height={14} />
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
        <GlassCard padding="lg">
          <div className="df-stack">
            <Skeleton width={76} height={76} radius={999} />
            <Skeleton height={14} />
            <Skeleton height={14} width="80%" />
            <Skeleton height={14} width="60%" />
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

export default DashboardView;

// Preview gallery props: a busy store with a supplier mix and open-order profit.
export const previewProps: DashboardViewProps = {
  data: {
    ...mockDashboard,
    openProfit: 418.36,
    aliexpressConnected: true,
    supplierMix: [
      { source: "aliexpress", pushed: 18, drafts: 7 },
      { source: "alibaba", pushed: 6, drafts: 3 },
      { source: "temu", pushed: 3, drafts: 2 },
      { source: "other", pushed: 0, drafts: 1 },
    ],
  },
  // Example usage for the preview only.
  plan: { name: "Starter", importsUsed: 84, importsLimit: PLANS.starter.importsPerMonth, upgradeHref: "/app/billing" },
};

/** A brand-new install, for reviewing the empty states. */
export const previewPropsEmpty: DashboardViewProps = {
  data: { ...mockDashboardEmpty, openProfit: 0, supplierMix: [] },
  plan: { name: "Starter", importsUsed: 0, importsLimit: PLANS.starter.importsPerMonth, upgradeHref: "/app/billing" },
};
