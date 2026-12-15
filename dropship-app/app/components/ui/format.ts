// Number, money and percent formatting shared by Stat, AnimatedNumber and pages.
// All formatters are memoised per locale/options because Intl constructors are slow.

export type NumberFormat = "number" | "currency" | "percent";

const DEFAULT_LOCALE = "en-US";
const cache = new Map<string, Intl.NumberFormat>();

function formatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, options);
    } catch {
      // Unknown currency code or locale: fall back to a plain number format.
      const { currency: _c, style: _s, currencyDisplay: _d, ...rest } = options;
      f = new Intl.NumberFormat(DEFAULT_LOCALE, rest);
    }
    cache.set(key, f);
  }
  return f;
}

function safe(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** $1,234.50. Pass `decimals` to force a precision (0 for whole dollars). */
export function formatMoney(
  value: number | null | undefined,
  currency = "USD",
  opts: { decimals?: number; locale?: string; compact?: boolean } = {},
): string {
  const v = safe(value);
  const code = /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : "USD";
  if (opts.compact && Math.abs(v) >= 10_000) {
    return formatter(opts.locale ?? DEFAULT_LOCALE, {
      style: "currency",
      currency: code,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(v);
  }
  const d = opts.decimals;
  return formatter(opts.locale ?? DEFAULT_LOCALE, {
    style: "currency",
    currency: code,
    ...(d === undefined ? {} : { minimumFractionDigits: d, maximumFractionDigits: d }),
  }).format(v);
}

/** 12,480. Pass `decimals` for fixed precision. */
export function formatNumber(
  value: number | null | undefined,
  opts: { decimals?: number; locale?: string; compact?: boolean } = {},
): string {
  const v = safe(value);
  if (opts.compact && Math.abs(v) >= 10_000) {
    return formatter(opts.locale ?? DEFAULT_LOCALE, {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(v);
  }
  const d = opts.decimals ?? 0;
  return formatter(opts.locale ?? DEFAULT_LOCALE, {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(v);
}

/**
 * Percent from a RATIO: formatPercent(0.624) -> "62.4%".
 * Values are ratios everywhere in DropFlow (Stat, AnimatedNumber, deltas).
 */
export function formatPercent(
  ratio: number | null | undefined,
  opts: { decimals?: number; locale?: string; signed?: boolean } = {},
): string {
  const v = safe(ratio);
  const d = opts.decimals ?? (Math.round(Math.abs(v) * 1000) % 10 === 0 ? 0 : 1);
  return formatter(opts.locale ?? DEFAULT_LOCALE, {
    style: "percent",
    minimumFractionDigits: d,
    maximumFractionDigits: d,
    ...(opts.signed ? { signDisplay: "exceptZero" as const } : {}),
  }).format(v);
}

/** Format by kind; used by Stat and AnimatedNumber. */
export function formatValue(
  value: number,
  format: NumberFormat = "number",
  currency = "USD",
  decimals?: number,
): string {
  switch (format) {
    case "currency":
      return formatMoney(value, currency, { decimals });
    case "percent":
      return formatPercent(value, { decimals });
    default:
      return formatNumber(value, { decimals: decimals ?? (Number.isInteger(value) ? 0 : 2) });
  }
}

/** Signed delta label from a ratio: +12.4% / -3% / 0%. */
export function formatDelta(ratio: number): string {
  return formatPercent(ratio, { signed: true });
}

const dateCache = new Map<string, Intl.DateTimeFormat>();
function dateFormatter(options: Intl.DateTimeFormatOptions, locale = DEFAULT_LOCALE) {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = dateCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    dateCache.set(key, f);
  }
  return f;
}

function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Dec 14, 2026" (or with time: "Dec 14, 2026, 9:41 AM"). */
export function formatDate(
  value: Date | string | number | null | undefined,
  opts: { time?: boolean; locale?: string } = {},
): string {
  const d = toDate(value);
  if (!d) return "";
  return dateFormatter(
    opts.time
      ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric", year: "numeric" },
    opts.locale,
  ).format(d);
}

/** "3 min ago", "yesterday", "in 2 days". Falls back to a date past 30 days. */
export function formatRelative(
  value: Date | string | number | null | undefined,
  now: Date = new Date(),
  locale = DEFAULT_LOCALE,
): string {
  const d = toDate(value);
  if (!d) return "";
  const seconds = Math.round((d.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return "just now";
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), "day");
  return formatDate(d, { locale });
}
