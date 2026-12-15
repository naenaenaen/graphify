// Orders: every Shopify order that contains imported products becomes a
// supplier order here. The merchant places it with AliExpress in one click
// (or buys other suppliers' lines by hand), pulls tracking back, and pushes it
// to Shopify as a fulfillment.
//
// Pure presentational component: the route passes plain data plus callbacks.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  Skeleton,
  SkeletonText,
  SourceBadge,
  Stagger,
  StaggerItem,
  Stat,
  Tabs,
  TextField,
  Toggle,
  cx,
  formatMoney,
  formatNumber,
  formatRelative,
  gentleSpring,
  spring,
  type BadgeTone,
} from "../ui";
import type { OrderStatus, ShippingAddress, SupplierOrderLine, SupplierOrderView } from "./types";
import { MOCK_NOW, mockOrders } from "./mocks";
import "../../styles/features/orders.css";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type OrderIntent = "place" | "markPlaced" | "refresh" | "fulfill" | "retry";

/** A line the merchant has to buy on the supplier's site themselves. */
export interface ManualPurchaseLine {
  title: string;
  variantTitle: string;
  quantity: number;
  source: SupplierOrderLine["source"];
  sourceUrl: string;
  cost: number;
}

export interface OrderNotice {
  tone: "success" | "critical" | "neutral";
  message: string;
}

export interface TrackingInput {
  trackingNumber: string;
  company: string;
  url: string;
  notify: boolean;
}

