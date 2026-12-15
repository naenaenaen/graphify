// Products: everything DropFlow has pushed to Shopify. Shows live Shopify
// state next to supplier cost, lets the merchant re-sync a product from its
// supplier (with an inline diff of what moved), open it in the Shopify admin,
// jump to the supplier listing, or unlink it from DropFlow.
//
// Pure presentational component: the route passes plain data plus callbacks.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  ProductThumb,
  Skeleton,
  SourceBadge,
  SOURCE_NAMES,
  Stagger,
  StaggerItem,
  Stat,
  Tabs,
  TextField,
  cx,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRelative,
  gentleSpring,
  spring,
  type BadgeTone,
} from "../ui";
import type { PushedProduct, SourceName } from "./types";
import { MOCK_NOW, mockPushedProducts } from "./mocks";
import "../../styles/features/products.css";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ShopifyProductStatus = "ACTIVE" | "DRAFT" | "ARCHIVED" | "UNLISTED";

/**
 * One pushed product. A plain PushedProduct works; the extra fields come from
 * the live Shopify lookup and the stored supplier variants.
 */
export type ProductRow = Omit<PushedProduct, "shopifyStatus"> & {
  /** Live status, or null when Shopify could not be reached. */
  shopifyStatus: ShopifyProductStatus | null;
  /** The product no longer exists in Shopify (deleted there). */
  removedInShopify?: boolean;
  /** Ratio of profit to price across enabled variants (0.58 = 58%). */
  margin?: number | null;
  /** Enabled variants the supplier reports as sold out or delisted. */
  outOfStockCount?: number;
  /** Storefront URL when the product is published to the online store. */
  onlineStoreUrl?: string | null;
};

export interface SyncCostChangeView {
  sourceSkuId: string;
  variantTitle: string;
  oldCost: number;
  newCost: number;
  oldPrice: number;
  newPrice: number;
}

export interface SyncStockChangeView {
  sourceSkuId: string;
  variantTitle: string;
  reason: "zero_stock" | "missing";
}

/** What one "Sync" run changed, shown in the inline diff panel. */
export interface ProductSyncDiff {
  currency: string;
  costChanges: SyncCostChangeView[];
  outOfStock: SyncStockChangeView[];
  backInStock: SyncStockChangeView[];
  /** Shopify received repriced variants. */
  priceUpdated: boolean;
  /** Anything was sent to Shopify. */
  pushed: boolean;
  statusChange: "unpublished" | "republished" | null;
  syncedAt: string;
}

export type ProductSyncOutcome =
  | { ok: true; diff: ProductSyncDiff }
  | { ok: false; error: string; at: string };

export type ProductFilter = "all" | "active" | "draft" | "attention";

export interface ProductsViewProps {
  products: ProductRow[];
  /** Shop currency, used when a row has none. */
  currency?: string;
  /** Rows with a sync in flight. */
  syncingIds?: string[];
  /** Rows being unlinked (hidden optimistically). */
  unlinkingIds?: string[];
  /** Latest sync outcome per product id. */
  results?: Record<string, ProductSyncOutcome | undefined>;
  onSync?: (id: string) => void;
  onUnlink?: (id: string) => void;
  onDismissResult?: (id: string) => void;
  /** Set when the live Shopify lookup failed; rows fall back to stored data. */
  shopifyError?: string | null;
  /** Show the skeleton state. */
  loading?: boolean;
  /** Reference time for relative dates on first render (keeps SSR and client in step). */
  now?: string | Date;
  importHref?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STATUS_META: Record<ShopifyProductStatus, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: "Active", tone: "success" },
  DRAFT: { label: "Draft", tone: "neutral" },
  ARCHIVED: { label: "Archived", tone: "warning" },
  UNLISTED: { label: "Unlisted", tone: "neutral" },
};

function numericId(gid: string): string | null {
  const m = /(\d+)\s*$/.exec(gid ?? "");
  return m ? m[1] : null;
}

/** shopify:// admin link handled by App Bridge inside the embedded admin. */
export function shopifyAdminHref(gid: string): string | null {
  const id = numericId(gid);
  return id ? `shopify://admin/products/${id}` : null;
}

