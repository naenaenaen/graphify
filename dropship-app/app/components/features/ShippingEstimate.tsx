// Shipping estimate panel for the product editor.
//
// Loads live AliExpress delivery options from /app/api/freight for the chosen
// variant and destination, lists them as selectable rows (fastest and
// cheapest are badged), and shows the landed cost (item + shipping) and how
// the chosen method changes profit and margin at the current selling price.
//
// Purely presentational apart from the fetcher: the editor passes the current
// (possibly unsaved) variant prices so margin reflects what the merchant sees.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import {
  AnimatedNumber,
  Badge,
  Button,
  GlassCard,
  Icon,
  Select,
  Skeleton,
  cx,
  formatMoney,
  formatPercent,
  formatRelative,
  gentleSpring,
  spring,
  staggerContainerVariants,
  staggerItemVariants,
} from "../ui";
import type { FreightResult, ShippingOption } from "../../routes/app.api.freight";
import shippingStyles from "../../styles/features/shipping-estimate.css?url";

/** Add to the editor route's `links` export: `...shippingEstimateLinks()`. */
export function shippingEstimateLinks() {
  return [{ rel: "stylesheet", href: shippingStyles }];
}

/** Main dropshipping destinations, most common first after the shop default. */
export const SHIPPING_COUNTRIES: { value: string; label: string }[] = [
  { value: "US", label: "United States" },
  { value: "CA", label: "Canada" },
  { value: "GB", label: "United Kingdom" },
  { value: "AU", label: "Australia" },
  { value: "NZ", label: "New Zealand" },
  { value: "IE", label: "Ireland" },
  { value: "DE", label: "Germany" },
  { value: "FR", label: "France" },
  { value: "ES", label: "Spain" },
  { value: "IT", label: "Italy" },
  { value: "NL", label: "Netherlands" },
  { value: "BE", label: "Belgium" },
  { value: "AT", label: "Austria" },
  { value: "CH", label: "Switzerland" },
  { value: "SE", label: "Sweden" },
  { value: "NO", label: "Norway" },
  { value: "DK", label: "Denmark" },
  { value: "FI", label: "Finland" },
  { value: "PL", label: "Poland" },
  { value: "PT", label: "Portugal" },
  { value: "CZ", label: "Czechia" },
  { value: "IL", label: "Israel" },
  { value: "AE", label: "United Arab Emirates" },
  { value: "SA", label: "Saudi Arabia" },
  { value: "JP", label: "Japan" },
  { value: "KR", label: "South Korea" },
  { value: "SG", label: "Singapore" },
  { value: "MY", label: "Malaysia" },
  { value: "BR", label: "Brazil" },
  { value: "MX", label: "Mexico" },
  { value: "CL", label: "Chile" },
  { value: "ZA", label: "South Africa" },
];

export interface ShippingEstimateVariant {
  /** Supplier SKU id (ImportVariant.sourceSkuId). */
  skuId: string;
  /** "Navy / M". Empty for single-variant products. */
  label: string;
  /** Supplier cost, in `currency`. */
  cost: number;
  /** Current selling price, in `currency`. */
  price: number;
}

export interface ShippingEstimateProps {
  /** ImportedProduct id. */
  productId: string;
  /** Product currency (ImportedProduct.currency). */
  currency: string;
  /** Variants from the editor state. When omitted, the stored variant is used. */
  variants?: ShippingEstimateVariant[];
  /** Controlled selected variant (skuId). Uncontrolled when omitted. */
  skuId?: string;
  onSkuChange?: (skuId: string) => void;
  /** Initial destination, usually ShopSettings.shipToCountry. */
  defaultCountry?: string;
  /** Initially selected method code, if the merchant saved one. */
  defaultMethod?: string;
  /** Called when the merchant picks a method (or null when options reload empty). */
  onMethodChange?: (option: ShippingOption | null, country: string) => void;
  /** Hide the panel heading when embedding in an existing card. */
  bare?: boolean;
  className?: string;
}

