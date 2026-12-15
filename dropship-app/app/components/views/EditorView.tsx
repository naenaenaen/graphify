// Product editor: details, description, media, options, variants and pricing,
// with a sticky summary card that saves and pushes to Shopify.
// Pure presentational component: the route (app/routes/app.import.$id.tsx)
// owns loading and saving and passes plain props and callbacks.

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, Reorder, motion, useReducedMotion } from "motion/react";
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
  Select,
  Skeleton,
  SkeletonText,
  SourceBadge,
  StaggerItem,
  Tabs,
  TextField,
  Toggle,
  cx,
  formatMoney,
  formatPercent,
  formatRelative,
  spring,
} from "../ui";
import { applyEnding, compareAtPrice as rulesCompareAt } from "../../lib/pricing";
import { PLANS, minimumTierFor } from "../../lib/billing";
import { AiRewritePanel, type AiCopyPatch } from "../features/AiRewritePanel";
import { ShippingEstimate, type ShippingEstimateVariant } from "../features/ShippingEstimate";
import type {
  EditableProduct,
  ImportVariant,
  PricingRulesView,
  ProductOption,
  ProductStatusDefault,
} from "./types";
import { mockEditorProduct, mockPricingRules } from "./mocks";
import "../../styles/features/editor.css";
import "../../styles/features/ai-copywriter.css";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** One variant as the editor submits it. Matched to the stored variant by index + sourceSkuId. */
export interface EditorVariantDraft {
  index: number;
  sourceSkuId: string;
  enabled: boolean;
  price: number;
  compareAtPrice: number | null;
}

/** Everything the merchant can change, ready to be sent to the route action. */
export interface EditorDraft {
  title: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  tags: string[];
  /** Kept images, in display order. Must be a subset of the product's images. */
  images: string[];
  /** Same shape (option count, value count) as the product; names and values may be renamed. */
  options: ProductOption[];
  variants: EditorVariantDraft[];
}

export type EditorBusy = "save" | "reprice" | "push" | "delete" | null;

export interface EditorViewProps {
  product: EditableProduct;
  /** Shop pricing rules, used for bulk markup rounding and the "re-apply rules" preview. */
  rules: PricingRulesView;
  /** Status new Shopify products get by default. */
  defaultStatus?: ProductStatusDefault;
  /** Which action is in flight. */
  busy?: EditorBusy;
  /** Error from the last action (shown in the summary card). */
  error?: string | null;
  /** Field errors from the server, keyed by field name ("title", "variants", "options", ...). */
  fieldErrors?: Partial<Record<string, string>>;
  /** Admin link of the Shopify product, once pushed ("shopify://admin/products/123"). */
  adminUrl?: string | null;
  /** Shows skeletons instead of the form. */
  loading?: boolean;
  backHref?: string;
  onSave: (draft: EditorDraft) => void;
  onPush: (draft: EditorDraft, status: ProductStatusDefault) => void;
  /** Re-apply the shop's pricing rules (the route saves the draft first). */
  onReprice?: (draft: EditorDraft) => void;
  onDelete?: () => void;
  /**
   * True when the shop's plan doesn't include AI product copy: the editor then
   * shows a locked "Unlock with Pro" card instead of the AI copywriter.
   * Leave undefined (or false) to show the copywriter.
   */
  aiLocked?: boolean;
  /** Where the locked AI card sends the merchant. */
  upgradeHref?: string;
  /**
   * Shop's default ship-to country (ShopSettings.shipToCountry). When set and
   * the product is from AliExpress, the editor shows live shipping estimates.
   * Leave undefined to hide them (e.g. in previews without a backend).
   */
  shipToCountry?: string;
}

// ---------------------------------------------------------------------------
// Draft state helpers
// ---------------------------------------------------------------------------

interface VariantRow {
  key: string;
  index: number;
  v: ImportVariant;
  enabled: boolean;
  priceText: string;
  compareText: string;
}

interface DraftState {
  title: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  tagsText: string;
  images: string[];
  options: ProductOption[];
  rows: VariantRow[];
}

const MAX_TITLE = 255;
const MAX_DESCRIPTION = 60000;

function moneyText(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return n.toFixed(2);
}

