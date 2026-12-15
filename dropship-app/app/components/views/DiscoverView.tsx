import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Badge,
  Button,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  Skeleton,
} from "../ui";
import { sellingPrice, type PricingRules } from "../../lib/pricing";
import "../../styles/features/discover.css";

// Plain shapes so the view stays pure (mirrors aliexpress-discover.server.ts).
export interface DiscoverItem {
  productId: string;
  title: string;
  image: string | null;
  price: number;
  originalPrice: number | null;
  currency: string;
  orders: number;
  rating: number | null;
  url: string;
}

export type DiscoverSortValue =
  | "orders,desc"
  | "comments,desc"
  | "min_price,asc"
  | "min_price,desc";

export interface DiscoverQuery {
  q: string;
  sort: DiscoverSortValue;
  minPrice: number | null;
  maxPrice: number | null;
  page: number;
}

export type AddStatus = "idle" | "adding" | "added" | "error";

export interface DiscoverViewProps {
  /** Why discovery is unavailable, or null when AliExpress is connected. */
  locked: "app-not-configured" | "not-connected" | null;
  rules: PricingRules;
  currency: string;
  shipToCountry: string;
  query: DiscoverQuery;
  items: DiscoverItem[];
  total: number | null;
  hasMore: boolean;
  error: string | null;
  /** "replace" while a new search runs, "append" while loading more. */
  loading: "replace" | "append" | null;
  addStatus: Record<string, AddStatus>;
  onSearch: (query: DiscoverQuery) => void;
  onLoadMore: () => void;
  onRetry: () => void;
  onAdd: (productId: string) => void;
}

const SPRING = { type: "spring", stiffness: 380, damping: 32, mass: 0.8 } as const;
const GENTLE = { type: "spring", stiffness: 220, damping: 28 } as const;

export const TRENDING_NICHES = [
  "Pet accessories",
  "Kitchen gadgets",
  "Phone accessories",
  "Home decor",
  "Fitness gear",
  "Beauty tools",
  "LED lighting",
  "Car accessories",
  "Baby essentials",
  "Minimalist jewelry",
];