function daysLabel(o: ShippingOption): string {
  if (o.minDays === null && o.maxDays === null) return "Delivery time not given";
  if (o.minDays === o.maxDays) return `${o.maxDays} days`;
  return `${o.minDays}–${o.maxDays} days`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function ShippingEstimate({
  productId,
  currency,
  variants,
  skuId: controlledSku,
  onSkuChange,
  defaultCountry = "US",
  defaultMethod,
  onMethodChange,
  bare = false,
  className,
}: ShippingEstimateProps) {
  const fetcher = useFetcher<FreightResult>();
  const reduced = useReducedMotion() ?? false;
  const headingId = useId();

  const initialCountry = /^[A-Za-z]{2}$/.test(defaultCountry) ? defaultCountry.toUpperCase() : "US";
  const [country, setCountry] = useState(initialCountry);
  const [localSku, setLocalSku] = useState(variants?.[0]?.skuId ?? "");
  const skuId = controlledSku ?? localSku;
  const [selected, setSelected] = useState<string | null>(defaultMethod ?? null);

  const countryOptions = useMemo(() => {
    if (SHIPPING_COUNTRIES.some((c) => c.value === initialCountry)) return SHIPPING_COUNTRIES;
    return [{ value: initialCountry, label: initialCountry }, ...SHIPPING_COUNTRIES];
  }, [initialCountry]);

  // Load quotes whenever product, variant or destination changes.
  const query = useMemo(() => {
    const p = new URLSearchParams({ productId, country });
    if (skuId) p.set("skuId", skuId);
    return `/app/api/freight?${p.toString()}`;
  }, [productId, country, skuId]);

  const loadRef = useRef(fetcher.load);
  loadRef.current = fetcher.load;
  useEffect(() => {
    loadRef.current(query);
  }, [query]);

  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  const okResult = result?.ok ? result : null;
  const options = okResult?.options ?? [];

  const { fastest, cheapest } = useMemo(() => {
    if (options.length < 2) return { fastest: null, cheapest: null };
    let fast: ShippingOption | null = null;
    let cheap: ShippingOption | null = null;
    for (const o of options) {
      if (o.maxDays !== null && (!fast || o.maxDays < (fast.maxDays ?? Infinity) ||
        (o.maxDays === fast.maxDays && o.cost < fast.cost))) fast = o;
      if (!cheap || o.cost < cheap.cost) cheap = o;
    }
    return { fastest: fast?.method ?? null, cheapest: cheap?.method ?? null };
  }, [options]);

  // Keep the selection valid for the current option list (default: cheapest).
  useEffect(() => {
    if (busy || !okResult) return;
    const still = options.find((o) => o.method === selected);
    const next = still ?? options.find((o) => o.method === cheapest) ?? options[0] ?? null;
    if ((next?.method ?? null) !== selected) setSelected(next?.method ?? null);
    onMethodChange?.(next, okResult.country);
    // onMethodChange is intentionally excluded so a new callback identity
    // from the parent doesn't re-fire it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, okResult, options, cheapest]);

  const chosen = options.find((o) => o.method === selected) ?? null;

  // Item cost and price: editor state first, quote's stored variant second.
  const variant = variants?.find((v) => v.skuId === skuId) ?? variants?.[0];
  const itemCost = variant?.cost ?? okResult?.variant.cost ?? 0;
  const price = variant?.price ?? okResult?.variant.price ?? 0;
  const money = okResult?.currency ?? currency;
  // Freight should come back in the product currency; if AliExpress quoted in
  // something else we can't add the two, so we say so rather than guess.
  const shippingMismatch = Boolean(chosen && chosen.currency !== money);
  const shipping = chosen && !shippingMismatch ? chosen.cost : 0;
  const landed = round2(itemCost + shipping);
  const profitBefore = round2(price - itemCost);
  const profitAfter = round2(price - landed);
  const marginBefore = price > 0 ? profitBefore / price : 0;
  const marginAfter = price > 0 ? profitAfter / price : 0;
  const marginDelta = marginAfter - marginBefore;

  function choose(option: ShippingOption) {
    setSelected(option.method);
    if (okResult) onMethodChange?.(option, okResult.country);
  }

  function onRowKey(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const dir = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!dir || !options.length) return;
    e.preventDefault();
    const next = options[(index + dir + options.length) % options.length];
    choose(next);
    const list = e.currentTarget.parentElement?.parentElement;
    const buttons = list?.querySelectorAll<HTMLButtonElement>("button[role=radio]");
    buttons?.[(index + dir + options.length) % options.length]?.focus();
  }

  const showVariantSelect = (variants?.length ?? 0) > 1;
  const bar = price > 0
    ? {
        cost: Math.min(1, itemCost / price),
        ship: Math.min(1, shipping / price),
      }
    : { cost: 0, ship: 0 };
  const barProfit = Math.max(0, 1 - bar.cost - bar.ship);

  return (
    <GlassCard
      as="section"
      padding="lg"
      className={cx("df-ship", className)}
      aria-labelledby={bare ? undefined : headingId}
      aria-busy={busy}
    >
      <div className="df-ship__glow" aria-hidden="true" />

      {!bare ? (
        <header className="df-ship__head">
          <span className="df-ship__mark" aria-hidden="true">
            <Icon name="truck" size={18} />
          </span>
          <div className="df-ship__titles">
            <h2 id={headingId} className="df-ship__title">Shipping estimate</h2>
            <p className="df-ship__subtitle">
              Live AliExpress delivery options and what they do to your margin.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            icon="refresh"
            onClick={() => fetcher.load(query)}
            disabled={busy}
            aria-label="Refresh shipping quotes"
          >
            Refresh
          </Button>
        </header>
      ) : null}

      <div className={cx("df-ship__controls", showVariantSelect && "df-ship__controls--two")}>
        <Select
          label="Ship to"
          name="shipToCountry"
          options={countryOptions}
          value={country}
          onChange={(e) => setCountry(e.currentTarget.value)}
        />
        {showVariantSelect ? (
          <Select
            label="Variant"
            name="shippingVariant"
            options={variants!.map((v) => ({ value: v.skuId, label: v.label || v.skuId || "Default" }))}
            value={skuId}
            onChange={(e) => {
              const next = e.currentTarget.value;
              if (controlledSku === undefined) setLocalSku(next);
              onSkuChange?.(next);
            }}
          />
        ) : null}
      </div>

      <div className="df-ship__body">
        <AnimatePresence mode="wait" initial={false}>
          {busy && !okResult ? (
            <motion.div
              key="loading"
              className="df-ship__list"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="df-ship__row df-ship__row--skeleton">
                  <Skeleton width={18} height={18} radius={999} />
                  <div className="df-ship__row-main">
                    <Skeleton width="46%" height={14} />
                    <Skeleton width="28%" height={12} />
                  </div>
                  <Skeleton width={56} height={16} />
                </div>
              ))}
            </motion.div>
          ) : result && !result.ok ? (
            <motion.div
              key="error"
              className={cx(
                "df-ship__notice",
                result.code === "unsupported" || result.code === "unavailable"
                  ? "df-ship__notice--quiet"
                  : "df-ship__notice--error",
              )}
              role="alert"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <Icon name={result.code === "unsupported" ? "info" : "alert"} size={16} />
              <div>
                <p>{result.error}</p>
                {result.code === "not_connected" ? (
                  <Button href="/app/settings" variant="secondary" size="sm" iconEnd="arrow-right">
                    Open settings
                  </Button>
                ) : result.code !== "unsupported" && result.code !== "invalid_input" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon="refresh"
                    disabled={busy}
                    onClick={() => fetcher.load(query)}
                  >
                    Try again
                  </Button>
                ) : null}
              </div>
            </motion.div>
          ) : okResult && options.length === 0 ? (
            <motion.div
              key="empty"
              className="df-ship__notice df-ship__notice--quiet"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Icon name="globe" size={16} />
              <p>
                This supplier doesn't ship this variant to{" "}
                {countryOptions.find((c) => c.value === okResult.country)?.label ?? okResult.country}.
                Try another destination or variant.
              </p>
            </motion.div>
          ) : okResult ? (
            <motion.div
              key={`list-${okResult.country}-${okResult.variant.skuId}`}
              className={cx("df-ship__list", busy && "df-ship__list--stale")}
              role="radiogroup"
              aria-label="Shipping methods"
              variants={staggerContainerVariants()}
              initial="hidden"
              animate="show"
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
            >
              {options.map((o, i) => {
                const isSelected = o.method === selected;
                return (
                  <motion.div key={`${o.method}-${o.shipFrom ?? ""}`} variants={staggerItemVariants(reduced)} layout={!reduced}>
                    <motion.button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={isSelected || (!selected && i === 0) ? 0 : -1}
                      className={cx("df-ship__row", isSelected && "df-ship__row--selected")}
                      onClick={() => choose(o)}
                      onKeyDown={(e) => onRowKey(e, i)}
                      whileTap={reduced ? undefined : { scale: 0.99 }}
                      transition={spring}
                    >
                      {isSelected ? (
                        <motion.span
                          layoutId={`df-ship-sel-${productId}`}
                          className="df-ship__row-bg"
                          transition={reduced ? { duration: 0 } : spring}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className={cx("df-ship__radio", isSelected && "df-ship__radio--on")} aria-hidden="true">
                        <AnimatePresence>
                          {isSelected ? (
                            <motion.span
                              className="df-ship__radio-dot"
                              initial={reduced ? { opacity: 0 } : { scale: 0 }}
                              animate={reduced ? { opacity: 1 } : { scale: 1 }}
                              exit={reduced ? { opacity: 0 } : { scale: 0 }}
                              transition={spring}
                            />
                          ) : null}
                        </AnimatePresence>
                      </span>
                      <span className="df-ship__row-main">
                        <span className="df-ship__company">
                          {o.company}
                          {o.method === fastest ? <Badge tone="accent">Fastest</Badge> : null}
                          {o.method === cheapest ? <Badge tone="success">Cheapest</Badge> : null}
                        </span>
                        <span className="df-ship__meta">
                          <span className="df-ship__meta-item">
                            <Icon name="clock" size={13} />
                            {daysLabel(o)}
                          </span>
                          <span className={cx("df-ship__meta-item", !o.tracking && "df-ship__meta-item--warn")}>
                            <Icon name={o.tracking ? "check" : "x"} size={13} />
                            {o.tracking ? "Tracked" : "No tracking"}
                          </span>
                          {o.shipFrom ? (
                            <span className="df-ship__meta-item">
                              <Icon name="globe" size={13} />
                              From {o.shipFrom}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className={cx("df-ship__cost", o.free && "df-ship__cost--free")}>
                        {o.free ? "Free" : formatMoney(o.cost, o.currency)}
                      </span>
                    </motion.button>
                  </motion.div>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <AnimatePresence initial={false}>
        {okResult && chosen ? (
          <motion.div
            key="summary"
            className="df-ship__summary"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={gentleSpring}
          >
            <dl className="df-ship__sum">
              <div className="df-ship__sum-row">
                <dt>Item cost</dt>
                <dd><AnimatedNumber value={itemCost} format="currency" currency={money} decimals={2} /></dd>
              </div>
              <div className="df-ship__sum-row">
                <dt>Shipping</dt>
                <dd>
                  {shippingMismatch ? (
                    <span title={`Quoted in ${chosen.currency}`}>{formatMoney(chosen.cost, chosen.currency)}</span>
                  ) : (
                    <AnimatedNumber value={shipping} format="currency" currency={money} decimals={2} />
                  )}
                </dd>
              </div>
              <div className="df-ship__sum-row df-ship__sum-row--total">
                <dt>Landed cost</dt>
                <dd><AnimatedNumber value={landed} format="currency" currency={money} decimals={2} /></dd>
              </div>
            </dl>

            {price > 0 ? (
              <div className="df-ship__margin">
                <div className="df-ship__bar" role="img" aria-label={`Of a ${formatMoney(price, money)} sale: ${formatMoney(itemCost, money)} item, ${formatMoney(shipping, money)} shipping, ${formatMoney(profitAfter, money)} profit.`}>
                  <motion.span className="df-ship__bar-seg df-ship__bar-seg--cost" animate={{ flexGrow: bar.cost }} initial={false} transition={gentleSpring} />
                  <motion.span className="df-ship__bar-seg df-ship__bar-seg--ship" animate={{ flexGrow: bar.ship }} initial={false} transition={gentleSpring} />
                  <motion.span className="df-ship__bar-seg df-ship__bar-seg--profit" animate={{ flexGrow: barProfit }} initial={false} transition={gentleSpring} />
                </div>
                <ul className="df-ship__legend" aria-hidden="true">
                  <li><span className="df-ship__swatch df-ship__swatch--cost" />Item</li>
                  <li><span className="df-ship__swatch df-ship__swatch--ship" />Shipping</li>
                  <li><span className="df-ship__swatch df-ship__swatch--profit" />Profit</li>
                </ul>

                <div className="df-ship__figures">
                  <div className="df-ship__figure">
                    <span className="df-ship__figure-label">Selling price</span>
                    <span className="df-ship__figure-value">{formatMoney(price, money)}</span>
                  </div>
                  <div className="df-ship__figure">
                    <span className="df-ship__figure-label">Profit after shipping</span>
                    <span className={cx("df-ship__figure-value", profitAfter < 0 && "df-ship__figure-value--neg")}>
                      <AnimatedNumber value={profitAfter} format="currency" currency={money} decimals={2} />
                    </span>
                  </div>
                  <div className="df-ship__figure">
                    <span className="df-ship__figure-label">Margin</span>
                    <span className={cx("df-ship__figure-value", marginAfter < 0 && "df-ship__figure-value--neg")}>
                      <AnimatedNumber value={marginAfter} format="percent" decimals={1} />
                      {shipping > 0 ? (
                        <Badge tone={marginAfter < 0.15 ? "critical" : marginAfter < 0.3 ? "warning" : "neutral"}>
                          {formatPercent(marginDelta, { signed: true, decimals: 1 })} vs. {formatPercent(marginBefore, { decimals: 1 })}
                        </Badge>
                      ) : null}
                    </span>
                  </div>
                </div>

                {profitAfter < 0 ? (
                  <p className="df-ship__hint df-ship__hint--critical">
                    You'd lose {formatMoney(-profitAfter, money)} per sale with free shipping at this price. Raise the price or charge shipping at checkout.
                  </p>
                ) : shipping > 0 ? (
                  <p className="df-ship__hint">
                    Assumes you offer free shipping. To keep your current margin, price this at about{" "}
                    {formatMoney(marginBefore < 1 ? landed / (1 - marginBefore) : price, money)}.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="df-ship__hint">Set a selling price to see the effect on your margin.</p>
            )}

            <p className="df-ship__foot">
              Quoted by AliExpress for 1 unit
              {okResult.quotedAt ? `, ${formatRelative(okResult.quotedAt)}` : ""}. Delivery times are estimates.
            </p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </GlassCard>
  );
}