export interface OrdersViewProps {
  orders: SupplierOrderView[];
  /** The shop has an AliExpress DS API token. */
  aliexpressConnected: boolean;
  /** Shop currency used for totals when orders are empty. */
  currency?: string;
  /** Order id -> the action currently running for it. */
  pending?: Record<string, OrderIntent>;
  /** Order id -> lines returned by "place" that must be bought by hand. */
  manualPurchases?: Record<string, ManualPurchaseLine[]>;
  /** Order id -> the outcome of the last action. */
  notices?: Record<string, OrderNotice>;
  onPlace?: (id: string) => void;
  onMarkPlaced?: (id: string, supplierOrderIds: string) => void;
  onRefresh?: (id: string) => void;
  onFulfill?: (id: string, tracking: TrackingInput) => void;
  onRetry?: (id: string) => void;
  onDismissNotice?: (id: string) => void;
  /** Show skeleton cards while data loads. */
  loading?: boolean;
  /** ISO time the data was read; keeps relative times stable in previews. */
  now?: string;
  settingsHref?: string;
  productsHref?: string;
  initialTab?: OrderStatus;
  /**
   * Auto-order on AliExpress is not on the merchant's plan (Starter). When true,
   * pending AliExpress orders show a quiet, dismissible "Unlock with Pro" hint.
   * Omit or pass false on Pro and Scale: nothing renders.
   */
  autoOrderLocked?: boolean;
  /** Where the Pro hint links to. */
  billingHref?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TAB_ORDER: OrderStatus[] = ["pending", "placed", "shipped", "failed"];

const TAB_LABEL: Record<OrderStatus, string> = {
  pending: "Pending",
  placed: "Placed",
  shipped: "Shipped",
  failed: "Failed",
};

const TAB_EMPTY: Record<OrderStatus, { title: string; body: string }> = {
  pending: {
    title: "Nothing waiting to be placed",
    body: "New orders with imported products appear here the moment a customer checks out.",
  },
  placed: {
    title: "No orders with suppliers",
    body: "Orders move here once they are placed with the supplier, until tracking arrives.",
  },
  shipped: {
    title: "No shipped orders yet",
    body: "When you add tracking, the order is fulfilled in Shopify and listed here.",
  },
  failed: {
    title: "No failed orders",
    body: "If a supplier rejects an order, it lands here with the reason and a way to retry.",
  },
};

function hasTracking(o: SupplierOrderView) {
  return Boolean(o.trackingNumber && o.trackingNumber.trim());
}

function statusBadge(o: SupplierOrderView): { tone: BadgeTone; label: string } {
  switch (o.status) {
    case "pending":
      return { tone: "warning", label: "Needs placing" };
    case "placed":
      return hasTracking(o) ? { tone: "accent", label: "Tracking ready" } : { tone: "neutral", label: "With supplier" };
    case "shipped":
      return { tone: "success", label: "Fulfilled" };
    case "failed":
      return { tone: "critical", label: "Failed" };
    default:
      return { tone: "neutral", label: String(o.status) };
  }
}

function addressLines(a: ShippingAddress | null | undefined): string[] {
  if (!a || !a.address1) return [];
  const cityLine = [a.city, a.provinceCode || a.province, a.zip].filter(Boolean).join(" ");
  return [a.address1, a.address2, cityLine, a.country].filter((s): s is string => Boolean(s && s.trim()));
}

function numericId(gid: string): string {
  return /(\d+)\s*$/.exec(gid)?.[1] ?? "";
}

/** Order in the Shopify admin. Opens the admin from inside the embedded app. */
function shopifyOrderHref(gid: string): string | null {
  const n = numericId(gid);
  return n ? `shopify://admin/orders/${n}` : null;
}

function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Public multi-carrier tracking page for a number. */
function trackingHref(number: string): string {
  return `https://parcelsapp.com/en/tracking/${encodeURIComponent(number.trim())}`;
}

function marginOf(o: SupplierOrderView): number | null {
  if (!o.totalRevenue || o.totalRevenue <= 0) return null;
  return (o.totalRevenue - o.totalCost) / o.totalRevenue;
}

function matchesQuery(o: SupplierOrderView, q: string) {
  if (!q) return true;
  const hay = [o.orderName, o.customerName, o.shipping?.country, o.shipping?.city, ...o.supplierOrderIds, o.trackingNumber ?? ""]
    .concat(o.lines.map((l) => l.title))
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

function useNow(initial?: string) {
  const [now, setNow] = useState(() => (initial ? new Date(initial) : new Date()));
  useEffect(() => {
    if (initial) setNow(new Date(initial));
  }, [initial]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

// ---------------------------------------------------------------------------
// Stepper: Received -> Placed -> Shipped
// ---------------------------------------------------------------------------

const STEPS = ["Received", "Placed", "Shipped"] as const;

function stepState(o: SupplierOrderView): { reached: number; progress: number; halted: boolean } {
  switch (o.status) {
    case "pending":
      return { reached: 0, progress: 0, halted: false };
    case "failed":
      return { reached: 0, progress: 0.32, halted: true };
    case "placed":
      return { reached: 1, progress: hasTracking(o) ? 0.78 : 0.5, halted: false };
    case "shipped":
      return { reached: 2, progress: 1, halted: false };
    default:
      return { reached: 0, progress: 0, halted: false };
  }
}

function OrderStepper({ order }: { order: SupplierOrderView }) {
  const reduced = useReducedMotion() ?? false;
  const { reached, progress, halted } = stepState(order);
  const caption =
    order.status === "failed"
      ? "Supplier rejected the order"
      : order.status === "placed" && hasTracking(order)
        ? "In transit, ready to fulfil"
        : null;

  return (
    <div className={cx("dfo-stepper", halted && "dfo-stepper--halted")} aria-label={`Progress: ${STEPS[reached]}`}>
      <div className="dfo-stepper__track" aria-hidden="true">
        <motion.div
          className="dfo-stepper__fill"
          initial={reduced ? false : { scaleX: 0 }}
          animate={{ scaleX: progress }}
          transition={reduced ? { duration: 0 } : { ...gentleSpring, delay: 0.12 }}
        />
      </div>
      <ol className="dfo-stepper__steps">
        {STEPS.map((label, i) => {
          const done = i <= reached;
          const current = i === reached;
          const failedHere = halted && i === 1;
          return (
            <li
              key={label}
              className={cx(
                "dfo-step",
                done && "dfo-step--done",
                current && "dfo-step--current",
                failedHere && "dfo-step--failed",
              )}
              aria-current={current ? "step" : undefined}
            >
              <motion.span
                className="dfo-step__dot"
                initial={reduced ? false : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={reduced ? { duration: 0 } : { ...spring, delay: 0.08 + i * 0.07 }}
              >
                {failedHere ? <Icon name="x" size={10} /> : done ? <Icon name="check" size={10} /> : null}
              </motion.span>
              <span className="dfo-step__label">{label}</span>
            </li>
          );
        })}
      </ol>
      {caption ? <p className="dfo-stepper__caption">{caption}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

function CopyChip({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className="dfo-chip"
      title={`Copy ${label}`}
      onClick={() => {
        navigator.clipboard?.writeText(value).then(
          () => setCopied(true),
          () => undefined,
        );
      }}
    >
      <span className="df-num">{value}</span>
      <Icon name={copied ? "check" : "copy"} size={12} />
      <span className="df-visually-hidden">{copied ? "Copied" : `Copy ${label}`}</span>
    </button>
  );
}

function LineRow({ line, currency }: { line: SupplierOrderLine; currency: string }) {
  const url = safeHttpUrl(line.sourceUrl);
  return (
    <li className="dfo-line">
      <div className="dfo-line__main">
        <div className="dfo-line__title df-clamp-2" title={line.title}>
          {line.title}
        </div>
        <div className="dfo-line__meta">
          <SourceBadge source={line.source} />
          {line.variantTitle ? <span className="df-subtle df-truncate">{line.variantTitle}</span> : null}
        </div>
      </div>
      <div className="dfo-line__qty df-num" aria-label={`Quantity ${line.quantity}`}>
        &times;{formatNumber(line.quantity)}
      </div>
      <div className="dfo-line__cost df-num">
        {formatMoney(line.cost * line.quantity, currency)}
        {line.quantity > 1 ? <span className="df-subtle">{formatMoney(line.cost, currency)} each</span> : null}
      </div>
      {url ? (
        <a className="dfo-line__link" href={url} target="_blank" rel="noopener noreferrer" title="Open supplier listing">
          <Icon name="external" size={14} />
          <span className="df-visually-hidden">Open {line.title} on the supplier site</span>
        </a>
      ) : (
        <span className="dfo-line__link" aria-hidden="true" />
      )}
    </li>
  );
}

function Notice({ notice, onDismiss }: { notice: OrderNotice; onDismiss?: () => void }) {
  return (
    <motion.div
      className="dfo-notice-wrap"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={gentleSpring}
    >
      <div className={cx("dfo-notice", `dfo-notice--${notice.tone}`)} role={notice.tone === "critical" ? "alert" : "status"}>
        <Icon name={notice.tone === "success" ? "check" : notice.tone === "critical" ? "alert" : "info"} size={16} />
        <span className="dfo-notice__text">{notice.message}</span>
        {onDismiss ? (
          <button type="button" className="dfo-notice__close" onClick={onDismiss}>
            <Icon name="x" size={12} />
            <span className="df-visually-hidden">Dismiss</span>
          </button>
        ) : null}
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Order card
// ---------------------------------------------------------------------------

interface OrderCardProps {
  order: SupplierOrderView;
  now: Date;
  aliexpressConnected: boolean;
  busy?: OrderIntent;
  notice?: OrderNotice;
  settingsHref: string;
  onPlace?: (id: string) => void;
  onRefresh?: (id: string) => void;
  onRetry?: (id: string) => void;
  onOpenTracking: (id: string) => void;
  onOpenManual: (id: string) => void;
  onDismissNotice?: (id: string) => void;
}

function OrderCard({
  order,
  now,
  aliexpressConnected,
  busy,
  notice,
  settingsHref,
  onPlace,
  onRefresh,
  onRetry,
  onOpenTracking,
  onOpenManual,
  onDismissNotice,
}: OrderCardProps) {
  const badge = statusBadge(order);
  const address = addressLines(order.shipping);
  const aeLines = order.lines.filter((l) => l.source === "aliexpress");
  const manualLines = order.lines.filter((l) => l.source !== "aliexpress");
  const margin = marginOf(order);
  const adminHref = shopifyOrderHref(order.shopifyOrderId);
  const anyBusy = Boolean(busy);
  const units = order.lines.reduce((s, l) => s + l.quantity, 0);

  let actions: ReactNode = null;
  if (order.status === "pending") {
    actions = (
      <>
        {manualLines.length ? (
          <Button variant="secondary" icon="link" onClick={() => onOpenManual(order.id)} disabled={anyBusy}>
            {aeLines.length ? `Buy ${manualLines.length} by hand` : "Buy from supplier"}
          </Button>
        ) : null}
        {aeLines.length ? (
          aliexpressConnected ? (
            <Button
              variant="primary"
              icon="cart"
              loading={busy === "place"}
              disabled={anyBusy && busy !== "place"}
              onClick={() => onPlace?.(order.id)}
            >
              Place with AliExpress
            </Button>
          ) : (
            <Button variant="primary" icon="key" href={settingsHref}>
              Connect AliExpress
            </Button>
          )
        ) : null}
      </>
    );
  } else if (order.status === "placed") {
    actions = (
      <>
        {aeLines.length && order.supplierOrderIds.length && aliexpressConnected ? (
          <Button
            variant="secondary"
            icon="refresh"
            loading={busy === "refresh"}
            disabled={anyBusy && busy !== "refresh"}
            onClick={() => onRefresh?.(order.id)}
          >
            Check tracking
          </Button>
        ) : null}
        <Button
          variant={hasTracking(order) ? "primary" : "secondary"}
          icon="truck"
          loading={busy === "fulfill"}
          disabled={anyBusy && busy !== "fulfill"}
          onClick={() => onOpenTracking(order.id)}
        >
          {hasTracking(order) ? "Fulfil in Shopify" : "Add tracking"}
        </Button>
      </>
    );
  } else if (order.status === "shipped") {
    actions = (
      <>
        {order.trackingNumber ? (
          <Button variant="secondary" icon="globe" href={trackingHref(order.trackingNumber)} external>
            Track package
          </Button>
        ) : null}
        {adminHref ? (
          <Button variant="ghost" iconEnd="external" href={adminHref} external>
            View in Shopify
          </Button>
        ) : null}
      </>
    );
  } else if (order.status === "failed") {
    actions = (
      <>
        {manualLines.length || aeLines.length ? (
          <Button variant="ghost" icon="link" onClick={() => onOpenManual(order.id)} disabled={anyBusy}>
            Buy by hand
          </Button>
        ) : null}
        <Button
          variant="primary"
          icon="refresh"
          loading={busy === "retry"}
          disabled={anyBusy && busy !== "retry"}
          onClick={() => onRetry?.(order.id)}
        >
          Retry
        </Button>
      </>
    );
  }

  return (
    <GlassCard as="article" padding="none" className={cx("dfo-card", `dfo-card--${order.status}`)} aria-labelledby={`dfo-${order.id}-title`}>
      <header className="dfo-card__head">
        <div className="dfo-card__ident">
          <div className="df-row df-row--nowrap dfo-card__title-row">
            <h3 id={`dfo-${order.id}-title`} className="df-h4 dfo-card__name df-num">
              {order.orderName}
            </h3>
            <Badge tone={badge.tone} dot>
              {badge.label}
            </Badge>
          </div>
          <p className="dfo-card__sub df-subtle">
            {order.customerName || "Guest checkout"} <span aria-hidden="true">·</span>{" "}
            <time dateTime={order.createdAt} title={new Date(order.createdAt).toLocaleString()}>
              {formatRelative(order.createdAt, now)}
            </time>{" "}
            <span aria-hidden="true">·</span> {formatNumber(units)} {units === 1 ? "item" : "items"}
          </p>
        </div>
        <OrderStepper order={order} />
      </header>

      <div className="dfo-card__body">
        <section className="dfo-shipto" aria-label="Ship to">
          <div className="df-eyebrow">Ship to</div>
          {address.length ? (
            <address className="dfo-shipto__addr">
              <strong>{order.shipping.name || order.customerName}</strong>
              {address.map((l, i) => (
                <span key={i}>{l}</span>
              ))}
              {order.shipping.phone ? <span className="df-subtle df-num">{order.shipping.phone}</span> : null}
            </address>
          ) : (
            <p className="df-subtle dfo-shipto__missing">
              <Icon name="alert" size={14} /> No shipping address on this order.
            </p>
          )}

          {order.supplierOrderIds.length ? (
            <div className="dfo-refs">
              <div className="df-eyebrow">Supplier order{order.supplierOrderIds.length > 1 ? "s" : ""}</div>
              <div className="dfo-refs__chips">
                {order.supplierOrderIds.map((sid) => (
                  <CopyChip key={sid} value={sid} label="supplier order number" />
                ))}
              </div>
            </div>
          ) : null}

          {order.trackingNumber ? (
            <div className="dfo-refs">
              <div className="df-eyebrow">Tracking{order.trackingCompany ? ` · ${order.trackingCompany}` : ""}</div>
              <div className="dfo-refs__chips">
                <CopyChip value={order.trackingNumber} label="tracking number" />
              </div>
            </div>
          ) : null}
        </section>

        <section className="dfo-lines" aria-label="Line items">
          <div className="df-eyebrow">Items</div>
          <ul className="dfo-lines__list">
            {order.lines.map((l) => (
              <LineRow key={l.shopifyLineItemId} line={l} currency={order.currency} />
            ))}
          </ul>
        </section>
      </div>

      <AnimatePresence initial={false}>
        {order.status === "failed" && order.error && !notice ? (
          <Notice key="error" notice={{ tone: "critical", message: order.error }} />
        ) : null}
        {notice ? <Notice key="notice" notice={notice} onDismiss={onDismissNotice ? () => onDismissNotice(order.id) : undefined} /> : null}
      </AnimatePresence>

      <footer className="dfo-card__foot">
        <dl className="dfo-totals">
          <div>
            <dt>Supplier cost</dt>
            <dd className="df-num">{formatMoney(order.totalCost, order.currency)}</dd>
          </div>
          {order.totalRevenue > 0 ? (
            <div>
              <dt>Customer paid</dt>
              <dd className="df-num">{formatMoney(order.totalRevenue, order.currency)}</dd>
            </div>
          ) : null}
          {margin !== null ? (
            <div>
              <dt>Margin</dt>
              <dd className={cx("df-num", margin < 0 ? "dfo-neg" : "dfo-pos")}>
                {formatMoney(order.totalRevenue - order.totalCost, order.currency)}
                <span className="df-subtle"> {Math.round(margin * 100)}%</span>
              </dd>
            </div>
          ) : null}
        </dl>
        <div className="dfo-actions">{actions}</div>
      </footer>
    </GlassCard>
  );
}

function OrderCardSkeleton() {
  return (
    <GlassCard padding="none" className="dfo-card dfo-card--skeleton" aria-hidden="true">
      <div className="dfo-card__head">
        <div className="df-stack" style={{ ["--df-gap" as string]: "8px" }}>
          <Skeleton width={120} height={20} />
          <Skeleton width={220} height={14} />
        </div>
        <Skeleton width={260} height={28} radius={999} />
      </div>
      <div className="dfo-card__body">
        <SkeletonText lines={4} />
        <div className="df-stack" style={{ ["--df-gap" as string]: "12px" }}>
          <Skeleton height={44} radius={10} />
          <Skeleton height={44} radius={10} />
        </div>
      </div>
      <div className="dfo-card__foot">
        <Skeleton width={200} height={32} />
        <Skeleton width={180} height={36} radius={10} />
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Slide-over drawer
// ---------------------------------------------------------------------------

type DrawerState = { mode: "tracking" | "manual"; id: string } | null;

function Drawer({
  open,
  title,
  eyebrow,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const reduced = useReducedMotion() ?? false;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      const first = panelRef.current?.querySelector<HTMLElement>("input, textarea, select, a[href], button:not([data-drawer-close])");
      (first ?? panelRef.current)?.focus();
    }, 60);
    return () => {
      window.clearTimeout(t);
      restoreRef.current?.focus?.();
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !panelRef.current) return;
    const focusables = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        // Keyboard handler traps Tab focus and closes on Escape for the dialog inside.
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions
        <div className="dfo-drawer-layer" key="drawer" onKeyDown={onKeyDown}>
          <motion.div
            className="dfo-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            className="dfo-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            initial={reduced ? { opacity: 0 } : { x: "104%", opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { x: "104%", opacity: 0.6 }}
            transition={reduced ? { duration: 0.15 } : gentleSpring}
          >
            <header className="dfo-drawer__head">
              <div>
                {eyebrow ? <div className="df-eyebrow">{eyebrow}</div> : null}
                <h2 className="df-h3">{title}</h2>
              </div>
              <Button variant="ghost" size="sm" icon="x" aria-label="Close" data-drawer-close onClick={onClose} />
            </header>
            <div className="dfo-drawer__body">{children}</div>
            {footer ? <footer className="dfo-drawer__foot">{footer}</footer> : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

const TRACKING_RE = /^[A-Za-z0-9][A-Za-z0-9 -]{3,63}$/;

function TrackingForm({
  order,
  busy,
  onSubmit,
  onCancel,
}: {
  order: SupplierOrderView;
  busy: boolean;
  onSubmit: (t: TrackingInput) => void;
  onCancel: () => void;
}) {
  const [number, setNumber] = useState(order.trackingNumber ?? "");
  const [company, setCompany] = useState(order.trackingCompany ?? "");
  const [url, setUrl] = useState("");
  const [notify, setNotify] = useState(true);
  const [touched, setTouched] = useState(false);

  const numberError = touched && !TRACKING_RE.test(number.trim()) ? "Enter the carrier's tracking number (4-64 letters or digits)." : undefined;
  const urlError = touched && url.trim() && !safeHttpUrl(url.trim()) ? "Use a full link starting with https://" : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!TRACKING_RE.test(number.trim())) return;
    if (url.trim() && !safeHttpUrl(url.trim())) return;
    onSubmit({ trackingNumber: number.trim(), company: company.trim(), url: url.trim(), notify });
  };

  return (
    <form id="dfo-tracking-form" className="dfo-form" onSubmit={submit} noValidate>
      <div className="dfo-summary">
        <div className="dfo-summary__row">
          <span className="df-subtle">Customer</span>
          <span>{order.customerName || order.shipping.name || "Guest"}</span>
        </div>
        <div className="dfo-summary__row">
          <span className="df-subtle">Destination</span>
          <span>{[order.shipping.city, order.shipping.country].filter(Boolean).join(", ") || "Not set"}</span>
        </div>
        <div className="dfo-summary__row">
          <span className="df-subtle">Items</span>
          <span className="df-num">{formatNumber(order.lines.reduce((s, l) => s + l.quantity, 0))}</span>
        </div>
      </div>
      <TextField
        label="Tracking number"
        name="trackingNumber"
        value={number}
        onChange={(e) => setNumber(e.currentTarget.value)}
        error={numberError}
        autoComplete="off"
        spellCheck={false}
        required
        maxLength={64}
      />
      <TextField
        label="Carrier"
        name="company"
        value={company}
        onChange={(e) => setCompany(e.currentTarget.value)}
        hint="As Shopify knows it, for example Cainiao, YunExpress, USPS or Royal Mail."
        maxLength={64}
      />
      <TextField
        label="Tracking link"
        name="url"
        type="url"
        value={url}
        onChange={(e) => setUrl(e.currentTarget.value)}
        error={urlError}
        hint="Optional. Shopify builds one for carriers it recognises."
        placeholder="https://"
        maxLength={500}
      />
      <Toggle
        label="Email the customer"
        name="notify"
        checked={notify}
        onChange={(c) => setNotify(c)}
        hint="Sends Shopify's shipping confirmation with the tracking link."
      />
      <div className="dfo-form__actions">
        <Button variant="ghost" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" icon="truck" loading={busy}>
          Fulfil order
        </Button>
      </div>
    </form>
  );
}

function ManualForm({
  order,
  lines,
  busy,
  onSubmit,
  onCancel,
}: {
  order: SupplierOrderView;
  lines: ManualPurchaseLine[];
  busy: boolean;
  onSubmit: (ids: string) => void;
  onCancel: () => void;
}) {
  const [ids, setIds] = useState("");
  const [touched, setTouched] = useState(false);
  const cleaned = ids
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const valid = cleaned.length > 0 && cleaned.every((s) => /^[A-Za-z0-9-]{3,64}$/.test(s));
  const error = touched && !valid ? "Add the order number from each supplier, separated by commas." : undefined;
  const a = order.shipping;

  return (
    <form
      className="dfo-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (valid) onSubmit(cleaned.join(","));
      }}
    >
      <p className="df-muted dfo-form__lede">
        Buy these items on the supplier&rsquo;s site using the address below, then paste the supplier order numbers so
        DropFlow can follow them.
      </p>
      <ul className="dfo-manual">
        {lines.map((l, i) => {
          const url = safeHttpUrl(l.sourceUrl);
          return (
            <li key={`${l.sourceUrl}-${i}`} className="dfo-manual__item">
              <div className="dfo-manual__main">
                <div className="dfo-line__title df-clamp-2">{l.title}</div>
                <div className="dfo-line__meta">
                  <SourceBadge source={l.source} />
                  <span className="df-subtle df-truncate">
                    {l.variantTitle ? `${l.variantTitle} · ` : ""}
                    <span className="df-num">&times;{l.quantity}</span>
                  </span>
                </div>
              </div>
              {url ? (
                <Button size="sm" variant="secondary" iconEnd="external" href={url} external>
                  Open
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {a?.address1 ? (
        <div className="dfo-copyaddr">
          <div className="df-eyebrow">Ship to</div>
          <address className="dfo-shipto__addr">
            <strong>{a.name}</strong>
            {addressLines(a).map((l, i) => (
              <span key={i}>{l}</span>
            ))}
            {a.phone ? <span className="df-num">{a.phone}</span> : null}
          </address>
          <CopyChip value={[a.name, ...addressLines(a), a.phone ?? ""].filter(Boolean).join("\n")} label="address" />
        </div>
      ) : null}
      <TextField
        label="Supplier order numbers"
        name="supplierOrderIds"
        value={ids}
        onChange={(e) => setIds(e.currentTarget.value)}
        error={error}
        hint="Separate several with commas."
        autoComplete="off"
        spellCheck={false}
        maxLength={500}
      />
      <div className="dfo-form__actions">
        <Button variant="ghost" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" icon="check" loading={busy}>
          Mark as placed
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function OrdersView({
  orders,
  aliexpressConnected,
  currency: shopCurrency = "USD",
  pending = {},
  manualPurchases = {},
  notices = {},
  onPlace,
  onMarkPlaced,
  onRefresh,
  onFulfill,
  onRetry,
  onDismissNotice,
  loading = false,
  now: initialNow,
  settingsHref = "/app/settings",
  productsHref = "/app/products",
  initialTab,
  autoOrderLocked = false,
  billingHref = "/app/billing",
}: OrdersViewProps) {
  const now = useNow(initialNow);
  const list = orders ?? [];

  const counts = useMemo(() => {
    const c: Record<OrderStatus, number> = { pending: 0, placed: 0, shipped: 0, failed: 0 };
    for (const o of list) if (o.status in c) c[o.status] += 1;
    return c;
  }, [list]);

  const [tab, setTab] = useState<OrderStatus>(() => {
    if (initialTab) return initialTab;
    return TAB_ORDER.find((s) => list.some((o) => o.status === s)) ?? "pending";
  });
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState<DrawerState>(null);

  // Open the manual-purchase drawer when "place" hands back lines to buy by hand.
  const seenManual = useRef<Set<string>>(new Set(Object.keys(manualPurchases)));
  useEffect(() => {
    for (const id of Object.keys(manualPurchases)) {
      if (!seenManual.current.has(id) && manualPurchases[id]?.length) {
        seenManual.current.add(id);
        setDrawer({ mode: "manual", id });
        return;
      }
    }
  }, [manualPurchases]);

  // Close the drawer once its action succeeds (the order moves status).
  const drawerOrder = drawer ? list.find((o) => o.id === drawer.id) ?? null : null;
  useEffect(() => {
    if (!drawer) return;
    if (!drawerOrder) {
      setDrawer(null);
      return;
    }
    if (drawer.mode === "tracking" && drawerOrder.status === "shipped") setDrawer(null);
    if (drawer.mode === "manual" && drawerOrder.status === "placed") setDrawer(null);
  }, [drawer, drawerOrder]);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => list.filter((o) => o.status === tab && matchesQuery(o, q)), [list, tab, q]);

  const totals = useMemo(() => {
    const active = list.filter((o) => o.status !== "failed");
    const cost = active.reduce((s, o) => s + o.totalCost, 0);
    const revenue = active.reduce((s, o) => s + o.totalRevenue, 0);
    return {
      cost,
      margin: revenue > 0 ? (revenue - cost) / revenue : 0,
      currency: list[0]?.currency ?? shopCurrency,
      toPlace: counts.pending + counts.failed,
      awaitingTracking: list.filter((o) => o.status === "placed" && !hasTracking(o)).length,
    };
  }, [list, counts, shopCurrency]);

  const pendingAliExpress = useMemo(
    () => list.filter((o) => o.status === "pending" && o.lines.some((l) => l.source === "aliexpress")).length,
    [list],
  );

  const openTracking = useCallback((id: string) => setDrawer({ mode: "tracking", id }), []);
  const openManual = useCallback((id: string) => setDrawer({ mode: "manual", id }), []);
  const closeDrawer = useCallback(() => setDrawer(null), []);

  const header = (
    <PageHeader
      eyebrow="Fulfilment"
      title="Orders"
      subtitle="Place supplier orders, follow them, and send tracking to your customers."
      actions={
        aliexpressConnected ? (
          <Badge tone="success" dot>
            AliExpress connected
          </Badge>
        ) : (
          <Button variant="secondary" icon="key" href={settingsHref}>
            Connect AliExpress
          </Button>
        )
      }
    />
  );

  if (loading) {
    return (
      <MotionPage className="dfo">
        {header}
        <div className="df-grid df-grid--4 dfo-stats">
          {[0, 1, 2, 3].map((i) => (
            <GlassCard key={i} padding="md">
              <Skeleton width={90} height={12} />
              <div style={{ height: 10 }} />
              <Skeleton width={120} height={28} />
            </GlassCard>
          ))}
        </div>
        <Skeleton width={380} height={36} radius={999} />
        <div className="dfo-list">
          <OrderCardSkeleton />
          <OrderCardSkeleton />
        </div>
      </MotionPage>
    );
  }

  if (!list.length) {
    return (
      <MotionPage className="dfo">
        {header}
        <GlassCard padding="lg">
          <EmptyState
            art="orders"
            title="No supplier orders yet"
            body="When a customer buys a product you imported, the order lands here ready to place with the supplier in one click."
            action={
              <div className="df-row">
                <Button variant="primary" href={productsHref} iconEnd="arrow-right">
                  Review your products
                </Button>
                {!aliexpressConnected ? (
                  <Button variant="ghost" href={settingsHref} icon="key">
                    Connect AliExpress
                  </Button>
                ) : null}
              </div>
            }
          />
        </GlassCard>
      </MotionPage>
    );
  }

  const busyDrawer = drawer ? pending[drawer.id] : undefined;
  const manualLinesFor = (o: SupplierOrderView): ManualPurchaseLine[] => {
    const fromServer = manualPurchases[o.id];
    if (fromServer?.length) return fromServer;
    const nonAe = o.lines.filter((l) => l.source !== "aliexpress");
    const use = nonAe.length && o.status !== "failed" ? nonAe : o.lines;
    return use.map((l) => ({
      title: l.title,
      variantTitle: l.variantTitle,
      quantity: l.quantity,
      source: l.source,
      sourceUrl: l.sourceUrl,
      cost: l.cost,
    }));
  };

  return (
    <MotionPage className="dfo">
      {header}

      <section className="df-grid df-grid--4 dfo-stats" aria-label="Order summary">
        <GlassCard padding="md">
          <Stat label="To place" value={totals.toPlace} hint={counts.failed ? `${counts.failed} ${counts.failed === 1 ? "needs" : "need"} a retry` : "Ready for the supplier"} />
        </GlassCard>
        <GlassCard padding="md">
          <Stat label="Awaiting tracking" value={totals.awaitingTracking} hint="Placed with suppliers" />
        </GlassCard>
        <GlassCard padding="md">
          <Stat label="Supplier spend" value={totals.cost} format="currency" currency={totals.currency} hint="Across open and shipped orders" />
        </GlassCard>
        <GlassCard padding="md">
          <Stat label="Gross margin" value={totals.margin} format="percent" hint="After supplier cost" />
        </GlassCard>
      </section>

      <div className="dfo-toolbar">
        <Tabs
          label="Filter orders by status"
          value={tab}
          onChange={(id) => setTab(id as OrderStatus)}
          tabs={TAB_ORDER.map((s) => ({ id: s, label: TAB_LABEL[s], count: counts[s] }))}
        />
        <TextField
          className="dfo-search"
          label="Search orders"
          labelHidden
          name="q"
          type="search"
          placeholder="Order, customer or tracking"
          prefix={<Icon name="search" size={14} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </div>

      {autoOrderLocked && tab === "pending" && pendingAliExpress > 0 ? (
        <AutoOrderHint count={pendingAliExpress} billingHref={billingHref} />
      ) : null}

      <AnimatePresence mode="wait" initial={false}>
        {visible.length ? (
          <Stagger key={`list-${tab}`} className="dfo-list" as="section" aria-label={`${TAB_LABEL[tab]} orders`}>
            <AnimatePresence initial={false}>
              {visible.map((o) => (
                <StaggerItem key={o.id}>
                  <OrderCard
                    order={o}
                    now={now}
                    aliexpressConnected={aliexpressConnected}
                    busy={pending[o.id]}
                    notice={notices[o.id]}
                    settingsHref={settingsHref}
                    onPlace={onPlace}
                    onRefresh={onRefresh}
                    onRetry={onRetry}
                    onOpenTracking={openTracking}
                    onOpenManual={openManual}
                    onDismissNotice={onDismissNotice}
                  />
                </StaggerItem>
              ))}
            </AnimatePresence>
          </Stagger>
        ) : (
          <motion.div
            key={`empty-${tab}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={spring}
          >
            <GlassCard padding="lg" className="dfo-tab-empty">
              <span className="dfo-tab-empty__icon" aria-hidden="true">
                <Icon name={q ? "search" : tab === "shipped" ? "truck" : tab === "failed" ? "check" : "box"} size={20} />
              </span>
              <h3 className="df-h4">{q ? "No matching orders" : TAB_EMPTY[tab].title}</h3>
              <p className="df-muted">
                {q ? `Nothing in ${TAB_LABEL[tab].toLowerCase()} matches “${query.trim()}”.` : TAB_EMPTY[tab].body}
              </p>
              {q ? (
                <Button variant="ghost" size="sm" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              ) : null}
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>

      <Drawer
        open={Boolean(drawer && drawerOrder)}
        onClose={closeDrawer}
        eyebrow={drawerOrder ? `Order ${drawerOrder.orderName}` : undefined}
        title={drawer?.mode === "manual" ? "Buy from the supplier" : "Add tracking"}
      >
        {drawer && drawerOrder ? (
          drawer.mode === "tracking" ? (
            <TrackingForm
              key={drawerOrder.id}
              order={drawerOrder}
              busy={busyDrawer === "fulfill"}
              onCancel={closeDrawer}
              onSubmit={(t) => onFulfill?.(drawerOrder.id, t)}
            />
          ) : (
            <ManualForm
              key={drawerOrder.id}
              order={drawerOrder}
              lines={manualLinesFor(drawerOrder)}
              busy={busyDrawer === "markPlaced"}
              onCancel={closeDrawer}
              onSubmit={(ids) => onMarkPlaced?.(drawerOrder.id, ids)}
            />
          )
        ) : null}
      </Drawer>
    </MotionPage>
  );
}

export default OrdersView;

// ---------------------------------------------------------------------------
// Pro hint: auto-order is locked on Starter. Shown at the moment of need (pending
// AliExpress orders), dismissible for 7 days, never blocks placing by hand.
// ---------------------------------------------------------------------------

const HINT_KEY = "df:nudge:auto-order";
const HINT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

function LockGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="9" width="11" height="8" rx="2" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </svg>
  );
}

function AutoOrderHint({ count, billingHref }: { count: number; billingHref: string }) {
  const reduced = useReducedMotion() ?? false;
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      const until = Number(window.localStorage.getItem(HINT_KEY) ?? 0);
      setHidden(Number.isFinite(until) && until > Date.now());
    } catch {
      setHidden(false);
    }
  }, []);

  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(HINT_KEY, String(Date.now() + HINT_SNOOZE_MS));
    } catch {
      /* storage unavailable: hide for this visit only */
    }
  };

  return (
    <AnimatePresence initial={false}>
      {hidden ? null : (
        <motion.aside
          key="hint"
          className="dfo-prohint"
          aria-label="Auto-order is a Pro feature"
          initial={{ opacity: 0, y: reduced ? 0 : 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, height: 0, marginTop: 0 }}
          transition={spring}
        >
          <span className="dfo-prohint__icon">
            <LockGlyph size={18} />
          </span>
          <div className="dfo-prohint__text">
            <span className="dfo-prohint__title">
              Auto-order on AliExpress <Badge tone="accent">Pro</Badge>
            </span>
            <p className="dfo-prohint__body">
              With Pro, new AliExpress orders are placed as soon as a customer pays, so they never wait for you.
              Right now {count === 1 ? "1 order is" : `${formatNumber(count)} orders are`} waiting to be placed by hand.
            </p>
          </div>
          <div className="dfo-prohint__actions">
            <Button variant="ghost" size="sm" onClick={dismiss}>
              Not now
            </Button>
            <Button variant="outline" size="sm" href={billingHref} iconEnd="arrow-right">
              Unlock with Pro
            </Button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export const previewProps: OrdersViewProps = {
  orders: mockOrders,
  aliexpressConnected: true,
  currency: "USD",
  now: MOCK_NOW.toISOString(),
  pending: {},
  notices: {},
  onPlace: () => undefined,
  onMarkPlaced: () => undefined,
  onRefresh: () => undefined,
  onFulfill: () => undefined,
  onRetry: () => undefined,
  onDismissNotice: () => undefined,
};