const SORTS: { value: DiscoverSortValue; label: string }[] = [
  { value: "orders,desc", label: "Best selling" },
  { value: "comments,desc", label: "Most reviewed" },
  { value: "min_price,asc", label: "Price: low" },
  { value: "min_price,desc", label: "Price: high" },
];

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function compact(n: number) {
  return new Intl.NumberFormat("en-US", {
    notation: n >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(n);
}

/** Estimated margin from the shop's pricing rules (before shipping and fees). */
export function estimateMargin(cost: number, rules: PricingRules) {
  const sell = sellingPrice(cost, rules);
  if (!cost || !sell) return null;
  const profit = Math.round((sell - cost) * 100) / 100;
  return { sell, profit, percent: Math.round((profit / sell) * 100) };
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function DiscoverView(props: DiscoverViewProps) {
  if (props.locked) {
    return (
      <MotionPage>
        <PageHeader
          eyebrow="Discover"
          title="Find winning products"
          subtitle="Search AliExpress and add products to your import list without leaving DropFlow."
        />
        <LockedState reason={props.locked} />
      </MotionPage>
    );
  }
  return <DiscoverBody {...props} />;
}

function DiscoverBody({
  rules,
  currency,
  shipToCountry,
  query,
  items,
  total,
  hasMore,
  error,
  loading,
  addStatus,
  onSearch,
  onLoadMore,
  onRetry,
  onAdd,
}: DiscoverViewProps) {
  const [text, setText] = useState(query.q);
  const [min, setMin] = useState(query.minPrice?.toString() ?? "");
  const [max, setMax] = useState(query.maxPrice?.toString() ?? "");
  const [priceError, setPriceError] = useState<string | null>(null);

  // Keep inputs in step when the query changes from outside (chips, retry).
  useEffect(() => setText(query.q), [query.q]);

  function readPrices(): { minPrice: number | null; maxPrice: number | null } | null {
    const parse = (s: string) => (s.trim() === "" ? null : Number(s));
    const minPrice = parse(min);
    const maxPrice = parse(max);
    for (const v of [minPrice, maxPrice]) {
      if (v !== null && (!Number.isFinite(v) || v < 0)) {
        setPriceError("Prices must be positive numbers.");
        return null;
      }
    }
    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
      setPriceError("The minimum price is higher than the maximum.");
      return null;
    }
    setPriceError(null);
    return { minPrice, maxPrice };
  }

  function submit(next: Partial<DiscoverQuery>) {
    const prices = readPrices();
    if (!prices) return;
    onSearch({ ...query, ...prices, ...next, page: 1 });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit({ q: text.trim() });
  }

  const isFeed = !query.q;
  const replacing = loading === "replace";

  return (
    <MotionPage>
      <PageHeader
        eyebrow="Discover"
        title="Find winning products"
        subtitle="Search AliExpress, compare demand and margin, and add products to your import list in one click."
        actions={
          <Badge tone="neutral">
            Ships to {shipToCountry} · {currency}
          </Badge>
        }
      />

      <GlassCard padding="lg" className="df-discover-hero">
        <form className="df-discover-search" onSubmit={onSubmit} role="search">
          <span className="df-discover-search__icon" aria-hidden>
            <Icon name="search" />
          </span>
          <input
            className="df-discover-search__input"
            type="search"
            name="q"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search products, e.g. magnetic phone mount"
            aria-label="Search AliExpress products"
            maxLength={120}
            autoComplete="off"
            enterKeyHint="search"
          />
          <Button type="submit" variant="primary" loading={replacing && !!text.trim()}>
            Search
          </Button>
        </form>

        <div className="df-discover-chips" role="group" aria-label="Trending niches">
          <Chip
            active={isFeed}
            onClick={() => {
              setText("");
              submit({ q: "" });
            }}
            icon
          >
            Bestsellers
          </Chip>
          {TRENDING_NICHES.map((niche) => (
            <Chip
              key={niche}
              active={query.q.toLowerCase() === niche.toLowerCase()}
              onClick={() => {
                setText(niche);
                submit({ q: niche });
              }}
            >
              {niche}
            </Chip>
          ))}
        </div>
      </GlassCard>

      <div className="df-discover-toolbar">
        <SortControl value={query.sort} onChange={(sort) => submit({ sort })} />
        <form
          className="df-discover-price"
          onSubmit={(e) => {
            e.preventDefault();
            submit({});
          }}
        >
          <PriceInput label="Min price" value={min} onChange={setMin} currency={currency} />
          <span className="df-discover-price__dash" aria-hidden>
            –
          </span>
          <PriceInput label="Max price" value={max} onChange={setMax} currency={currency} />
          <Button type="submit" variant="secondary" size="sm">
            Apply
          </Button>
          {(query.minPrice !== null || query.maxPrice !== null) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setMin("");
                setMax("");
                setPriceError(null);
                onSearch({ ...query, minPrice: null, maxPrice: null, page: 1 });
              }}
            >
              Clear
            </Button>
          )}
        </form>
      </div>
      <AnimatePresence>
        {priceError && (
          <motion.p
            key="price-error"
            className="df-discover-price__error"
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {priceError}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="df-discover-results-head">
        <h2 className="df-h3">
          {isFeed ? "Bestsellers right now" : <>Results for “{query.q}”</>}
        </h2>
        {!replacing && items.length > 0 && (
          <span className="df-discover-results-head__count df-tabular">
            {total !== null && total > items.length
              ? `${compact(items.length)} of ${compact(total)}`
              : `${compact(items.length)} products`}
          </span>
        )}
      </div>

      {error && !replacing ? (
        <ErrorPanel message={error} onRetry={onRetry} />
      ) : replacing ? (
        <SkeletonGrid />
      ) : items.length === 0 ? (
        <NoResults isFeed={isFeed} filtered={query.minPrice !== null || query.maxPrice !== null} />
      ) : (
        <>
          <ul className="df-discover-grid">
            <AnimatePresence initial>
              {items.map((item, i) => (
                <ProductCard
                  key={item.productId}
                  item={item}
                  index={i % 20}
                  rules={rules}
                  status={addStatus[item.productId] ?? "idle"}
                  onAdd={onAdd}
                />
              ))}
            </AnimatePresence>
          </ul>
          {loading === "append" && <SkeletonGrid count={4} />}
          <LoadMore hasMore={hasMore} loading={loading === "append"} onLoadMore={onLoadMore} />
        </>
      )}
    </MotionPage>
  );
}

// ---------------------------------------------------------------------------
// Search pieces
// ---------------------------------------------------------------------------

function Chip({
  active,
  onClick,
  children,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
  icon?: boolean;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      className={`df-discover-chip${active ? " df-discover-chip--active" : ""}`}
      aria-pressed={active}
      onClick={onClick}
      whileTap={reduce ? undefined : { scale: 0.96 }}
      transition={SPRING}
    >
      {active && (
        <motion.span
          layoutId={reduce ? undefined : "df-discover-chip-active"}
          className="df-discover-chip__bg"
          transition={SPRING}
          aria-hidden
        />
      )}
      <span className="df-discover-chip__label">
        {icon && <Icon name="sparkle" />}
        {children}
      </span>
    </motion.button>
  );
}

function SortControl({
  value,
  onChange,
}: {
  value: DiscoverSortValue;
  onChange: (v: DiscoverSortValue) => void;
}) {
  const reduce = useReducedMotion();
  return (
    <div className="df-discover-sort" role="radiogroup" aria-label="Sort results">
      {SORTS.map((s) => {
        const active = s.value === value;
        return (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={`df-discover-sort__opt${active ? " df-discover-sort__opt--active" : ""}`}
            onClick={() => !active && onChange(s.value)}
          >
            {active && (
              <motion.span
                layoutId={reduce ? undefined : "df-discover-sort-pill"}
                className="df-discover-sort__pill"
                transition={SPRING}
                aria-hidden
              />
            )}
            <span className="df-discover-sort__label">{s.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function PriceInput({
  label,
  value,
  onChange,
  currency,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  currency: string;
}) {
  const id = useId();
  return (
    <label className="df-discover-price__field" htmlFor={id}>
      <span className="df-discover-price__prefix" aria-hidden>
        {currency}
      </span>
      <input
        id={id}
        className="df-discover-price__input df-tabular"
        inputMode="decimal"
        placeholder={label.startsWith("Min") ? "Min" : "Max"}
        aria-label={`${label} (${currency})`}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
      />
    </label>
  );
}

// ---------------------------------------------------------------------------
// Product card
// ---------------------------------------------------------------------------

function ProductCard({
  item,
  index,
  rules,
  status,
  onAdd,
}: {
  item: DiscoverItem;
  index: number;
  rules: PricingRules;
  status: AddStatus;
  onAdd: (productId: string) => void;
}) {
  const reduce = useReducedMotion();
  const margin = useMemo(() => estimateMargin(item.price, rules), [item.price, rules]);
  const [imgFailed, setImgFailed] = useState(false);
  const discount =
    item.originalPrice && item.originalPrice > item.price
      ? Math.round((1 - item.price / item.originalPrice) * 100)
      : 0;

  return (
    <motion.li
      layout={!reduce}
      className={`df-discover-card${status === "added" ? " df-discover-card--added" : ""}`}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={{ opacity: 0 }}
      transition={{ ...GENTLE, delay: reduce ? 0 : index * 0.04 }}
      whileHover={reduce ? undefined : { y: -2 }}
    >
      <a
        className="df-discover-card__media"
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${item.title} on AliExpress`}
      >
        {item.image && !imgFailed ? (
          <img
            src={item.image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="df-discover-card__fallback" aria-hidden>
            <Icon name="box" />
          </span>
        )}
        {discount >= 5 && (
          <span className="df-discover-card__discount df-tabular">−{discount}%</span>
        )}
        <span className="df-discover-card__open" aria-hidden>
          <Icon name="external" />
        </span>
      </a>

      <div className="df-discover-card__body">
        <h3 className="df-discover-card__title df-clamp-2" title={item.title}>
          {item.title}
        </h3>

        <div className="df-discover-card__price df-tabular">
          <span className="df-discover-card__cost">{money(item.price, item.currency)}</span>
          {item.originalPrice && item.originalPrice > item.price && (
            <s className="df-discover-card__was">{money(item.originalPrice, item.currency)}</s>
          )}
        </div>

        <div className="df-discover-card__meta">
          <Stars rating={item.rating} />
          <span className="df-discover-card__orders df-tabular">
            {item.orders > 0 ? `${compact(item.orders)} orders` : "New listing"}
          </span>
        </div>

        {margin ? (
          <div
            className="df-discover-card__margin"
            title="Estimated with your pricing rules, before shipping and fees"
          >
            <span>
              Sell at <strong className="df-tabular">{money(margin.sell, item.currency)}</strong>
            </span>
            <span className="df-discover-card__profit df-tabular">
              +{money(margin.profit, item.currency)} · {margin.percent}%
            </span>
          </div>
        ) : (
          <div className="df-discover-card__margin df-discover-card__margin--na">
            Price unavailable
          </div>
        )}

        <AddButton status={status} onClick={() => onAdd(item.productId)} />
      </div>
    </motion.li>
  );
}

function AddButton({ status, onClick }: { status: AddStatus; onClick: () => void }) {
  const reduce = useReducedMotion();
  const label =
    status === "adding"
      ? "Adding…"
      : status === "added"
        ? "In import list"
        : status === "error"
          ? "Try again"
          : "Add to import list";

  return (
    <motion.button
      type="button"
      className={`df-discover-add df-discover-add--${status}`}
      onClick={onClick}
      disabled={status === "adding" || status === "added"}
      aria-live="polite"
      whileTap={reduce || status !== "idle" ? undefined : { scale: 0.98 }}
      layout={!reduce}
      transition={SPRING}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={status}
          className="df-discover-add__inner"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.9 }}
          transition={SPRING}
        >
          {status === "adding" ? (
            <span className="df-discover-add__spinner" aria-hidden />
          ) : status === "added" ? (
            <motion.span
              className="df-discover-add__check"
              initial={reduce ? false : { scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 520, damping: 22 }}
              aria-hidden
            >
              <Icon name="check" />
            </motion.span>
          ) : status === "error" ? (
            <Icon name="refresh" />
          ) : (
            <Icon name="plus" />
          )}
          {label}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}

function Stars({ rating }: { rating: number | null }) {
  if (rating === null) {
    return <span className="df-discover-stars df-discover-stars--none">No reviews yet</span>;
  }
  const pct = Math.max(0, Math.min(100, (rating / 5) * 100));
  return (
    <span className="df-discover-stars" aria-label={`Rated ${rating.toFixed(1)} out of 5`}>
      <span className="df-discover-stars__track" aria-hidden>
        <StarRow />
        <span className="df-discover-stars__fill" style={{ width: `${pct}%` }}>
          <StarRow />
        </span>
      </span>
      <span className="df-discover-stars__value df-tabular" aria-hidden>
        {rating.toFixed(1)}
      </span>
    </span>
  );
}

function StarRow() {
  return (
    <svg viewBox="0 0 70 12" width="70" height="12" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <path
          key={i}
          transform={`translate(${i * 14.5} 0)`}
          d="M6 .6l1.6 3.4 3.7.5-2.7 2.6.7 3.7L6 9.1 2.7 10.8l.7-3.7L.7 4.5l3.7-.5z"
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

function SkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <ul className="df-discover-grid" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="df-discover-card df-discover-card--skeleton">
          <Skeleton height={220} radius={12} />
          <div className="df-discover-card__body">
            <Skeleton height={14} width="90%" />
            <Skeleton height={14} width="60%" />
            <Skeleton height={20} width="40%" />
            <Skeleton height={36} radius={10} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function LoadMore({
  hasMore,
  loading,
  onLoadMore,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const latest = useRef(onLoadMore);
  latest.current = onLoadMore;

  // Infinite scroll: fetch the next page as the end of the grid comes into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || loading || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) latest.current();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loading]);

  if (!hasMore) {
    return <p className="df-discover-end">You’ve reached the end of these results.</p>;
  }
  return (
    <div ref={sentinel} className="df-discover-more">
      <Button variant="secondary" onClick={onLoadMore} loading={loading}>
        Load more
      </Button>
    </div>
  );
}

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <GlassCard padding="lg" className="df-discover-error">
      <div role="alert">
        <h3 className="df-h4">Couldn’t load products</h3>
        <p className="df-muted">{message}</p>
      </div>
      <Button variant="secondary" icon={<Icon name="refresh" />} onClick={onRetry}>
        Try again
      </Button>
    </GlassCard>
  );
}

function NoResults({ isFeed, filtered }: { isFeed: boolean; filtered: boolean }) {
  return (
    <GlassCard padding="lg" className="df-discover-empty">
      <DiscoverArt variant="empty" />
      <h3 className="df-h3">
        {isFeed ? "No bestsellers for this region yet" : "No products match that search"}
      </h3>
      <p className="df-muted">
        {filtered
          ? "Try widening the price range or clearing it."
          : "Try a broader keyword, or pick one of the trending niches above."}
      </p>
    </GlassCard>
  );
}

function LockedState({ reason }: { reason: "app-not-configured" | "not-connected" }) {
  const notConfigured = reason === "app-not-configured";
  return (
    <GlassCard padding="lg" className="df-discover-locked">
      <div className="df-discover-locked__art">
        <DiscoverArt variant="locked" />
      </div>
      <div className="df-discover-locked__copy">
        <span className="df-eyebrow">AliExpress</span>
        <h2 className="df-h2">
          {notConfigured ? "Discovery needs the AliExpress API" : "Connect AliExpress to discover products"}
        </h2>
        <p className="df-muted">
          {notConfigured
            ? "This DropFlow install has no AliExpress Open Platform app configured. Ask your administrator to set the AliExpress app key and secret, then connect your account in Settings."
            : "Link your AliExpress account to search millions of products, see bestsellers for your market, and add them to your import list with your pricing rules already applied."}
        </p>
        <ul className="df-discover-locked__points">
          <li>
            <Icon name="search" /> Search by keyword with prices for your shipping country
          </li>
          <li>
            <Icon name="sparkle" /> Curated bestseller feed, ranked by recent orders
          </li>
          <li>
            <Icon name="import" /> One-click import with every variant
          </li>
        </ul>
        <div className="df-discover-locked__actions">
          <Button href="/app/settings" variant="primary" icon={<Icon name="settings" />}>
            {notConfigured ? "Open settings" : "Connect AliExpress"}
          </Button>
          <Button href="/app/import" variant="ghost">
            Paste a link instead
          </Button>
        </div>
      </div>
    </GlassCard>
  );
}

/**
 * Small composed illustration: product tiles around a lens (or a lock).
 * Neutral-first per DESIGN.md: white tiles, grey fills, ink glyph. Static, no
 * floating loops; it reads correctly in light and dark through the tokens.
 */
function DiscoverArt({ variant }: { variant: "locked" | "empty" }) {
  const tiles = [
    { x: 28, y: 52, c: "var(--df-fill-quaternary)" },
    { x: 176, y: 40, c: "var(--df-hairline-strong)" },
    { x: 182, y: 112, c: "var(--df-fill-quaternary)" },
    { x: 40, y: 120, c: "var(--df-hairline-strong)" },
  ];
  return (
    <svg
      className={`df-discover-art df-discover-art--${variant}`}
      viewBox="0 0 240 180"
      role="presentation"
      aria-hidden
    >
      <ellipse
        cx="120"
        cy="92"
        rx="96"
        ry="38"
        fill="none"
        stroke="var(--df-hairline-strong)"
        strokeDasharray="2 5"
      />
      <ellipse cx="120" cy="92" rx="62" ry="24" fill="none" stroke="var(--df-hairline-strong)" />
      {tiles.map((t, i) => (
        <g key={i}>
          <rect
            x={t.x}
            y={t.y}
            width="34"
            height="34"
            rx="9"
            fill="var(--df-canvas-raised)"
            stroke="var(--df-hairline)"
          />
          <rect x={t.x + 7} y={t.y + 7} width="20" height="14" rx="4" fill={t.c} />
          <rect x={t.x + 7} y={t.y + 25} width="12" height="3" rx="1.5" fill="var(--df-ink-4)" fillOpacity=".5" />
        </g>
      ))}
      <g transform="translate(96 66)">
        <circle cx="22" cy="22" r="22" fill="var(--df-canvas-raised)" stroke="var(--df-hairline-strong)" />
        {variant === "locked" ? (
          <g fill="none" stroke="var(--df-ink)" strokeWidth="2" strokeLinecap="round">
            <rect x="13" y="20" width="18" height="14" rx="3.5" />
            <path d="M16.5 20v-3.5a5.5 5.5 0 0 1 11 0V20" />
            <circle cx="22" cy="27" r="1.4" fill="var(--df-ink)" stroke="none" />
          </g>
        ) : (
          <g fill="none" stroke="var(--df-ink)" strokeWidth="2" strokeLinecap="round">
            <circle cx="20" cy="20" r="8" />
            <path d="M26 26l6 6" />
          </g>
        )}
      </g>
    </svg>
  );
}

export default DiscoverView;

// ---------------------------------------------------------------------------
// Preview data for /preview/Discover (dev only). Illustrative catalogue rows.
// ---------------------------------------------------------------------------

const noop = () => {};
const previewItem = (
  productId: string,
  title: string,
  image: string,
  price: number,
  originalPrice: number | null,
  orders: number,
  rating: number | null,
): DiscoverItem => ({
  productId,
  title,
  image: `/mock/${image}.svg`,
  price,
  originalPrice,
  currency: "USD",
  orders,
  rating,
  url: `https://www.aliexpress.com/item/${productId}.html`,
});

export const previewProps: DiscoverViewProps = {
  locked: null,
  rules: { priceMultiplier: 2.4, priceFixedAdd: 1.5, compareAtMultiplier: 1.35, roundToCents: 99 },
  currency: "USD",
  shipToCountry: "US",
  query: { q: "Home decor", sort: "orders,desc", minPrice: null, maxPrice: null, page: 1 },
  items: [
    previewItem("1005006100000001", "Ceramic Pour-Over Mug, 350 ml", "mug", 6.4, 9.1, 4210, 4.8),
    previewItem("1005006100000002", "Minimal Arc Desk Lamp, Warm LED", "lamp", 18.9, null, 2380, 4.7),
    previewItem("1005006100000003", "Self-Watering Planter, Matte", "planter", 7.2, 10.5, 1960, 4.6),
    previewItem("1005006100000004", "Insulated Steel Bottle, 750 ml", "bottle", 5.8, null, 5120, 4.9),
    previewItem("1005006100000005", "Matte Stoneware Dinner Set, 12 Pieces", "stoneware", 32.5, 41.0, 640, 4.7),
    previewItem("1005006100000006", "Washed Linen Overshirt", "overshirt", 14.6, null, 1180, 4.5),
    previewItem("1005006100000007", "Wireless Earbuds with Case", "earbuds", 11.3, 16.9, 8740, 4.6),
    previewItem("1005006100000008", "Rolltop Laptop Backpack 20L", "backpack-sage", 21.4, null, 2210, 4.8),
    previewItem("1005006100000009", "Knit Everyday Sneaker", "sneaker", 16.2, 22.0, 3050, 4.5),
    previewItem("1005006100000010", "Smart Fitness Watch, 42 mm", "watch", 19.8, null, 6420, 4.6),
  ],
  total: 1240,
  hasMore: true,
  error: null,
  loading: null,
  addStatus: { "1005006100000004": "added" },
  onSearch: noop,
  onLoadMore: noop,
  onRetry: noop,
  onAdd: noop,
};