/** Parse a money field. Empty -> null, invalid -> NaN. Accepts "12,99". */
function parseMoney(text: string): number | null {
  const t = text.trim().replace(/\s/g, "");
  if (!t) return null;
  const normalized = /^\d+,\d{1,2}$/.test(t) ? t.replace(",", ".") : t;
  if (!/^\d*\.?\d*$/.test(normalized) || normalized === ".") return Number.NaN;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Number.NaN;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function fromProduct(p: EditableProduct): DraftState {
  return {
    title: p.title,
    descriptionHtml: p.descriptionHtml,
    vendor: p.vendor,
    productType: p.productType,
    tagsText: p.tags.join(", "),
    images: [...p.images],
    options: p.options.map((o) => ({ name: o.name, values: [...o.values] })),
    rows: p.variants.map((v, index) => ({
      key: `${index}:${v.sourceSkuId}`,
      index,
      v,
      enabled: v.enabled !== false,
      priceText: moneyText(v.price),
      compareText: moneyText(v.compareAtPrice ?? null),
    })),
  };
}

function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(",")) {
    const t = raw.trim().slice(0, 255);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** Canonical string of what the merchant can change; equal strings mean "nothing to save". */
function fingerprint(s: DraftState): string {
  return JSON.stringify([
    s.title.trim(),
    s.descriptionHtml,
    s.vendor.trim(),
    s.productType.trim(),
    parseTags(s.tagsText),
    s.images,
    s.options,
    s.rows.map((r) => [r.enabled, parseMoney(r.priceText), parseMoney(r.compareText)]),
  ]);
}

interface Validation {
  title?: string;
  options?: string;
  rows: Record<string, { price?: string; compare?: string }>;
  count: number;
}

function validate(s: DraftState): Validation {
  const result: Validation = { rows: {}, count: 0 };
  if (!s.title.trim()) {
    result.title = "Give the product a title.";
    result.count++;
  } else if (s.title.trim().length > MAX_TITLE) {
    result.title = `Keep the title under ${MAX_TITLE} characters.`;
    result.count++;
  }
  for (const o of s.options) {
    if (!o.name.trim()) {
      result.options = "Every option needs a name.";
      break;
    }
    const vals = o.values.map((v) => v.trim().toLowerCase());
    if (vals.some((v) => !v)) {
      result.options = `Every ${o.name.trim() || "option"} value needs a name.`;
      break;
    }
    if (new Set(vals).size !== vals.length) {
      result.options = `${o.name.trim()} has two values with the same name.`;
      break;
    }
  }
  const names = s.options.map((o) => o.name.trim().toLowerCase());
  if (!result.options && new Set(names).size !== names.length) {
    result.options = "Two options have the same name.";
  }
  if (result.options) result.count++;
  for (const r of s.rows) {
    const price = parseMoney(r.priceText);
    const compare = parseMoney(r.compareText);
    const errs: { price?: string; compare?: string } = {};
    if (price === null || Number.isNaN(price)) errs.price = "Enter a price, like 24.99.";
    if (compare !== null && Number.isNaN(compare)) errs.compare = "Enter a number or leave it empty.";
    if (errs.price || errs.compare) {
      result.rows[r.key] = errs;
      result.count++;
    }
  }
  return result;
}

function toDraft(s: DraftState): EditorDraft {
  return {
    title: s.title.trim(),
    descriptionHtml: s.descriptionHtml,
    vendor: s.vendor.trim(),
    productType: s.productType.trim(),
    tags: parseTags(s.tagsText),
    images: s.images,
    options: s.options.map((o) => ({ name: o.name.trim(), values: o.values.map((v) => v.trim()) })),
    variants: s.rows.map((r) => {
      const price = parseMoney(r.priceText);
      const compare = parseMoney(r.compareText);
      return {
        index: r.index,
        sourceSkuId: r.v.sourceSkuId,
        enabled: r.enabled,
        price: price === null || Number.isNaN(price) ? 0 : price,
        compareAtPrice: compare === null || Number.isNaN(compare) ? null : compare,
      };
    }),
  };
}

type MarginTone = "good" | "ok" | "bad";
function marginTone(m: number): MarginTone {
  if (m >= 0.4) return "good";
  if (m >= 0.2) return "ok";
  return "bad";
}

/** Wraps supplier HTML in a styled, script-free document for the sandboxed iframe. */
function previewDocument(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><base target="_blank"><style>
:root{color-scheme:light dark}
body{margin:0;padding:20px 22px;font:15px/1.6 "Inter var",Inter,-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;color:#1D1D1F;background:#FFFFFF;-webkit-font-smoothing:antialiased}
h1,h2,h3,h4{font-weight:600;letter-spacing:-0.02em;line-height:1.25;margin:1.2em 0 .5em}
h1{font-size:21px}h2{font-size:19px}h3{font-size:17px}
p{margin:0 0 .9em}ul,ol{padding-left:1.3em;margin:0 0 .9em}li{margin:.25em 0}
img{max-width:100%;height:auto;border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #D2D2D7;padding:6px 8px;text-align:left}
a{color:#0066CC}
.empty{color:#6E6E73;font-style:italic}
@media (prefers-color-scheme:dark){body{color:#F5F5F7;background:#1C1C1E}td,th{border-color:#424245}a{color:#2997FF}.empty{color:#A1A1A6}}
</style></head><body>${html.trim() ? html : '<p class="empty">No description yet. Write one on the left and it appears here.</p>'}</body></html>`;
}

// ---------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------

function SectionHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="dfe-section-head">
      <div>
        <h2 className="dfe-section-head__title">{title}</h2>
        {sub ? <p className="dfe-section-head__sub">{sub}</p> : null}
      </div>
      {actions ? <div className="df-row">{actions}</div> : null}
    </div>
  );
}

function MoneyInput({
  label,
  value,
  onChange,
  currency,
  disabled,
  error,
  warn,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  currency: string;
  disabled?: boolean;
  error?: string;
  warn?: string;
  placeholder?: string;
}) {
  const id = useId();
  const symbol = currencySymbol(currency);
  return (
    <span
      className={cx("dfe-money-input", error && "dfe-money-input--error", !error && warn && "dfe-money-input--warn")}
      title={error ?? warn}
    >
      <span className="dfe-money-input__affix" aria-hidden="true">
        {symbol}
      </span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  );
}

function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

// ---------------------------------------------------------------------------
// Media gallery with drag + keyboard reorder
// ---------------------------------------------------------------------------

function MediaGallery({
  images,
  original,
  title,
  onChange,
}: {
  images: string[];
  original: string[];
  title: string;
  onChange: (next: string[]) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const tileRefs = useRef(new Map<string, HTMLLIElement>());
  const [announce, setAnnounce] = useState("");
  const removed = original.filter((src) => !images.includes(src));

  const focusTile = (src: string | undefined) => {
    if (!src) return;
    requestAnimationFrame(() => tileRefs.current.get(src)?.focus());
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return;
    const next = [...images];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
    setAnnounce(`Image moved to position ${to + 1} of ${next.length}.${to === 0 ? " It is now the featured image." : ""}`);
    focusTile(item);
  };

  const remove = (index: number) => {
    const next = images.filter((_, i) => i !== index);
    onChange(next);
    setAnnounce(`Image removed. ${next.length} ${next.length === 1 ? "image" : "images"} left.`);
    focusTile(next[Math.min(index, next.length - 1)]);
  };

  const onKey = (e: KeyboardEvent<HTMLLIElement>, index: number) => {
    if (e.target !== e.currentTarget) return;
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        if (e.altKey || e.metaKey) move(index, index - 1);
        else focusTile(images[index - 1]);
        break;
      case "ArrowRight":
        e.preventDefault();
        if (e.altKey || e.metaKey) move(index, index + 1);
        else focusTile(images[index + 1]);
        break;
      case "Home":
        e.preventDefault();
        if (e.altKey || e.metaKey) move(index, 0);
        else focusTile(images[0]);
        break;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        remove(index);
        break;
    }
  };

  return (
    <div className="df-stack" style={{ ["--df-gap" as string]: "var(--df-space-3)" }}>
      {images.length === 0 ? (
        <div className="dfe-gallery-empty">
          <EmptyState
            art="products"
            title="No images selected"
            body="Products without images convert poorly. Restore the supplier photos below."
            action={
              removed.length ? (
                <Button size="sm" variant="secondary" icon="refresh" onClick={() => onChange([...original])}>
                  Restore {removed.length} {removed.length === 1 ? "image" : "images"}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <Reorder.Group
          as="ul"
          axis="x"
          values={images}
          onReorder={onChange}
          className="dfe-gallery"
          aria-label="Product images. The first image is the featured image."
          layoutScroll
        >
          <AnimatePresence initial={false}>
            {images.map((src, index) => (
              <Reorder.Item
                key={src}
                value={src}
                as="li"
                ref={(el: HTMLLIElement | null) => {
                  if (el) tileRefs.current.set(src, el);
                  else tileRefs.current.delete(src);
                }}
                tabIndex={0}
                className={cx("dfe-tile", index === 0 && "dfe-tile--featured")}
                aria-label={`Image ${index + 1} of ${images.length}${index === 0 ? ", featured" : ""}. Alt or Option with arrow keys to move, Delete to remove.`}
                onKeyDown={(e: KeyboardEvent<HTMLLIElement>) => onKey(e, index)}
                layout="position"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85, transition: { duration: 0.18 } }}
                whileDrag={reduced ? undefined : { scale: 1.06, boxShadow: "var(--df-shadow-3)", zIndex: 2 }}
                transition={reduced ? { duration: 0 } : spring}
              >
                <img src={src} alt={index === 0 ? `${title}, featured image` : `${title}, image ${index + 1}`} draggable={false} loading="lazy" />
                <span className="dfe-tile__index" aria-hidden="true">
                  {index + 1}
                </span>
                {index === 0 ? <span className="dfe-tile__badge">Featured</span> : null}
                <button
                  type="button"
                  className="dfe-tile__remove"
                  aria-label={`Remove image ${index + 1}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => remove(index)}
                >
                  <Icon name="x" size={13} />
                </button>
              </Reorder.Item>
            ))}
          </AnimatePresence>
        </Reorder.Group>
      )}
      <div className="dfe-gallery-foot">
        <span>
          Drag to reorder, or focus an image and press <span className="df-kbd">Alt</span> + <span className="df-kbd">←</span>{" "}
          <span className="df-kbd">→</span>
        </span>
        {removed.length > 0 && images.length > 0 ? (
          <Button size="sm" variant="ghost" icon="refresh" onClick={() => onChange([...images, ...removed])}>
            Restore {removed.length} removed
          </Button>
        ) : null}
      </div>
      <span className="df-visually-hidden" role="status" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Description
// ---------------------------------------------------------------------------

function DescriptionEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [mode, setMode] = useState<"split" | "write" | "preview">("split");
  const [debounced, setDebounced] = useState(value);
  const codeId = useId();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), 180);
    return () => clearTimeout(t);
  }, [value]);

  const srcDoc = useMemo(() => previewDocument(debounced), [debounced]);
  const words = useMemo(() => {
    const text = value.replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
    return text.split(/\s+/).filter(Boolean).length;
  }, [value]);

  return (
    <div className="df-stack" style={{ ["--df-gap" as string]: "var(--df-space-3)" }}>
      <div className="df-row df-row--between">
        <span className="df-field__label" id={`${codeId}-label`}>
          Description
        </span>
        <Tabs
          label="Description view"
          value={mode}
          onChange={(id) => setMode(id as typeof mode)}
          tabs={[
            { id: "split", label: "Side by side" },
            { id: "write", label: "HTML" },
            { id: "preview", label: "Preview" },
          ]}
        />
      </div>
      <div className={cx("dfe-desc", mode !== "split" && `dfe-desc--${mode}`)}>
        {mode !== "preview" ? (
          <div className="dfe-desc__pane">
            <span className="dfe-desc__label" aria-hidden="true">
              HTML
            </span>
            <textarea
              id={codeId}
              className="dfe-desc__code"
              aria-labelledby={`${codeId}-label`}
              aria-describedby={`${codeId}-meta`}
              spellCheck
              maxLength={MAX_DESCRIPTION}
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
          </div>
        ) : null}
        {mode !== "write" ? (
          <div className="dfe-desc__pane">
            <span className="dfe-desc__label" aria-hidden="true">
              Live preview
            </span>
            <iframe
              className="dfe-desc__frame"
              title="Description preview"
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={srcDoc}
            />
          </div>
        ) : null}
      </div>
      <div className="dfe-desc__meta" id={`${codeId}-meta`}>
        <span>Scripts, styles and embeds are removed when you save.</span>
        <span>
          {words.toLocaleString("en-US")} {words === 1 ? "word" : "words"} · {value.length.toLocaleString("en-US")} /{" "}
          {MAX_DESCRIPTION.toLocaleString("en-US")}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

function VariantsCard({
  rows,
  options,
  originalOptions,
  currency,
  rules,
  errors,
  serverError,
  busy,
  onRows,
  onReprice,
}: {
  rows: VariantRow[];
  options: ProductOption[];
  originalOptions: ProductOption[];
  currency: string;
  rules: PricingRulesView;
  errors: Validation["rows"];
  serverError?: string;
  busy: EditorBusy;
  onRows: (next: VariantRow[]) => void;
  onReprice?: () => void;
}) {
  const [setPrice, setSetPrice] = useState("");
  const [markup, setMarkup] = useState(String(rules.priceMultiplier || 2));
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const enabledCount = rows.filter((r) => r.enabled).length;
  const allOn = enabledCount === rows.length;
  const targets = enabledCount > 0 ? "enabled" : "all";

  const update = (key: string, patch: Partial<VariantRow>) =>
    onRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const applyToTargets = (fn: (r: VariantRow) => Partial<VariantRow>) => {
    let n = 0;
    onRows(
      rows.map((r) => {
        if (enabledCount > 0 && !r.enabled) return r;
        n++;
        return { ...r, ...fn(r) };
      }),
    );
    return n;
  };

  const applySetPrice = () => {
    const p = parseMoney(setPrice);
    if (p === null || Number.isNaN(p)) {
      setBulkError("Enter a price, like 24.99.");
      return;
    }
    setBulkError(null);
    const n = applyToTargets(() => ({ priceText: moneyText(p) }));
    setAnnounce(`Price set to ${formatMoney(p, currency)} on ${n} ${n === 1 ? "variant" : "variants"}.`);
  };

  const applyMarkup = () => {
    const m = Number(markup.replace(",", "."));
    if (!Number.isFinite(m) || m <= 0 || m > 100) {
      setBulkError("Use a markup between 0.1 and 100, like 2.5.");
      return;
    }
    setBulkError(null);
    const n = applyToTargets((r) => {
      const price = r.v.cost > 0 ? applyEnding(r.v.cost * m, rules.roundToCents) : 0;
      const cmp = rulesCompareAt(price, rules);
      return { priceText: moneyText(price), compareText: cmp ? moneyText(cmp) : r.compareText };
    });
    setAnnounce(`Applied ${m}× markup to ${n} ${n === 1 ? "variant" : "variants"}.`);
  };

  const variantName = (r: VariantRow) =>
    r.v.optionValues.length
      ? r.v.optionValues.map((val, i) => renamedValue(originalOptions, options, i, val)).join(" / ")
      : "Default";

  if (rows.length === 0) {
    return (
      <GlassCard padding="lg" as="section" aria-labelledby="dfe-variants-title">
        <EmptyState
          art="products"
          title="No variants from the supplier"
          body="This listing came through without any purchasable options. Re-import it from the supplier link to fetch its variants."
        />
      </GlassCard>
    );
  }

  return (
    <GlassCard padding="lg" as="section" aria-labelledby="dfe-variants-title">
      <SectionHead
        title={<span id="dfe-variants-title">Variants and pricing</span>}
        sub={`${enabledCount} of ${rows.length} ${rows.length === 1 ? "variant" : "variants"} will be sold. Cost is what you pay the supplier.`}
        actions={
          onReprice ? (
            <Button size="sm" variant="secondary" icon="sparkle" loading={busy === "reprice"} disabled={!!busy} onClick={onReprice}>
              Re-apply pricing rules
            </Button>
          ) : null
        }
      />

      <div className="dfe-bulk" role="group" aria-label={`Bulk pricing for ${targets} variants`}>
        <div className="dfe-bulk__group">
          <TextField
            label="Set price"
            name="bulk-price"
            inputMode="decimal"
            prefix={currencySymbol(currency)}
            placeholder="24.99"
            value={setPrice}
            onChange={(e) => setSetPrice(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applySetPrice();
              }
            }}
          />
          <Button variant="secondary" onClick={applySetPrice}>
            Apply
          </Button>
        </div>
        <span className="dfe-bulk__divider" aria-hidden="true" />
        <div className="dfe-bulk__group">
          <TextField
            label="Markup on cost"
            name="bulk-markup"
            inputMode="decimal"
            suffix="×"
            value={markup}
            onChange={(e) => setMarkup(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyMarkup();
              }
            }}
          />
          <Button variant="secondary" onClick={applyMarkup}>
            Apply markup
          </Button>
        </div>
        <span className="df-spacer" />
        <span className="df-subtle" style={{ fontSize: "var(--df-text-12)", alignSelf: "center" }}>
          Applies to {targets} variants{rules.roundToCents >= 0 ? `, ending in .${String(rules.roundToCents).padStart(2, "0")}` : ""}
        </span>
      </div>
      <AnimatePresence>
        {bulkError ? (
          <motion.div
            key="bulk-error"
            className="dfe-alert"
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring}
            style={{ marginBottom: "var(--df-space-4)" }}
          >
            <Icon name="alert" size={16} />
            <p>{bulkError}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>
      {serverError ? (
        <div className="dfe-alert" role="alert" style={{ marginBottom: "var(--df-space-4)" }}>
          <Icon name="alert" size={16} />
          <p>{serverError}</p>
        </div>
      ) : null}

      <div className="df-table-wrap">
        <table className="df-table dfe-vtable">
          <caption className="df-visually-hidden">Variants, with cost, price, compare-at price, profit and margin</caption>
          <thead>
            <tr>
              <th scope="col" className="dfe-vtable__check">
                <Toggle
                  name="all-variants"
                  label={<span className="df-visually-hidden">{allOn ? "Disable all variants" : "Enable all variants"}</span>}
                  checked={allOn}
                  onChange={(checked) => onRows(rows.map((r) => ({ ...r, enabled: checked })))}
                />
              </th>
              <th scope="col">Variant</th>
              <th scope="col" className="dfe-num">
                Cost
              </th>
              <th scope="col" className="dfe-num">
                Price
              </th>
              <th scope="col" className="dfe-num">
                Compare at
              </th>
              <th scope="col" className="dfe-num">
                Profit
              </th>
              <th scope="col" className="dfe-num">
                Margin
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const name = variantName(r);
              const price = parseMoney(r.priceText);
              const compare = parseMoney(r.compareText);
              const validPrice = price !== null && !Number.isNaN(price);
              const profit = validPrice ? round2(price - r.v.cost) : null;
              const margin = validPrice && price > 0 ? (price - r.v.cost) / price : null;
              const err = errors[r.key];
              const compareWarn =
                validPrice && compare !== null && !Number.isNaN(compare) && compare > 0 && compare <= price
                  ? "Compare-at should be higher than the price, or Shopify won't show it as a sale."
                  : undefined;
              const outOfStock = r.v.stock === 0;
              return (
                <tr key={r.key} className={cx(!r.enabled && "dfe-row--off")}>
                  <td className="dfe-vtable__check">
                    <Toggle
                      name={`variant-${r.index}`}
                      label={<span className="df-visually-hidden">Sell {name}</span>}
                      checked={r.enabled}
                      onChange={(checked) => update(r.key, { enabled: checked })}
                    />
                  </td>
                  <td className="dfe-vtable__variant">
                    <div className="dfe-variant">
                      <ProductThumb className="dfe-variant__thumb" src={r.v.image ?? null} alt="" size={40} radius={10} />
                      <div style={{ minWidth: 0 }}>
                        <div className="dfe-variant__name df-truncate">{name}</div>
                        <div className="df-row" style={{ ["--df-gap" as string]: "6px" }}>
                          {r.v.sku ? <span className="dfe-variant__sku">{r.v.sku}</span> : null}
                          {outOfStock ? (
                            <Badge tone="warning" dot>
                              Out of stock
                            </Badge>
                          ) : typeof r.v.stock === "number" ? (
                            <span className="df-subtle" style={{ fontSize: "var(--df-text-12)" }}>
                              {r.v.stock.toLocaleString("en-US")} in stock
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="dfe-num" data-label="Cost">{formatMoney(r.v.cost, currency)}</td>
                  <td className="dfe-num" data-label="Price">
                    <MoneyInput
                      label={`Price for ${name}`}
                      currency={currency}
                      value={r.priceText}
                      error={err?.price}
                      onChange={(t) => update(r.key, { priceText: t })}
                    />
                  </td>
                  <td className="dfe-num" data-label="Compare at">
                    <MoneyInput
                      label={`Compare-at price for ${name}`}
                      currency={currency}
                      value={r.compareText}
                      placeholder="None"
                      error={err?.compare}
                      warn={compareWarn}
                      onChange={(t) => update(r.key, { compareText: t })}
                    />
                  </td>
                  <td className={cx("dfe-num", profit !== null && profit < 0 && "dfe-profit--neg")} data-label="Profit">
                    {profit === null ? "—" : formatMoney(profit, currency)}
                  </td>
                  <td className="dfe-num" data-label="Margin">
                    {margin === null ? (
                      <span className="df-subtle">—</span>
                    ) : (
                      <span className={`dfe-margin dfe-margin--${marginTone(margin)}`}>{formatPercent(margin, { decimals: 0 })}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="dfe-vfoot">
        <span>Margins: 40% or more is healthy, under 20% leaves little room for ads and returns.</span>
        <span>Prices in {currency}</span>
      </div>
      <span className="df-visually-hidden" role="status" aria-live="polite">
        {announce}
      </span>
    </GlassCard>
  );
}

/** The variant's value for option i, with any rename the merchant made applied. */
function renamedValue(original: ProductOption[], renamed: ProductOption[], optionIndex: number, value: string) {
  const k = original[optionIndex]?.values.indexOf(value) ?? -1;
  const next = k >= 0 ? renamed[optionIndex]?.values[k] : undefined;
  return (next && next.trim()) || value;
}

// ---------------------------------------------------------------------------
// Options (rename option names and values)
// ---------------------------------------------------------------------------

function OptionsCard({
  options,
  error,
  onChange,
}: {
  options: ProductOption[];
  error?: string;
  onChange: (next: ProductOption[]) => void;
}) {
  if (options.length === 0) return null;
  const setName = (i: number, name: string) => onChange(options.map((o, j) => (j === i ? { ...o, name } : o)));
  const setValue = (i: number, k: number, value: string) =>
    onChange(options.map((o, j) => (j === i ? { ...o, values: o.values.map((v, m) => (m === k ? value : v)) } : o)));

  return (
    <GlassCard padding="lg" as="section" aria-labelledby="dfe-options-title">
      <SectionHead
        title={<span id="dfe-options-title">Options</span>}
        sub="Rename supplier wording to match your store, like “Colour” to “Color” or “XXL” to “2XL”."
      />
      {error ? (
        <div className="dfe-alert" role="alert" style={{ marginBottom: "var(--df-space-4)" }}>
          <Icon name="alert" size={16} />
          <p>{error}</p>
        </div>
      ) : null}
      <div className="dfe-options">
        {options.map((o, i) => (
          <div className="dfe-option" key={i}>
            <TextField
              label={`Option ${i + 1} name`}
              name={`option-${i}`}
              value={o.name}
              maxLength={255}
              onChange={(e) => setName(i, e.target.value)}
            />
            <div className="df-stack" style={{ ["--df-gap" as string]: "6px" }}>
              <span className="df-field__label">Values</span>
              <div className="dfe-option__values" role="group" aria-label={`${o.name || `Option ${i + 1}`} values`}>
                {o.values.map((val, k) => (
                  <input
                    key={k}
                    className="dfe-chip-input"
                    aria-label={`${o.name || `Option ${i + 1}`} value ${k + 1}`}
                    aria-invalid={!val.trim() ? true : undefined}
                    value={val}
                    maxLength={255}
                    onChange={(e) => setValue(i, k, e.target.value)}
                  />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// AI copy, locked (shown instead of the copywriter on plans without it)
// ---------------------------------------------------------------------------

function AiLockedCard({ href }: { href: string }) {
  const tier = PLANS[minimumTierFor("aiCopy")];
  const price = tier.monthlyPrice > 0 ? `${formatMoney(tier.monthlyPrice, "USD")} a month` : null;
  return (
    <GlassCard padding="lg" as="section" aria-labelledby="dfe-ai-locked-title">
      <div className="df-row" style={{ ["--df-gap" as string]: "var(--df-space-4)", alignItems: "flex-start", flexWrap: "wrap" }}>
        <span
          aria-hidden="true"
          style={{
            display: "grid",
            placeItems: "center",
            flex: "none",
            width: 44,
            height: 44,
            borderRadius: 12,
            background: "var(--df-fill)",
            color: "var(--df-ink)",
          }}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="8.5" width="12" height="8.5" rx="2.2" />
            <path d="M6.75 8.5V6.25a3.25 3.25 0 0 1 6.5 0V8.5" />
          </svg>
        </span>
        <div className="df-stack" style={{ ["--df-gap" as string]: "6px", flex: "1 1 260px", minWidth: 0 }}>
          <div className="df-row" style={{ ["--df-gap" as string]: "8px" }}>
            <h2 id="dfe-ai-locked-title" className="dfe-section-head__title" style={{ margin: 0 }}>
              AI copywriter
            </h2>
            <Badge tone="accent">{tier.name}</Badge>
          </div>
          <p className="df-muted" style={{ margin: 0, fontSize: "var(--df-text-15)", lineHeight: 1.47 }}>
            Rewrite supplier titles and descriptions into clean, honest copy, or translate them, in one click. You review every change
            before it&rsquo;s applied.
          </p>
          {price ? (
            <p className="df-muted" style={{ margin: 0, fontSize: "var(--df-text-13)" }}>
              Included in {tier.name}, {price}. Cancel any time.
            </p>
          ) : null}
        </div>
        <div style={{ flex: "none", alignSelf: "center" }}>
          <Button variant="outline" href={href} iconEnd="arrow-right">
            Unlock with {tier.name}
          </Button>
        </div>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

function SummaryCard({
  product,
  state,
  dirty,
  invalid,
  busy,
  error,
  adminUrl,
  status,
  onStatus,
  onSave,
  onPush,
  onDiscard,
  onDelete,
}: {
  product: EditableProduct;
  state: DraftState;
  dirty: boolean;
  invalid: number;
  busy: EditorBusy;
  error?: string | null;
  adminUrl?: string | null;
  status: ProductStatusDefault;
  onStatus: (s: ProductStatusDefault) => void;
  onSave: () => void;
  onPush: () => void;
  onDiscard: () => void;
  onDelete?: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [confirming, setConfirming] = useState(false);
  const currency = product.currency || "USD";

  const priced = useMemo(() => {
    const active = state.rows.filter((r) => r.enabled);
    const list = (active.length ? active : state.rows)
      .map((r) => ({ cost: r.v.cost, price: parseMoney(r.priceText) }))
      .filter((x): x is { cost: number; price: number } => x.price !== null && !Number.isNaN(x.price));
    const prices = list.map((x) => x.price);
    const costs = list.map((x) => x.cost);
    const margins = list.filter((x) => x.price > 0).map((x) => (x.price - x.cost) / x.price);
    return {
      priceMin: prices.length ? Math.min(...prices) : 0,
      priceMax: prices.length ? Math.max(...prices) : 0,
      costMin: costs.length ? Math.min(...costs) : 0,
      costMax: costs.length ? Math.max(...costs) : 0,
      avgMargin: margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : 0,
      count: active.length,
    };
  }, [state.rows]);

  const range = (a: number, b: number) =>
    a === b ? formatMoney(a, currency) : `${formatMoney(a, currency)} – ${formatMoney(b, currency)}`;
  const tone = marginTone(priced.avgMargin);
  const pushed = product.status === "pushed" && !!product.shopifyProductId;
  const canPush = priced.count > 0 && invalid === 0 && !busy;
  const host = safeHost(product.sourceUrl);

  return (
    <GlassCard padding="lg" as="aside" className="dfe-summary" aria-label="Product summary">
      <div className="dfe-summary__glow" aria-hidden="true" />
      <div className="dfe-summary__inner">
        <div className="dfe-summary__supplier">
          <SourceBadge source={product.source} />
          {pushed ? (
            <Badge tone="success" dot>
              In Shopify
            </Badge>
          ) : (
            <Badge tone="neutral">Import list</Badge>
          )}
        </div>

        <div className="dfe-summary__hero">
          <span className="df-eyebrow">Average margin</span>
          <span className={cx("dfe-summary__margin", `dfe-margin--${tone}`)} style={{ display: "block" }}>
            <AnimatedNumber value={priced.avgMargin} format="percent" />
          </span>
          <span className="df-muted" style={{ fontSize: "var(--df-text-13)" }}>
            across {priced.count} {priced.count === 1 ? "variant" : "variants"} you'll sell
          </span>
        </div>

        <dl className="dfe-summary__facts">
          <dt>Price</dt>
          <dd>{range(priced.priceMin, priced.priceMax)}</dd>
          <dt>Cost</dt>
          <dd>{range(priced.costMin, priced.costMax)}</dd>
          <dt>Images</dt>
          <dd>{state.images.length}</dd>
          <dt>Supplier</dt>
          <dd>
            {host ? (
              <a className="dfe-summary__link" href={product.sourceUrl} target="_blank" rel="noopener noreferrer">
                {host}
                <Icon name="external" size={13} />
                <span className="df-visually-hidden">(opens in a new tab)</span>
              </a>
            ) : (
              "—"
            )}
          </dd>
          {product.lastSyncedAt ? (
            <>
              <dt>Last synced</dt>
              <dd>{formatRelative(product.lastSyncedAt)}</dd>
            </>
          ) : null}
        </dl>

        <hr className="dfe-summary__rule" />

        <Select
          label="Status in Shopify"
          name="status"
          value={status}
          onChange={(e) => onStatus(e.target.value === "ACTIVE" ? "ACTIVE" : "DRAFT")}
          hint={status === "ACTIVE" ? "Visible on your online store right after pushing." : "Hidden from customers until you publish it."}
          options={[
            { label: "Draft", value: "DRAFT" },
            { label: "Active", value: "ACTIVE" },
          ]}
        />

        <AnimatePresence initial={false} mode="popLayout">
          {error ? (
            <motion.div
              key="err"
              className="dfe-alert"
              role="alert"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <Icon name="alert" size={16} />
              <p>{error}</p>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="dfe-summary__actions">
          <Button
            variant="primary"
            size="lg"
            block
            icon={pushed ? "refresh" : "arrow-right"}
            loading={busy === "push"}
            disabled={!canPush}
            onClick={onPush}
            aria-describedby={!canPush && !busy ? "dfe-push-why" : undefined}
          >
            {busy === "push" ? "Pushing to Shopify" : pushed ? "Update in Shopify" : "Push to Shopify"}
          </Button>
          <Button variant="secondary" block loading={busy === "save"} disabled={!dirty || invalid > 0 || !!busy} onClick={onSave}>
            {busy === "save" ? "Saving" : "Save changes"}
          </Button>
          {!canPush && !busy ? (
            <span id="dfe-push-why" className="dfe-hint">
              {priced.count === 0 ? "Turn on at least one variant to push." : `Fix ${invalid} ${invalid === 1 ? "field" : "fields"} to continue.`}
            </span>
          ) : (
            <span className="dfe-hint">
              <span className="df-kbd">⌘</span> <span className="df-kbd">S</span> saves
            </span>
          )}
          {pushed && adminUrl ? (
            <Button variant="ghost" block icon="external" href={adminUrl} external>
              Open in Shopify
            </Button>
          ) : null}
        </div>

        <div className="df-row df-row--between">
          <span className="dfe-dirty" role="status" aria-live="polite">
            <motion.span
              className={cx("dfe-dirty__dot", !dirty && "dfe-dirty__dot--clean")}
              animate={reduced || !dirty ? { scale: 1 } : { scale: [1, 1.25, 1] }}
              transition={reduced || !dirty ? { duration: 0 } : { duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
              aria-hidden="true"
            />
            {dirty ? "Unsaved changes" : `Saved ${formatRelative(product.updatedAt)}`}
          </span>
          {dirty ? (
            <Button size="sm" variant="ghost" onClick={onDiscard} disabled={!!busy}>
              Discard
            </Button>
          ) : null}
        </div>

        {onDelete ? (
          <AnimatePresence initial={false} mode="wait">
            {confirming ? (
              <motion.div
                key="confirm"
                className="dfe-confirm"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={spring}
              >
                <span>
                  Remove this product from your import list?
                  {pushed ? " The Shopify product stays in your store." : ""}
                </span>
                <div className="df-row df-row--end">
                  {/* Focus lands on the safe choice when the inline confirm opens. */}
                  {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} autoFocus>
                    Keep
                  </Button>
                  <Button size="sm" variant="danger" icon="trash" loading={busy === "delete"} disabled={!!busy} onClick={onDelete}>
                    Remove
                  </Button>
                </div>
              </motion.div>
            ) : (
              <motion.div key="ask" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <Button size="sm" variant="ghost" icon="trash" block onClick={() => setConfirming(true)} disabled={!!busy}>
                  Remove from import list
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        ) : null}
      </div>
    </GlassCard>
  );
}

function safeHost(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Loading skeleton
// ---------------------------------------------------------------------------

function EditorSkeleton({ backHref }: { backHref: string }) {
  return (
    <>
      <MotionPage className="dfe">
        <PageHeader eyebrow="Product editor" title={<Skeleton width={320} height={32} radius={10} />} back={{ href: backHref, label: "Import list" }} />
        <div className="dfe-layout" aria-busy="true" aria-label="Loading product">
          <div className="dfe-main">
            <GlassCard padding="lg">
              <div className="dfe-skel-stack">
                <Skeleton height={52} radius={10} />
                <div className="dfe-fields dfe-fields--3">
                  <Skeleton height={40} radius={10} />
                  <Skeleton height={40} radius={10} />
                  <Skeleton height={40} radius={10} />
                </div>
                <SkeletonText lines={5} />
              </div>
            </GlassCard>
            <GlassCard padding="lg">
              <div className="dfe-skel-tiles">
                <Skeleton width={152} height={152} radius={18} />
                <Skeleton width={112} height={112} radius={14} />
                <Skeleton width={112} height={112} radius={14} />
                <Skeleton width={112} height={112} radius={14} />
              </div>
            </GlassCard>
            <GlassCard padding="lg">
              <div className="dfe-skel-stack">
                {Array.from({ length: 5 }, (_, i) => (
                  <Skeleton key={i} height={44} radius={10} />
                ))}
              </div>
            </GlassCard>
          </div>
          <div className="dfe-aside">
            <GlassCard padding="lg">
              <div className="dfe-skel-stack">
                <Skeleton width={110} height={22} radius={999} />
                <Skeleton width={160} height={44} radius={10} />
                <SkeletonText lines={4} />
                <Skeleton height={48} radius={12} />
              </div>
            </GlassCard>
          </div>
        </div>
      </MotionPage>
    </>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function EditorView({
  product,
  rules,
  defaultStatus = "DRAFT",
  busy = null,
  error = null,
  fieldErrors = {},
  adminUrl = null,
  loading = false,
  backHref = "/app/import",
  onSave,
  onPush,
  onReprice,
  onDelete,
  aiLocked = false,
  upgradeHref = "/app/billing",
  shipToCountry,
}: EditorViewProps) {
  const [state, setState] = useState<DraftState>(() => fromProduct(product));
  const [baseline, setBaseline] = useState(() => fingerprint(fromProduct(product)));
  const [status, setStatus] = useState<ProductStatusDefault>(defaultStatus);
  const [showErrors, setShowErrors] = useState(false);

  // Reset from the server copy whenever it changes (after save, reprice or push).
  const version = `${product.id}:${product.updatedAt}`;
  const lastVersion = useRef(version);
  useEffect(() => {
    if (lastVersion.current === version) return;
    lastVersion.current = version;
    const next = fromProduct(product);
    setState(next);
    setBaseline(fingerprint(next));
    setShowErrors(false);
  }, [version, product]);

  const dirty = useMemo(() => fingerprint(state) !== baseline, [state, baseline]);
  const validation = useMemo(() => validate(state), [state]);

  // Warn before leaving the page with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const set = <K extends keyof DraftState>(key: K, value: DraftState[K]) => setState((s) => ({ ...s, [key]: value }));

  // AI copywriter suggestions land in the draft; nothing is saved until the merchant saves.
  const applyAi = useCallback((patch: AiCopyPatch) => {
    setState((s) => ({
      ...s,
      title: typeof patch.title === "string" ? patch.title.slice(0, MAX_TITLE) : s.title,
      descriptionHtml: typeof patch.descriptionHtml === "string" ? patch.descriptionHtml.slice(0, MAX_DESCRIPTION) : s.descriptionHtml,
      tagsText: Array.isArray(patch.tags) && patch.tags.length ? patch.tags.join(", ") : s.tagsText,
    }));
  }, []);

  // Live variant state for the shipping estimate, so margin reflects unsaved prices.
  const showShipping = product.source === "aliexpress" && typeof shipToCountry === "string" && state.rows.length > 0;
  const shippingVariants = useMemo<ShippingEstimateVariant[]>(() => {
    if (!showShipping) return [];
    return state.rows.map((r) => {
      const price = parseMoney(r.priceText);
      return {
        skuId: r.v.sourceSkuId,
        label: r.v.optionValues.map((val, i) => renamedValue(product.options, state.options, i, val)).join(" / "),
        cost: r.v.cost,
        price: price === null || Number.isNaN(price) ? 0 : price,
      };
    });
  }, [showShipping, state.rows, state.options, product.options]);

  const guard = useCallback(() => {
    if (validation.count > 0) {
      setShowErrors(true);
      return false;
    }
    return true;
  }, [validation.count]);

  const save = useCallback(() => {
    if (busy || !guard()) return;
    onSave(toDraft(state));
  }, [busy, guard, onSave, state]);

  const push = () => {
    if (busy || !guard()) return;
    onPush(toDraft(state), status);
  };

  const reprice = onReprice
    ? () => {
        if (busy || !guard()) return;
        onReprice(toDraft(state));
      }
    : undefined;

  // Cmd/Ctrl + S saves.
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) save();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [dirty, save]);

  if (loading) return <EditorSkeleton backHref={backHref} />;

  const titleError = (showErrors && validation.title) || fieldErrors.title;
  const rowErrors = showErrors ? validation.rows : {};
  const pushed = product.status === "pushed";

  return (
    <>
      <MotionPage className="dfe">
        <PageHeader
          eyebrow={pushed ? "Product editor · In Shopify" : "Product editor"}
          title={state.title.trim() || "Untitled product"}
          subtitle={`Imported ${formatRelative(product.createdAt)} from ${product.source === "other" ? "a supplier page" : sourceLabel(product.source)}. Edit the listing, then push it to your store.`}
          back={{ href: backHref, label: "Import list" }}
          actions={
            <AnimatePresence initial={false}>
              {dirty ? (
                <motion.span
                  key="dirty"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={spring}
                >
                  <Badge tone="warning" dot>
                    Unsaved changes
                  </Badge>
                </motion.span>
              ) : null}
            </AnimatePresence>
          }
        />

        <div className="dfe-layout">
          <div className="dfe-main">
            <StaggerItem>
              <GlassCard padding="lg" as="section" aria-labelledby="dfe-details-title">
                <SectionHead title={<span id="dfe-details-title">Details</span>} sub="What shoppers see on your product page." />
                <div className="dfe-fields">
                  <TextField
                    className="dfe-title"
                    label="Title"
                    name="title"
                    value={state.title}
                    maxLength={MAX_TITLE}
                    error={titleError || undefined}
                    hint={`${state.title.length} / ${MAX_TITLE}`}
                    onChange={(e) => set("title", e.target.value)}
                  />
                  <div className="dfe-fields dfe-fields--3">
                    <TextField
                      label="Vendor"
                      name="vendor"
                      value={state.vendor}
                      maxLength={255}
                      placeholder="Your brand"
                      error={fieldErrors.vendor}
                      onChange={(e) => set("vendor", e.target.value)}
                    />
                    <TextField
                      label="Product type"
                      name="productType"
                      value={state.productType}
                      maxLength={255}
                      placeholder="Backpacks"
                      error={fieldErrors.productType}
                      onChange={(e) => set("productType", e.target.value)}
                    />
                    <TextField
                      label="Tags"
                      name="tags"
                      value={state.tagsText}
                      placeholder="travel, gifts"
                      hint="Separate with commas"
                      error={fieldErrors.tags}
                      onChange={(e) => set("tagsText", e.target.value)}
                    />
                  </div>
                  <DescriptionEditor value={state.descriptionHtml} onChange={(v) => set("descriptionHtml", v)} />
                  {fieldErrors.descriptionHtml ? (
                    <div className="dfe-alert" role="alert">
                      <Icon name="alert" size={16} />
                      <p>{fieldErrors.descriptionHtml}</p>
                    </div>
                  ) : null}
                </div>
              </GlassCard>
            </StaggerItem>

            <StaggerItem>
              {aiLocked ? (
                <AiLockedCard href={upgradeHref} />
              ) : (
                <AiRewritePanel
                  productId={product.id}
                  title={state.title}
                  descriptionHtml={state.descriptionHtml}
                  onApply={applyAi}
                />
              )}
            </StaggerItem>

            <StaggerItem>
              <GlassCard padding="lg" as="section" aria-labelledby="dfe-media-title">
                <SectionHead
                  title={<span id="dfe-media-title">Media</span>}
                  sub={`${state.images.length} of ${product.images.length} supplier ${product.images.length === 1 ? "image" : "images"}. The first one is featured.`}
                />
                <MediaGallery images={state.images} original={product.images} title={state.title || product.title} onChange={(v) => set("images", v)} />
                {fieldErrors.images ? (
                  <div className="dfe-alert" role="alert" style={{ marginTop: "var(--df-space-3)" }}>
                    <Icon name="alert" size={16} />
                    <p>{fieldErrors.images}</p>
                  </div>
                ) : null}
              </GlassCard>
            </StaggerItem>

            {state.options.length > 0 ? (
              <StaggerItem>
                <OptionsCard
                  options={state.options}
                  error={(showErrors && validation.options) || fieldErrors.options}
                  onChange={(v) => set("options", v)}
                />
              </StaggerItem>
            ) : null}

            <StaggerItem>
              <VariantsCard
                rows={state.rows}
                options={state.options}
                originalOptions={product.options}
                currency={product.currency || "USD"}
                rules={rules}
                errors={rowErrors}
                serverError={fieldErrors.variants}
                busy={busy}
                onRows={(rows) => set("rows", rows)}
                onReprice={reprice}
              />
            </StaggerItem>

            {showShipping ? (
              <StaggerItem>
                <ShippingEstimate
                  productId={product.id}
                  currency={product.currency || "USD"}
                  variants={shippingVariants}
                  defaultCountry={shipToCountry}
                />
              </StaggerItem>
            ) : null}
          </div>

          <StaggerItem className="dfe-aside" layout={false}>
            <SummaryCard
              product={product}
              state={state}
              dirty={dirty}
              invalid={validation.count}
              busy={busy}
              error={error}
              adminUrl={adminUrl}
              status={status}
              onStatus={setStatus}
              onSave={save}
              onPush={push}
              onDiscard={() => {
                setState(fromProduct(product));
                setShowErrors(false);
              }}
              onDelete={onDelete}
            />
          </StaggerItem>
        </div>
      </MotionPage>
    </>
  );
}

function sourceLabel(source: string): string {
  switch (source) {
    case "aliexpress":
      return "AliExpress";
    case "alibaba":
      return "Alibaba";
    case "temu":
      return "Temu";
    default:
      return "a supplier";
  }
}

export default EditorView;

// ---------------------------------------------------------------------------
// Preview props (used by /preview/Editor)
// ---------------------------------------------------------------------------

const noop = () => {};

export const previewProps: EditorViewProps = {
  product: mockEditorProduct,
  rules: mockPricingRules,
  defaultStatus: "DRAFT",
  busy: null,
  error: null,
  adminUrl: null,
  backHref: "/app/import",
  onSave: noop,
  onPush: noop,
  onReprice: noop,
  onDelete: noop,
};