function safeExternal(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function rowMargin(p: ProductRow): number | null {
  if (typeof p.margin === "number" && Number.isFinite(p.margin)) return p.margin;
  if (p.priceMin > 0 && Number.isFinite(p.costMin)) return (p.priceMin - p.costMin) / p.priceMin;
  return null;
}

function marginTone(m: number | null): "good" | "thin" | "loss" | "none" {
  if (m === null) return "none";
  if (m < 0) return "loss";
  if (m < 0.25) return "thin";
  return "good";
}

function needsAttention(p: ProductRow): boolean {
  return Boolean(p.removedInShopify || p.costChanged || (p.outOfStockCount ?? 0) > 0);
}

function priceLabel(p: ProductRow, currency: string): string {
  if (p.priceMin <= 0) return "No price";
  if (p.priceMax > p.priceMin + 0.004) {
    return `${formatMoney(p.priceMin, currency)} – ${formatMoney(p.priceMax, currency)}`;
  }
  return formatMoney(p.priceMin, currency);
}

function useNow(initial?: string | Date): Date {
  const [now, setNow] = useState<Date>(() => (initial ? new Date(initial) : new Date()));
  useEffect(() => {
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function summarizeDiff(d: ProductSyncDiff): string {
  const parts: string[] = [];
  if (d.costChanges.length) {
    parts.push(`${d.costChanges.length} cost ${d.costChanges.length === 1 ? "change" : "changes"}`);
  }
  if (d.outOfStock.length) {
    parts.push(`${d.outOfStock.length} ${d.outOfStock.length === 1 ? "variant" : "variants"} sold out`);
  }
  if (d.backInStock.length) parts.push(`${d.backInStock.length} back in stock`);
  return parts.length ? parts.join(" · ") : "Everything matches your supplier";
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function ProductsView({
  products,
  currency: shopCurrency = "USD",
  syncingIds = [],
  unlinkingIds = [],
  results = {},
  onSync,
  onUnlink,
  onDismissResult,
  shopifyError = null,
  loading = false,
  now: initialNow,
  importHref = "/app/import",
}: ProductsViewProps) {
  const now = useNow(initialNow);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ProductFilter>("all");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const syncing = useMemo(() => new Set(syncingIds), [syncingIds]);
  const unlinking = useMemo(() => new Set(unlinkingIds), [unlinkingIds]);
  const visible = useMemo(
    () => (products ?? []).filter((p) => !unlinking.has(p.id)),
    [products, unlinking],
  );

  const counts = useMemo(
    () => ({
      all: visible.length,
      active: visible.filter((p) => !p.removedInShopify && p.shopifyStatus === "ACTIVE").length,
      draft: visible.filter((p) => !p.removedInShopify && p.shopifyStatus === "DRAFT").length,
      attention: visible.filter(needsAttention).length,
    }),
    [visible],
  );

  const avgMargin = useMemo(() => {
    const ms = visible
      .filter((p) => !p.removedInShopify)
      .map(rowMargin)
      .filter((m): m is number => m !== null);
    return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0;
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visible.filter((p) => {
      if (filter === "active" && (p.removedInShopify || p.shopifyStatus !== "ACTIVE")) return false;
      if (filter === "draft" && (p.removedInShopify || p.shopifyStatus !== "DRAFT")) return false;
      if (filter === "attention" && !needsAttention(p)) return false;
      if (!q) return true;
      const hay = `${p.title} ${SOURCE_NAMES[p.source as SourceName] ?? ""} ${p.sourceUrl}`.toLowerCase();
      return q.split(/\s+/).every((t) => hay.includes(t));
    });
  }, [visible, query, filter]);

  const lastSynced = useMemo(() => {
    const times = visible
      .map((p) => (p.lastSyncedAt ? new Date(p.lastSyncedAt).getTime() : NaN))
      .filter(Number.isFinite);
    return times.length ? new Date(Math.max(...times)) : null;
  }, [visible]);

  // One filled CTA per view: when the empty state shows its own primary
  // button, the header action steps down to secondary.
  const isEmpty = !loading && !visible.length;
  const header = (
    <PageHeader
      eyebrow="Catalog"
      title="Products"
      subtitle="Everything you have pushed to Shopify, checked against your suppliers."
      actions={
        <Button variant={isEmpty ? "secondary" : "primary"} icon="import" href={importHref}>
          Import product
        </Button>
      }
    />
  );

  if (loading) {
    return (
      <MotionPage className="dfp">
        {header}
        <ProductsSkeleton />
      </MotionPage>
    );
  }

  if (!visible.length) {
    return (
      <MotionPage className="dfp">
        {header}
        <GlassCard padding="lg" className="dfp-empty">
          <EmptyState
            art="products"
            title="No products in your store yet"
            body="Products appear here once you push them from your import list. DropFlow then keeps their cost, price and stock in step with the supplier."
            action={
              <Button variant="primary" icon="import" href={importHref}>
                Go to import list
              </Button>
            }
          />
        </GlassCard>
      </MotionPage>
    );
  }

  return (
    <MotionPage className="dfp">
      {header}

      <motion.section className="df-grid df-grid--3 dfp-stats" aria-label="Catalog summary">
        <GlassCard padding="md">
          <Stat
            label="Live in Shopify"
            value={counts.active}
            hint={`${formatNumber(visible.length)} pushed in total`}
          />
        </GlassCard>
        <GlassCard padding="md">
          <Stat label="Average margin" value={avgMargin} format="percent" hint="Across enabled variants" />
        </GlassCard>
        <GlassCard padding="md">
          <Stat
            label="Need attention"
            value={counts.attention}
            hint={lastSynced ? `Last supplier check ${formatRelative(lastSynced, now)}` : "Not synced yet"}
          />
        </GlassCard>
      </motion.section>

      <AnimatePresence initial={false}>
        {shopifyError ? (
          <motion.div
            key="shopify-error"
            className="dfp-notice"
            role="status"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={gentleSpring}
          >
            <div className="dfp-notice__inner">
              <Icon name="alert" size={16} />
              <span>
                Couldn't load live details from Shopify, so status and images may be out of date. {shopifyError}
              </span>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <GlassCard padding="none" className="dfp-card">
        <div className="dfp-toolbar">
          <Tabs
            label="Filter products"
            value={filter}
            onChange={(id) => setFilter(id as ProductFilter)}
            tabs={[
              { id: "all", label: "All", count: counts.all },
              { id: "active", label: "Active", count: counts.active },
              { id: "draft", label: "Draft", count: counts.draft },
              { id: "attention", label: "Needs attention", count: counts.attention },
            ]}
          />
          <TextField
            className="dfp-search"
            label="Search products"
            labelHidden
            name="q"
            type="search"
            placeholder="Search by title or supplier"
            autoComplete="off"
            value={query}
            maxLength={120}
            prefix={<Icon name="search" size={15} />}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
          />
        </div>

        <div className="dfp-head" aria-hidden="true">
          <span />
          <span>Product</span>
          <span className="dfp-num">Price</span>
          <span className="dfp-num">Margin</span>
          <span>Last synced</span>
          <span />
        </div>

        <Stagger as="div" className="dfp-list" role="list" aria-label="Pushed products">
          <AnimatePresence initial={false}>
            {filtered.map((p) => (
              <StaggerItem key={p.id} as="div" role="listitem" className="dfp-item">
                <ProductRowView
                  product={p}
                  currency={p.currency || shopCurrency}
                  now={now}
                  syncing={syncing.has(p.id)}
                  result={results[p.id]}
                  confirming={confirmingId === p.id}
                  onSync={onSync}
                  onAskUnlink={() => setConfirmingId(p.id)}
                  onCancelUnlink={() => setConfirmingId(null)}
                  onUnlink={(id) => {
                    setConfirmingId(null);
                    onUnlink?.(id);
                  }}
                  onDismissResult={onDismissResult}
                />
              </StaggerItem>
            ))}
          </AnimatePresence>
        </Stagger>

        <AnimatePresence initial={false}>
          {filtered.length === 0 ? (
            <motion.div
              key="no-match"
              className="dfp-nomatch"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <Icon name="search" size={20} />
              <p className="dfp-nomatch__title">No products match</p>
              <p className="df-muted">
                {query ? `Nothing matches “${query.trim()}” in this view.` : "Nothing in this view right now."}
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Show all products
              </Button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </GlassCard>
    </MotionPage>
  );
}

export default ProductsView;

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

interface ProductRowViewProps {
  product: ProductRow;
  currency: string;
  now: Date;
  syncing: boolean;
  result?: ProductSyncOutcome;
  confirming: boolean;
  onSync?: (id: string) => void;
  onAskUnlink: () => void;
  onCancelUnlink: () => void;
  onUnlink: (id: string) => void;
  onDismissResult?: (id: string) => void;
}

function ProductRowView({
  product: p,
  currency,
  now,
  syncing,
  result,
  confirming,
  onSync,
  onAskUnlink,
  onCancelUnlink,
  onUnlink,
  onDismissResult,
}: ProductRowViewProps) {
  const reduced = useReducedMotion() ?? false;
  const margin = rowMargin(p);
  const tone = marginTone(margin);
  const adminHref = p.removedInShopify ? null : shopifyAdminHref(p.shopifyProductId);
  const supplierHref = safeExternal(p.sourceUrl);
  const status = p.shopifyStatus ? STATUS_META[p.shopifyStatus] : null;
  const outCount = p.outOfStockCount ?? 0;

  const refreshIcon = (
    <motion.span
      className="dfp-spin"
      animate={syncing && !reduced ? { rotate: 360 } : { rotate: 0 }}
      transition={
        syncing && !reduced ? { repeat: Infinity, duration: 0.9, ease: "linear" } : { duration: 0 }
      }
    >
      <Icon name="refresh" size={14} />
    </motion.span>
  );

  return (
    <div className={cx("dfp-row-wrap", p.removedInShopify && "dfp-row-wrap--removed")}>
      <div className="dfp-row">
        <ProductThumb src={p.image ?? ""} alt={p.title} size={48} radius={12} className="dfp-thumb" />

        <div className="dfp-main">
          <p className="dfp-title df-truncate" title={p.title}>
            {p.title}
          </p>
          <div className="dfp-meta">
            <SourceBadge source={p.source} />
            {p.removedInShopify ? (
              <Badge tone="critical" dot>
                Removed in Shopify
              </Badge>
            ) : status ? (
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
            ) : (
              <Badge>Status unknown</Badge>
            )}
            {p.costChanged ? <Badge tone="warning">Cost changed</Badge> : null}
            {outCount > 0 ? (
              <Badge tone="warning">
                {outCount} sold out
              </Badge>
            ) : null}
            <span className="dfp-meta__text df-subtle">
              {formatNumber(p.variantCount)} {p.variantCount === 1 ? "variant" : "variants"}
              {p.totalStock != null ? ` · ${formatNumber(p.totalStock, { compact: true })} in stock` : ""}
            </span>
          </div>
        </div>

        <div className="dfp-cell dfp-num" data-label="Price">
          <span className="dfp-price df-num">{priceLabel(p, currency)}</span>
          <span className="dfp-cost df-subtle df-num">Cost from {formatMoney(p.costMin, currency)}</span>
        </div>

        <div className="dfp-cell dfp-num" data-label="Margin">
          <span className={cx("dfp-margin", `dfp-margin--${tone}`)}>
            {margin === null ? "—" : formatPercent(margin, { decimals: 0 })}
          </span>
        </div>

        <div className="dfp-cell" data-label="Last synced">
          {p.lastSyncedAt ? (
            <time
              className="dfp-synced"
              dateTime={p.lastSyncedAt}
              title={new Date(p.lastSyncedAt).toLocaleString()}
              suppressHydrationWarning
            >
              {formatRelative(p.lastSyncedAt, now)}
            </time>
          ) : (
            <span className="dfp-synced df-subtle">Never</span>
          )}
        </div>

        <div className="dfp-actions">
          <AnimatePresence mode="popLayout" initial={false}>
            {confirming ? (
              <motion.div
                key="confirm"
                className="dfp-confirm"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={spring}
              >
                <span className="dfp-confirm__text">Unlink from DropFlow?</span>
                <Button size="sm" variant="ghost" onClick={onCancelUnlink}>
                  Cancel
                </Button>
                <Button size="sm" variant="danger" onClick={() => onUnlink(p.id)}>
                  Unlink
                </Button>
              </motion.div>
            ) : (
              <motion.div
                key="actions"
                className="dfp-actions__set"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={spring}
              >
                <Button
                  size="sm"
                  variant="secondary"
                  icon={refreshIcon}
                  disabled={syncing || p.removedInShopify || !onSync}
                  aria-busy={syncing || undefined}
                  onClick={() => onSync?.(p.id)}
                  title={p.removedInShopify ? "This product was deleted in Shopify" : "Check the supplier for new costs and stock"}
                >
                  {syncing ? "Syncing" : "Sync"}
                </Button>
                {adminHref ? (
                  <a
                    className="df-btn df-btn--ghost df-btn--sm df-btn--icon-only"
                    href={adminHref}
                    target="_top"
                    aria-label={`Open ${p.title} in Shopify`}
                    title="Open in Shopify"
                  >
                    <span className="df-btn__icon">
                      <Icon name="store" size={14} />
                    </span>
                  </a>
                ) : null}
                {supplierHref ? (
                  <a
                    className="df-btn df-btn--ghost df-btn--sm df-btn--icon-only"
                    href={supplierHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`View ${p.title} on ${SOURCE_NAMES[p.source as SourceName] ?? "the supplier site"}`}
                    title="View supplier listing"
                  >
                    <span className="df-btn__icon">
                      <Icon name="external" size={14} />
                    </span>
                  </a>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  icon="trash"
                  aria-label={`Unlink ${p.title}`}
                  title="Unlink from DropFlow (the Shopify product stays)"
                  disabled={!onUnlink}
                  onClick={onAskUnlink}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {confirming ? (
          <motion.p
            key="confirm-note"
            className="dfp-confirm-note df-subtle"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={gentleSpring}
          >
            Removes the link and sync history only. The product stays in Shopify, but DropFlow stops updating it and
            can't place supplier orders for it.
          </motion.p>
        ) : null}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {result ? (
          <motion.div
            key={result.ok ? `diff-${result.diff.syncedAt}` : `err-${result.at}`}
            className="dfp-diff-clip"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={gentleSpring}
          >
            <SyncDiffPanel
              outcome={result}
              currency={currency}
              now={now}
              onDismiss={onDismissResult ? () => onDismissResult(p.id) : undefined}
              onRetry={onSync && !syncing ? () => onSync(p.id) : undefined}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sync diff panel
// ---------------------------------------------------------------------------

function SyncDiffPanel({
  outcome,
  currency,
  now,
  onDismiss,
  onRetry,
}: {
  outcome: ProductSyncOutcome;
  currency: string;
  now: Date;
  onDismiss?: () => void;
  onRetry?: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const item = (i: number) =>
    reduced
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { delay: 0.05 + i * 0.04 } }
      : {
          initial: { opacity: 0, y: 6 },
          animate: { opacity: 1, y: 0 },
          transition: { ...spring, delay: 0.08 + i * 0.04 },
        };

  const dismiss = onDismiss ? (
    <Button size="sm" variant="ghost" icon="x" aria-label="Dismiss sync result" onClick={onDismiss} />
  ) : null;

  if (!outcome.ok) {
    return (
      <div className="dfp-diff dfp-diff--error" role="alert">
        <div className="dfp-diff__head">
          <span className="dfp-diff__icon dfp-diff__icon--error">
            <Icon name="alert" size={16} />
          </span>
          <div className="dfp-diff__titles">
            <p className="dfp-diff__title">Sync didn't finish</p>
            <p className="dfp-diff__sub">{outcome.error}</p>
          </div>
          <div className="dfp-diff__tools dfp-diff__tools--wide">
            {onRetry ? (
              <Button size="sm" variant="secondary" icon="refresh" onClick={onRetry}>
                Try again
              </Button>
            ) : null}
            {dismiss}
          </div>
        </div>
      </div>
    );
  }

  const d = outcome.diff;
  const clean = !d.costChanges.length && !d.outOfStock.length && !d.backInStock.length;
  const pushedLine = d.pushed
    ? d.priceUpdated
      ? "New prices are live in Shopify."
      : "Shopify is up to date."
    : clean
      ? "Nothing needed to change in Shopify."
      : "Stored costs updated. This product isn't active or draft in Shopify, so nothing was pushed.";
  const statusLine =
    d.statusChange === "unpublished"
      ? "Every variant is sold out, so the product was moved to draft."
      : d.statusChange === "republished"
        ? "Stock is back, so the product is active again."
        : null;

  let i = 0;
  const rows: ReactNode[] = [];
  for (const c of d.costChanges) {
    const up = c.newCost > c.oldCost;
    const change = c.oldCost > 0 ? (c.newCost - c.oldCost) / c.oldCost : 0;
    rows.push(
      <motion.li key={`c-${c.sourceSkuId}-${c.variantTitle}`} className="dfp-diff__row" {...item(i++)}>
        <span className="dfp-diff__variant df-truncate" title={c.variantTitle}>
          {c.variantTitle}
        </span>
        <span className="dfp-diff__change df-num">
          <span className="dfp-diff__old">{formatMoney(c.oldCost, currency)}</span>
          <Icon name="arrow-right" size={12} />
          <span className="dfp-diff__new">{formatMoney(c.newCost, currency)}</span>
          <span className={cx("dfp-diff__delta", up ? "dfp-diff__delta--up" : "dfp-diff__delta--down")}>
            {formatPercent(change, { decimals: 1, signed: true })}
          </span>
        </span>
        <span className="dfp-diff__price df-num df-muted">
          {Math.abs(c.newPrice - c.oldPrice) >= 0.005 ? (
            <>
              Price {formatMoney(c.oldPrice, currency)} <Icon name="arrow-right" size={11} />{" "}
              <strong>{formatMoney(c.newPrice, currency)}</strong>
            </>
          ) : (
            <>Price unchanged</>
          )}
        </span>
      </motion.li>,
    );
  }
  for (const s of d.outOfStock) {
    rows.push(
      <motion.li key={`o-${s.sourceSkuId}-${s.variantTitle}`} className="dfp-diff__row" {...item(i++)}>
        <span className="dfp-diff__variant df-truncate" title={s.variantTitle}>
          {s.variantTitle}
        </span>
        <span className="dfp-diff__change">
          <Badge tone={s.reason === "missing" ? "critical" : "warning"} dot>
            {s.reason === "missing" ? "No longer listed" : "Sold out"}
          </Badge>
        </span>
        <span className="dfp-diff__price df-muted">Can't be bought in Shopify</span>
      </motion.li>,
    );
  }
  for (const s of d.backInStock) {
    rows.push(
      <motion.li key={`b-${s.sourceSkuId}-${s.variantTitle}`} className="dfp-diff__row" {...item(i++)}>
        <span className="dfp-diff__variant df-truncate" title={s.variantTitle}>
          {s.variantTitle}
        </span>
        <span className="dfp-diff__change">
          <Badge tone="success" dot>
            Back in stock
          </Badge>
        </span>
        <span className="dfp-diff__price df-muted">Selling again</span>
      </motion.li>,
    );
  }

  return (
    <div className={cx("dfp-diff", clean ? "dfp-diff--clean" : "dfp-diff--changes")} role="status">
      <div className="dfp-diff__head">
        <span className={cx("dfp-diff__icon", clean ? "dfp-diff__icon--clean" : "dfp-diff__icon--changes")}>
          <Icon name={clean ? "check" : "sparkle"} size={16} />
        </span>
        <div className="dfp-diff__titles">
          <p className="dfp-diff__title">{summarizeDiff(d)}</p>
          <p className="dfp-diff__sub">
            {[pushedLine, statusLine].filter(Boolean).join(" ")}{" "}
            <span className="df-subtle" suppressHydrationWarning>
              Checked {formatRelative(d.syncedAt, now)}.
            </span>
          </p>
        </div>
        <div className="dfp-diff__tools">{dismiss}</div>
      </div>
      {rows.length ? <ul className="dfp-diff__list">{rows}</ul> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

function ProductsSkeleton() {
  return (
    <>
      <div className="df-grid df-grid--3 dfp-stats">
        {[0, 1, 2].map((k) => (
          <GlassCard key={k} padding="md">
            <Skeleton width={96} height={12} />
            <div style={{ height: 12 }} />
            <Skeleton width={72} height={28} />
          </GlassCard>
        ))}
      </div>
      <GlassCard padding="none" className="dfp-card" aria-busy="true" aria-label="Loading products">
        <div className="dfp-toolbar">
          <Skeleton width={320} height={32} radius={999} />
          <Skeleton width={260} height={36} radius={10} />
        </div>
        {[0, 1, 2, 3, 4].map((k) => (
          <div key={k} className="dfp-row dfp-row--skeleton">
            <Skeleton width={48} height={48} radius={12} />
            <div className="dfp-main">
              <Skeleton width={`${62 - k * 6}%`} height={14} />
              <div style={{ height: 8 }} />
              <Skeleton width={180} height={18} radius={999} />
            </div>
            <Skeleton width={72} height={14} />
            <Skeleton width={40} height={14} />
            <Skeleton width={80} height={14} />
            <Skeleton width={120} height={30} radius={10} />
          </div>
        ))}
      </GlassCard>
    </>
  );
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

const previewRows: ProductRow[] = [
  ...mockPushedProducts.map((p, idx) => ({
    ...p,
    margin: p.priceMin > 0 ? (p.priceMin - p.costMin) / p.priceMin : null,
    outOfStockCount: idx === 4 ? 3 : 0,
    removedInShopify: false,
  })),
  {
    id: "clx8k2a1f0015df7qd4n8c6ff",
    source: "aliexpress",
    sourceUrl: "https://www.aliexpress.com/item/1005005527718840.html",
    title: "Linen Blend Throw Pillow Cover, Oat",
    image: null,
    variantCount: 3,
    currency: "USD",
    costMin: 3.9,
    priceMin: 12.99,
    priceMax: 12.99,
    shopifyProductId: "gid://shopify/Product/8841204121661",
    shopifyAdminUrl: "shopify://admin/products/8841204121661",
    shopifyStatus: null,
    removedInShopify: true,
    margin: (12.99 - 3.9) / 12.99,
    totalStock: 410,
    lastSyncedAt: new Date(MOCK_NOW.getTime() - 4 * 86_400_000).toISOString(),
    costChanged: false,
    updatedAt: new Date(MOCK_NOW.getTime() - 9 * 86_400_000).toISOString(),
  },
];

export const previewProps: ProductsViewProps = {
  products: previewRows,
  currency: "USD",
  now: MOCK_NOW,
  syncingIds: [mockPushedProducts[0]?.id ?? ""],
  results: {
    [mockPushedProducts[1]?.id ?? ""]: {
      ok: true,
      diff: {
        currency: "USD",
        costChanges: [
          {
            sourceSkuId: "12000038211804711",
            variantTitle: "Speckled Sand / 350 ml",
            oldCost: 6.42,
            newCost: 6.88,
            oldPrice: 16.99,
            newPrice: 17.99,
          },
          {
            sourceSkuId: "12000038211804712",
            variantTitle: "Speckled Sand / 450 ml",
            oldCost: 7.9,
            newCost: 7.35,
            oldPrice: 19.99,
            newPrice: 18.99,
          },
        ],
        outOfStock: [{ sourceSkuId: "12000038211804714", variantTitle: "Charcoal / 450 ml", reason: "zero_stock" }],
        backInStock: [],
        priceUpdated: true,
        pushed: true,
        statusChange: null,
        syncedAt: new Date(MOCK_NOW.getTime() - 40_000).toISOString(),
      },
    },
    [mockPushedProducts[2]?.id ?? ""]: {
      ok: false,
      error: "Supplier fetch failed: Temu didn't return the product page. Try again in a few minutes.",
      at: new Date(MOCK_NOW.getTime() - 120_000).toISOString(),
    },
  },
  onSync: () => {},
  onUnlink: () => {},
  onDismissResult: () => {},
};
