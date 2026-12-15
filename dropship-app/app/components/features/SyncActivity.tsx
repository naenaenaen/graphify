// Compact, animated feed of recent supplier sync events (cost moves, stock).
//
// Pure presentational component: pass plain events (e.g. mapped from
// syncShop()/syncProduct() results). Newest first is expected; the component
// does not sort. Add `...syncActivityLinks()` to the host route's `links`.

import { useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import syncActivityStyles from "../../styles/features/sync-activity.css?url";

export function syncActivityLinks() {
  return [{ rel: "stylesheet", href: syncActivityStyles }];
}

export type SyncEventKind = "cost" | "out_of_stock" | "back_in_stock";

export interface SyncActivityEvent {
  /** Stable key (e.g. `${productId}:${sourceSkuId}:${at}`). */
  id: string;
  kind?: SyncEventKind; // default "cost"
  productTitle: string;
  variantTitle?: string;
  currency?: string;
  oldCost?: number;
  newCost?: number;
  /** New selling price after repricing, if it changed. */
  newPrice?: number;
  /** ISO string or Date of when the sync saw the change. */
  at: string | Date;
  href?: string;
}

export interface SyncActivityProps {
  events: SyncActivityEvent[];
  /** Max rows shown. Default 8. */
  limit?: number;
  title?: string;
  emptyText?: string;
  className?: string;
}

const spring = { type: "spring", stiffness: 380, damping: 32, mass: 0.8 } as const;

function money(n: number, currency = "USD") {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

function pct(oldCost: number, newCost: number) {
  if (!oldCost) return null;
  const p = ((newCost - oldCost) / oldCost) * 100;
  return `${p > 0 ? "+" : ""}${p.toFixed(Math.abs(p) < 10 ? 1 : 0)}%`;
}

function relativeTime(at: string | Date, now: number) {
  const t = typeof at === "string" ? Date.parse(at) : at.getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

function Arrow({ dir }: { dir: "up" | "down" }) {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
      <path
        d={dir === "up" ? "M8 13V3.5M3.75 7.5 8 3.25l4.25 4.25" : "M8 3v9.5M3.75 8.5 8 12.75l4.25-4.25"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Dot() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="3.25" fill="currentColor" />
    </svg>
  );
}

interface Row {
  e: SyncActivityEvent;
  tone: "success" | "critical" | "neutral";
  icon: "up" | "down" | "dot";
  label: string;
  detail: string;
  srText: string;
}

function describe(e: SyncActivityEvent): Row {
  const kind = e.kind ?? "cost";
  const cur = e.currency ?? "USD";
  if (kind === "out_of_stock") {
    return { e, tone: "critical", icon: "dot", label: "Sold out", detail: "Supplier stock at zero", srText: "sold out at supplier" };
  }
  if (kind === "back_in_stock") {
    return { e, tone: "success", icon: "dot", label: "In stock", detail: "Supplier restocked", srText: "back in stock" };
  }
  const oldCost = e.oldCost ?? 0;
  const newCost = e.newCost ?? 0;
  const up = newCost > oldCost;
  // A cost rise squeezes margin (critical); a drop widens it (success).
  const change = pct(oldCost, newCost);
  return {
    e,
    tone: up ? "critical" : "success",
    icon: up ? "up" : "down",
    label: change ?? money(newCost - oldCost, cur),
    detail:
      `${money(oldCost, cur)} → ${money(newCost, cur)}` +
      (e.newPrice != null ? ` · sells at ${money(e.newPrice, cur)}` : ""),
    srText: `cost ${up ? "up" : "down"} from ${money(oldCost, cur)} to ${money(newCost, cur)}`,
  };
}

export function SyncActivity({
  events,
  limit = 8,
  title = "Supplier activity",
  emptyText = "No supplier changes yet. Prices and stock are checked automatically.",
  className,
}: SyncActivityProps) {
  const reduce = useReducedMotion();
  const now = Date.now();
  const rows = useMemo(() => events.slice(0, limit).map(describe), [events, limit]);

  const rises = rows.filter((r) => r.icon === "up").length;
  const drops = rows.filter((r) => r.icon === "down").length;

  return (
    <section className={["df-sync", className].filter(Boolean).join(" ")} aria-label={title}>
      <header className="df-sync__head">
        <span className="df-sync__pulse" aria-hidden="true" />
        <h3 className="df-sync__title">{title}</h3>
        {rows.length > 0 && (
          <span className="df-sync__summary">
            {rises > 0 && (
              <span className="df-sync__chip df-sync__chip--critical">
                <Arrow dir="up" /> {rises}
              </span>
            )}
            {drops > 0 && (
              <span className="df-sync__chip df-sync__chip--success">
                <Arrow dir="down" /> {drops}
              </span>
            )}
          </span>
        )}
      </header>

      {rows.length === 0 ? (
        <motion.p
          className="df-sync__empty"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={spring}
        >
          {emptyText}
        </motion.p>
      ) : (
        // Explicit role keeps list semantics in Safari, which drops them for list-style: none.
        // eslint-disable-next-line jsx-a11y/no-redundant-roles
        <ul className="df-sync__list" role="list">
          <AnimatePresence initial={true} mode="popLayout">
            {rows.map((r, i) => {
              const Wrapper = r.e.href ? "a" : "div";
              return (
                <motion.li
                  key={r.e.id}
                  layout={!reduce}
                  className={`df-sync__item df-sync__item--${r.tone}`}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6, filter: "blur(2px)" }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.98, transition: { duration: 0.16 } }}
                  transition={{ ...spring, delay: reduce ? 0 : Math.min(i, 8) * 0.04 }}
                >
                  <Wrapper className="df-sync__row" {...(r.e.href ? { href: r.e.href } : {})}>
                    <motion.span
                      className="df-sync__icon"
                      initial={reduce ? false : { scale: 0.6, rotate: r.icon === "up" ? -20 : r.icon === "down" ? 20 : 0 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: "spring", stiffness: 520, damping: 22, delay: reduce ? 0 : Math.min(i, 8) * 0.04 + 0.06 }}
                    >
                      {r.icon === "dot" ? <Dot /> : <Arrow dir={r.icon} />}
                    </motion.span>
                    <span className="df-sync__text">
                      <span className="df-sync__product" title={r.e.productTitle}>
                        {r.e.productTitle}
                      </span>
                      <span className="df-sync__meta">
                        {r.e.variantTitle && r.e.variantTitle !== "Default" ? `${r.e.variantTitle} · ` : ""}
                        {r.detail}
                      </span>
                    </span>
                    <span className="df-sync__side">
                      <span className="df-sync__delta">{r.label}</span>
                      <time className="df-sync__time" dateTime={new Date(r.e.at).toISOString()}>
                        {relativeTime(r.e.at, now)}
                      </time>
                    </span>
                    <span className="df-sync__sr">{r.srText}</span>
                  </Wrapper>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
}

/** Map syncProduct()/syncShop() results into feed events. */
export function syncEventsFrom(
  result: {
    costChanges?: {
      productId: string;
      productTitle: string;
      sourceSkuId: string;
      variantTitle: string;
      currency: string;
      oldCost: number;
      newCost: number;
      newPrice: number;
    }[];
    outOfStock?: { productId: string; productTitle: string; sourceSkuId: string; variantTitle: string }[];
    backInStock?: { productId: string; productTitle: string; sourceSkuId: string; variantTitle: string }[];
  },
  at: string | Date = new Date(),
): SyncActivityEvent[] {
  const stamp = typeof at === "string" ? at : at.toISOString();
  return [
    ...(result.costChanges ?? []).map((c) => ({
      id: `cost:${c.productId}:${c.sourceSkuId}:${stamp}`,
      kind: "cost" as const,
      productTitle: c.productTitle,
      variantTitle: c.variantTitle,
      currency: c.currency,
      oldCost: c.oldCost,
      newCost: c.newCost,
      newPrice: c.newPrice,
      at: stamp,
    })),
    ...(result.outOfStock ?? []).map((s) => ({
      id: `oos:${s.productId}:${s.sourceSkuId}:${stamp}`,
      kind: "out_of_stock" as const,
      productTitle: s.productTitle,
      variantTitle: s.variantTitle,
      at: stamp,
    })),
    ...(result.backInStock ?? []).map((s) => ({
      id: `bis:${s.productId}:${s.sourceSkuId}:${stamp}`,
      kind: "back_in_stock" as const,
      productTitle: s.productTitle,
      variantTitle: s.variantTitle,
      at: stamp,
    })),
  ];
}
