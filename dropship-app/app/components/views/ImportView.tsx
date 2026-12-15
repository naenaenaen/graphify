import { forwardRef, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";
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
  Tabs,
  TextField,
  Toggle,
  cx,
  formatMoney,
  formatNumber,
  formatPercent,
  gentleSpring,
  snappySpring,
  spring,
  type BadgeTone,
} from "../ui";
import { detectSource, SOURCE_LABEL } from "../../lib/sources/detect";
import type { ImportListItem, ProductStatusDefault, SourceName } from "./types";
import { mockImportList } from "./mocks";
import { PLANS, type PlanDefinition } from "../../lib/billing";
import "../../styles/features/import.css";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Result of one link in a multi-link import. */
export interface ImportUrlResult {
  url: string;
  ok: boolean;
  /** ImportedProduct id when ok. */
  id?: string;
  title?: string;
  source?: SourceName;
  error?: string;
}

export type ImportFilter = "all" | SourceName;

export interface ImportViewProps {
  /** Draft products in the import list, newest first. */
  items: ImportListItem[];
  /** Draft counts per source (defaults to counting `items`). */
  counts?: Partial<Record<SourceName, number>>;
  /** Shop currency, used when an item has none. */
  currency?: string;
  /** Status new Shopify products are created with. */
  defaultProductStatus?: ProductStatusDefault;
  /** Whether the shop connected its AliExpress account (affects composer copy). */
  aliexpressConnected?: boolean;
  /** Number of links currently importing (shows skeleton cards). `true` means 1. */
  importing?: number | boolean;
  /** Error from the last single-link import. */
  importError?: string | null;
  /** Per-link results from the last multi-link import. */
  importResults?: ImportUrlResult[] | null;
  /** Changes after every successful import; the composer clears itself on change. */
  lastImportedKey?: string | number | null;
  /** Items with a push in flight. */
  pushingIds?: string[];
  /** Items with a removal in flight. */
  removingIds?: string[];
  onImport: (url: string) => void;
  onImportMany?: (urls: string[]) => void;
  onDelete: (ids: string[]) => void;
  onPush?: (ids: string[]) => void;
  onDismissResults?: () => void;
  /** Where "Edit" goes. Defaults to /app/import/:id. */
  editHref?: (id: string) => string;
  /** Where the "Get the extension" call to action goes. */
  extensionHref?: string;
  /**
   * The shop has used every import its plan allows this month. Shows an
   * upgrade card above the composer and pauses the Import button, so an
   * import never fails silently. Editing and pushing keep working.
   */
  importLimitReached?: boolean;
  /** The plan's monthly import allowance, for the limit card copy. */
  importLimit?: number | null;
  /** Current plan name (e.g. "Starter"), used to suggest the next plan. */
  planName?: string;
  /** Where "Upgrade" goes. Defaults to /app/billing. */
  upgradeHref?: string;
}

export const MAX_LINKS = 20;

const SUPPLIERS: Array<Exclude<SourceName, "other">> = ["aliexpress", "alibaba", "temu"];
const FILTER_ORDER: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];

// ---------------------------------------------------------------------------
// Link detection (client-safe; detect.ts has no server dependencies)
// ---------------------------------------------------------------------------

type Detection =
  | { kind: "empty" }
  | { kind: "typing" }
  | { kind: "invalid"; message: string }
  | { kind: "ok"; source: SourceName; productId: string | null; url: string };

function detect(raw: string): Detection {
  const value = raw.trim();
  if (!value) return { kind: "empty" };
  // Don't shout at a half-typed link.
  if (!/^https?:\/\//i.test(value) && !/[./]/.test(value)) return { kind: "typing" };
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const d = detectSource(candidate);
    return { kind: "ok", source: d.source, productId: d.productId, url: d.url };
  } catch (e) {
    return { kind: "invalid", message: e instanceof Error ? e.message : "That doesn't look like a product link." };
  }
}

/** Split pasted text into unique links (newlines, spaces or commas). */
export function splitLinks(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[\s,]+/)) {
    const v = part.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function priceRange(min: number, max: number, currency: string) {
  if (Math.abs(max - min) < 0.005) return formatMoney(min, currency);
  return `${formatMoney(min, currency)}–${formatMoney(max, currency)}`;
}

function marginOf(item: ImportListItem): number | null {
  if (!(item.priceMin > 0)) return null;
  return (item.priceMin - item.costMin) / item.priceMin;
}

function marginTone(m: number | null): BadgeTone {
  if (m === null) return "neutral";
  if (m < 0) return "critical";
  if (m < 0.25) return "warning";
  return "success";
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function ImportView({
  items,
  counts,
  currency,
  defaultProductStatus = "DRAFT",
  aliexpressConnected = false,
  importing = 0,
  importError = null,
  importResults = null,
  lastImportedKey = null,
  pushingIds = [],
  removingIds = [],
  onImport,
  onImportMany,
  onDelete,
  onPush,
  onDismissResults,
  editHref = (id) => `/app/import/${encodeURIComponent(id)}`,
  extensionHref = "/app/settings#extension",
  importLimitReached = false,
  importLimit = null,
  planName = PLANS.starter.name,
  upgradeHref = "/app/billing",
}: ImportViewProps) {
  const reduced = useReducedMotion() ?? false;
  const [filter, setFilter] = useState<ImportFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const pendingCount = typeof importing === "number" ? Math.max(0, importing) : importing ? 1 : 0;
  const shopCurrency = currency ?? items[0]?.currency ?? "USD";

  const sourceCounts = useMemo(() => {
    const c: Record<SourceName, number> = { aliexpress: 0, alibaba: 0, temu: 0, other: 0 };
    if (counts) {
      for (const k of FILTER_ORDER) c[k] = counts[k] ?? 0;
    } else {
      for (const it of items) c[it.source] = (c[it.source] ?? 0) + 1;
    }
    return c;
  }, [counts, items]);
  const total = FILTER_ORDER.reduce((n, k) => n + sourceCounts[k], 0);

  const tabs = useMemo(
    () => [
      { id: "all", label: "All", count: total },
      ...FILTER_ORDER.filter((s) => s !== "other" || sourceCounts.other > 0).map((s) => ({
        id: s,
        label: SOURCE_LABEL[s],
        count: sourceCounts[s],
      })),
    ],
    [sourceCounts, total],
  );

  const visible = useMemo(
    () => (filter === "all" ? items : items.filter((i) => i.source === filter)),
    [items, filter],
  );

  // Drop selections for items that left the list (pushed, removed).
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(items.map((i) => i.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (ids.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [items]);

  // A filter pointing at a source that no longer has items falls back to All.
  useEffect(() => {
    if (filter !== "all" && !tabs.some((t) => t.id === filter)) setFilter("all");
  }, [filter, tabs]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allVisibleSelected = visible.length > 0 && visible.every((i) => selected.has(i.id));
  const selectAllVisible = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visible.forEach((i) => next.delete(i.id));
      else visible.forEach((i) => next.add(i.id));
      return next;
    });

  const selectedIds = items.filter((i) => selected.has(i.id)).map((i) => i.id);
  const pushing = new Set(pushingIds);
  const removing = new Set(removingIds);
  const bulkPushing = selectedIds.length > 0 && selectedIds.every((id) => pushing.has(id));

  const isEmpty = items.length === 0 && pendingCount === 0;

  return (
    <>
      <MotionPage className="df-import">
        <PageHeader
          eyebrow="Import"
          title="Import list"
          subtitle="Bring products in from your suppliers, tune titles and prices, then push them to your store."
          actions={
            <Button href="/app/discover" variant="secondary" icon="search">
              Find products
            </Button>
          }
        />

        <AnimatePresence initial={false}>
          {importLimitReached ? (
            <motion.div
              key="limit"
              initial={{ opacity: 0, y: reduced ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <LimitCard planName={planName} limit={importLimit} upgradeHref={upgradeHref} />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <Composer
          limitReached={importLimitReached}
          busy={pendingCount > 0}
          error={importError}
          results={importResults}
          lastImportedKey={lastImportedKey}
          aliexpressConnected={aliexpressConnected}
          allowMany={Boolean(onImportMany)}
          onImport={onImport}
          onImportMany={onImportMany}
          onDismissResults={onDismissResults}
        />

        {isEmpty ? (
          <GlassCard padding="lg" className="df-import-empty">
            <EmptyState
              art="import"
              title="Your import list is empty"
              body={
                <>
                  Paste an AliExpress link above to bring in every variant, image and price. For Alibaba and
                  Temu, add the DropFlow browser extension and press Import on any product page; it lands here
                  ready to edit.
                </>
              }
              action={
                <div className="df-row" style={{ justifyContent: "center" }}>
                  <Button href={extensionHref} variant="primary" icon="sparkle">
                    Get the extension
                  </Button>
                  <Button href="/app/discover" variant="link" iconEnd="arrow-right">
                    Browse best sellers
                  </Button>
                </div>
              }
            />
          </GlassCard>
        ) : (
          <section className="df-import-list" aria-label="Import list">
            <div className="df-import-toolbar">
              <Tabs
                label="Filter by supplier"
                tabs={tabs}
                value={filter}
                onChange={(id) => setFilter(id as ImportFilter)}
              />
              <div className="df-row df-row--nowrap df-import-toolbar__end">
                <span className="df-subtle df-num df-import-toolbar__count">
                  {formatNumber(visible.length)} {visible.length === 1 ? "product" : "products"}
                </span>
                {visible.length > 0 ? (
                  <Button variant="ghost" size="sm" icon={allVisibleSelected ? "x" : "check"} onClick={selectAllVisible}>
                    {allVisibleSelected ? "Clear selection" : "Select all"}
                  </Button>
                ) : null}
              </div>
            </div>

            <motion.ul className="df-import-grid" layout={!reduced} transition={spring}>
              <AnimatePresence initial={false} mode="popLayout">
                {Array.from({ length: filter === "all" ? pendingCount : 0 }, (_, i) => (
                  <CardMotion key={`pending-${i}`} reduced={reduced}>
                    <SkeletonCard />
                  </CardMotion>
                ))}
                {visible.map((item, index) => (
                  <CardMotion key={item.id} reduced={reduced} index={index}>
                    <ImportCard
                      item={item}
                      currency={item.currency || shopCurrency}
                      selected={selected.has(item.id)}
                      pushing={pushing.has(item.id)}
                      removing={removing.has(item.id)}
                      editHref={editHref(item.id)}
                      canPush={Boolean(onPush)}
                      onToggle={() => toggle(item.id)}
                      onPush={() => onPush?.([item.id])}
                      onDelete={() => onDelete([item.id])}
                    />
                  </CardMotion>
                ))}
              </AnimatePresence>
            </motion.ul>

            <AnimatePresence initial={false}>
              {visible.length === 0 && !(filter === "all" && pendingCount > 0) ? (
                <motion.div
                  key="filtered-empty"
                  className="df-import-filtered-empty"
                  initial={{ opacity: 0, y: reduced ? 0 : 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={spring}
                >
                  <Icon name="search" size={20} />
                  <p className="df-muted">
                    Nothing from {filter === "all" ? "any supplier" : SOURCE_LABEL[filter]} in your import list yet.
                  </p>
                  <Button variant="ghost" size="sm" onClick={() => setFilter("all")}>
                    Show all products
                  </Button>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </section>
        )}
      </MotionPage>

      <BulkBar
        count={selectedIds.length}
        status={defaultProductStatus}
        pushing={bulkPushing}
        canPush={Boolean(onPush)}
        onClear={() => setSelected(new Set())}
        onPush={() => onPush?.(selectedIds)}
        onDelete={() => {
          onDelete(selectedIds);
          setSelected(new Set());
        }}
      />
    </>
  );
}

export default ImportView;

// ---------------------------------------------------------------------------
// Import limit card
// ---------------------------------------------------------------------------

function nextPlanFor(name: string): PlanDefinition | null {
  const n = name.trim().toLowerCase();
  const order: PlanDefinition[] = [PLANS.starter, PLANS.pro, PLANS.scale];
  const idx = order.findIndex((p) => n === p.name.toLowerCase() || n.startsWith(`${p.name.toLowerCase()} `));
  return order[(idx < 0 ? 0 : idx) + 1] ?? null;
}

function LimitCard({
  planName,
  limit,
  upgradeHref,
}: {
  planName: string;
  limit: number | null;
  upgradeHref: string;
}) {
  const next = nextPlanFor(planName);
  const allowance =
    next && next.importsPerMonth === null
      ? "unlimited imports"
      : next
        ? `${formatNumber(next.importsPerMonth ?? 0)} imports a month`
        : null;

  return (
    <section className="df-import-limit" aria-labelledby="df-import-limit-title" role="status">
      <span className="df-import-limit__icon" aria-hidden="true">
        <Icon name="import" size={18} />
      </span>
      <div className="df-import-limit__text">
        <h2 id="df-import-limit-title" className="df-import-limit__title">
          {limit ? `You've used all ${formatNumber(limit)} imports this month` : "You've reached this month's import limit"}
        </h2>
        <p className="df-import-limit__body">
          {allowance && next ? `${next.name} gives you ${allowance}. ` : ""}
          Everything already in your import list can still be edited and pushed, and your allowance resets on the 1st.
        </p>
        {limit ? (
          <div
            className="df-progress df-progress--critical df-import-limit__meter"
            role="meter"
            aria-label="Imports used this month"
            aria-valuemin={0}
            aria-valuemax={limit}
            aria-valuenow={limit}
          >
            <span className="df-progress__bar" style={{ width: "100%" }} />
          </div>
        ) : null}
      </div>
      {next ? (
        <div className="df-import-limit__actions">
          <Button href={upgradeHref} variant="primary" size="md">
            Upgrade to {next.name}
          </Button>
          <span className="df-import-limit__reassure">Billed through Shopify.</span>
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

interface ComposerProps {
  /** Monthly import limit reached: the Import buttons pause. */
  limitReached?: boolean;
  busy: boolean;
  error: string | null;
  results: ImportUrlResult[] | null;
  lastImportedKey: string | number | null;
  aliexpressConnected: boolean;
  allowMany: boolean;
  onImport: (url: string) => void;
  onImportMany?: (urls: string[]) => void;
  onDismissResults?: () => void;
}

function Composer({
  limitReached = false,
  busy,
  error,
  results,
  lastImportedKey,
  aliexpressConnected,
  allowMany,
  onImport,
  onImportMany,
  onDismissResults,
}: ComposerProps) {
  const reduced = useReducedMotion() ?? false;
  const [many, setMany] = useState(false);
  const [single, setSingle] = useState("");
  const [bulk, setBulk] = useState("");
  const [touched, setTouched] = useState(false);
  const firstKey = useRef(lastImportedKey);

  // Clear the composer after each successful import.
  useEffect(() => {
    if (lastImportedKey === firstKey.current) return;
    firstKey.current = lastImportedKey;
    setSingle("");
    setBulk("");
    setTouched(false);
  }, [lastImportedKey]);

  const detection = useMemo(() => detect(single), [single]);

  const links = useMemo(() => splitLinks(bulk), [bulk]);
  const bulkDetections = useMemo(() => links.map((l) => detect(l)), [links]);
  const bulkValid = bulkDetections.filter((d): d is Extract<Detection, { kind: "ok" }> => d.kind === "ok");
  const bulkInvalid = links.length - bulkValid.length;
  const overLimit = bulkValid.length > MAX_LINKS;

  const activeSources = new Set<SourceName>(
    many ? bulkValid.map((d) => d.source) : detection.kind === "ok" ? [detection.source] : [],
  );
  const perSource = (s: SourceName) => bulkValid.filter((d) => d.source === s).length;

  const singleError =
    error ?? (touched && detection.kind === "invalid" ? detection.message : null);

  const submitSingle = (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (detection.kind !== "ok" || busy || limitReached) return;
    onImport(detection.url);
  };

  const submitMany = (e?: FormEvent) => {
    e?.preventDefault();
    if (!onImportMany || bulkValid.length === 0 || overLimit || busy || limitReached) return;
    onImportMany(bulkValid.map((d) => d.url));
  };

  const onBulkKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitMany();
  };

  let status: { tone: "idle" | "ok" | "warn" | "error"; text: string };
  if (limitReached) {
    status = { tone: "idle", text: "Imports are paused until your allowance resets or you upgrade." };
  } else if (many) {
    if (links.length === 0) status = { tone: "idle", text: `Paste up to ${MAX_LINKS} links, one per line.` };
    else if (overLimit)
      status = { tone: "error", text: `${bulkValid.length} links. Import up to ${MAX_LINKS} at a time.` };
    else
      status = {
        tone: bulkInvalid > 0 ? "warn" : "ok",
        text:
          `${bulkValid.length} ${bulkValid.length === 1 ? "link" : "links"} ready` +
          (bulkInvalid > 0 ? `, ${bulkInvalid} not recognised and skipped` : ""),
      };
  } else if (detection.kind === "ok") {
    status =
      detection.source === "other"
        ? { tone: "warn", text: `${hostOf(detection.url)} isn't a known supplier. We'll read the public product page.` }
        : {
            tone: "ok",
            text: detection.productId
              ? `${SOURCE_LABEL[detection.source]} product ${detection.productId}`
              : `${SOURCE_LABEL[detection.source]} link. Open a single product page for the best result.`,
          };
  } else if (detection.kind === "invalid" && touched) {
    status = { tone: "error", text: detection.message };
  } else {
    status = { tone: "idle", text: "We recognise AliExpress, Alibaba and Temu links as you paste." };
  }

  return (
    <GlassCard as="section" padding="none" className="df-import-composer" aria-label="Import a product">
      <div className="df-import-composer__inner">
        <div className="df-import-composer__head">
          <div className="df-stack" style={{ ["--df-gap" as string]: "6px" }}>
            <span className="df-eyebrow">Add a product</span>
            <h2 className="df-h2 df-import-composer__title">
              {many ? "Paste several product links" : "Paste a product link"}
            </h2>
          </div>
          {allowMany ? (
            <Toggle
              name="multi"
              label="Several links"
              checked={many}
              onChange={(checked) => {
                setMany(checked);
                setTouched(false);
              }}
            />
          ) : null}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {many ? (
            <motion.form
              key="many"
              className="df-import-composer__form df-import-composer__form--many"
              onSubmit={submitMany}
              initial={{ opacity: 0, y: reduced ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduced ? 0 : -4 }}
              transition={spring}
            >
              <TextField
                label="Product links"
                labelHidden
                name="urls"
                multiline
                rows={5}
                value={bulk}
                spellCheck={false}
                autoComplete="off"
                placeholder={
                  "https://www.aliexpress.com/item/1005006842391175.html\nhttps://www.alibaba.com/product-detail/Desk-Lamp_1600935718842.html\nhttps://www.temu.com/ceramic-vase-g-601099512388153.html"
                }
                onChange={(e) => setBulk(e.target.value)}
                onKeyDown={onBulkKey}
                className="df-import-composer__field df-import-composer__field--many"
              />
              <div className="df-import-composer__actions">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  icon="import"
                  loading={busy}
                  disabled={bulkValid.length === 0 || overLimit || limitReached}
                >
                  {bulkValid.length > 1 ? `Import ${bulkValid.length} products` : "Import product"}
                </Button>
              </div>
            </motion.form>
          ) : (
            <motion.form
              key="single"
              className="df-import-composer__form"
              onSubmit={submitSingle}
              initial={{ opacity: 0, y: reduced ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduced ? 0 : -4 }}
              transition={spring}
            >
              <TextField
                label="Product link"
                labelHidden
                name="url"
                type="url"
                inputMode="url"
                value={single}
                spellCheck={false}
                autoComplete="off"
                placeholder="https://www.aliexpress.com/item/1005006842391175.html"
                prefix={<Icon name="link" size={18} />}
                error={singleError ?? undefined}
                onChange={(e) => setSingle(e.target.value)}
                onBlur={() => single.trim() && setTouched(true)}
                onPaste={(e) => {
                  const text = e.clipboardData.getData("text");
                  if (allowMany && splitLinks(text).length > 1) {
                    e.preventDefault();
                    setBulk(text);
                    setMany(true);
                  }
                }}
                className="df-import-composer__field"
              />
              <div className="df-import-composer__actions">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  icon="import"
                  loading={busy}
                  disabled={detection.kind !== "ok" || limitReached}
                >
                  Import
                </Button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        <div className="df-import-composer__meta">
          <ul className="df-import-chips" aria-label="Supported suppliers">
            {SUPPLIERS.map((s) => {
              const on = activeSources.has(s);
              const n = many ? perSource(s) : 0;
              return (
                <motion.li
                  key={s}
                  className={cx("df-import-chip", `df-import-chip--${s}`, on && "df-import-chip--on")}
                  animate={on && !reduced ? { scale: [1, 1.06, 1] } : { scale: 1 }}
                  transition={snappySpring}
                  aria-current={on ? "true" : undefined}
                >
                  <span className="df-import-chip__dot" aria-hidden="true" />
                  {SOURCE_LABEL[s]}
                  <AnimatePresence initial={false}>
                    {on ? (
                      <motion.span
                        key="mark"
                        className="df-import-chip__mark"
                        initial={{ opacity: 0, width: 0 }}
                        animate={{ opacity: 1, width: "auto" }}
                        exit={{ opacity: 0, width: 0 }}
                        transition={spring}
                      >
                        {many && n > 0 ? <span className="df-num">{n}</span> : <Icon name="check" size={12} />}
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ul>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={status.text}
              className={cx("df-import-status", `df-import-status--${status.tone}`)}
              role={status.tone === "error" ? "alert" : "status"}
              initial={{ opacity: 0, y: reduced ? 0 : 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              {status.tone === "ok" ? <Icon name="check" size={14} /> : null}
              {status.tone === "warn" || status.tone === "error" ? <Icon name="alert" size={14} /> : null}
              <span className="df-truncate">{status.text}</span>
            </motion.p>
          </AnimatePresence>
        </div>

        <p className="df-import-composer__note df-subtle">
          <Icon name="info" size={14} />
          <span>
            {aliexpressConnected
              ? "AliExpress imports use your connected account, so every variant, stock level and cost comes through."
              : "Connect AliExpress in Settings to import every variant and live cost."}{" "}
            Alibaba and Temu pages load best through the browser extension.
          </span>
        </p>

        <AnimatePresence initial={false}>
          {results && results.length > 0 ? (
            <motion.div
              key="results"
              className="df-import-results"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={gentleSpring}
            >
              <div className="df-row df-row--between df-import-results__head">
                <span className="df-h4">
                  {results.filter((r) => r.ok).length} of {results.length} imported
                </span>
                {onDismissResults ? (
                  <Button variant="ghost" size="sm" icon="x" aria-label="Dismiss results" onClick={onDismissResults} />
                ) : null}
              </div>
              <ul className="df-import-results__list">
                {results.map((r, i) => (
                  <motion.li
                    key={`${r.url}-${i}`}
                    className={cx("df-import-result", r.ok ? "df-import-result--ok" : "df-import-result--error")}
                    initial={{ opacity: 0, x: reduced ? 0 : -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ ...spring, delay: reduced ? 0 : i * 0.04 }}
                  >
                    <span className="df-import-result__icon" aria-hidden="true">
                      <Icon name={r.ok ? "check" : "alert"} size={14} />
                    </span>
                    <span className="df-import-result__text">
                      <span className="df-truncate df-import-result__title">{r.ok ? r.title || hostOf(r.url) : hostOf(r.url)}</span>
                      <span className="df-truncate df-subtle df-small">{r.ok ? r.url : r.error || "Couldn't import this link."}</span>
                    </span>
                    {r.source ? <SourceBadge source={r.source} /> : null}
                  </motion.li>
                ))}
              </ul>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

// forwardRef: AnimatePresence mode="popLayout" measures each exiting child
// through a ref, so the wrapper must pass it on to the <li>.
const CardMotion = forwardRef<
  HTMLLIElement,
  { children: ReactNode; reduced: boolean; index?: number }
>(function CardMotion({ children, reduced, index = 0 }, ref) {
  return (
    <motion.li
      ref={ref}
      className="df-import-grid__cell"
      layout={!reduced}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, filter: "blur(2px)" }}
      transition={{ ...spring, delay: reduced ? 0 : Math.min(index, 12) * 0.03, opacity: { duration: 0.2 } }}
    >
      {children}
    </motion.li>
  );
});

interface ImportCardProps {
  item: ImportListItem;
  currency: string;
  selected: boolean;
  pushing: boolean;
  removing: boolean;
  editHref: string;
  canPush: boolean;
  onToggle: () => void;
  onPush: () => void;
  onDelete: () => void;
}

function ImportCard({
  item,
  currency,
  selected,
  pushing,
  removing,
  editHref,
  canPush,
  onToggle,
  onPush,
  onDelete,
}: ImportCardProps) {
  const margin = marginOf(item);
  const profit = item.priceMin - item.costMin;
  const checkboxId = `df-import-select-${item.id}`;

  return (
    <GlassCard
      as="article"
      padding="none"
      interactive
      className={cx("df-import-card", selected && "df-import-card--selected", removing && "df-import-card--busy")}
      aria-busy={pushing || removing || undefined}
    >
      <div className="df-import-card__media">
        <ProductThumb src={item.image} alt={item.title} size={320} radius={0} className="df-import-card__thumb" />
        <label className="df-import-check" htmlFor={checkboxId}>
          <input
            id={checkboxId}
            type="checkbox"
            className="df-import-check__input"
            checked={selected}
            onChange={onToggle}
          />
          <span className="df-import-check__box" aria-hidden="true">
            <Icon name="check" size={12} />
          </span>
          <span className="df-visually-hidden">Select {item.title}</span>
        </label>
        <SourceBadge source={item.source} className="df-import-card__source" />
        {item.imageCount > 1 ? (
          <span className="df-import-card__count df-num" title={`${item.imageCount} images`}>
            <Icon name="image" size={12} />
            {item.imageCount}
          </span>
        ) : null}
      </div>

      <div className="df-import-card__body">
        <h3 className="df-import-card__title df-clamp-2" title={item.title}>
          <Link to={editHref} className="df-import-card__link">
            {item.title}
          </Link>
        </h3>
        <p className="df-import-card__meta df-subtle">
          <span className="df-num">
            {item.variantCount} {item.variantCount === 1 ? "variant" : "variants"}
          </span>
          <span aria-hidden="true">·</span>
          <span>{hostOf(item.sourceUrl)}</span>
        </p>

        <div className="df-import-price">
          <div className="df-import-price__col">
            <span className="df-import-price__label">Cost</span>
            <span className="df-num df-import-price__cost">{priceRange(item.costMin, item.costMax, currency)}</span>
          </div>
          <span className="df-import-price__arrow" aria-hidden="true">
            <Icon name="arrow-right" size={14} />
          </span>
          <div className="df-import-price__col">
            <span className="df-import-price__label">Price</span>
            <span className="df-num df-import-price__value">{priceRange(item.priceMin, item.priceMax, currency)}</span>
          </div>
          <Badge tone={marginTone(margin)} className="df-import-price__margin">
            <span className="df-num" title={`${formatMoney(profit, currency)} profit on the lowest price`}>
              {margin === null ? "No price" : `${formatPercent(margin, { decimals: 0 })} margin`}
            </span>
          </Badge>
        </div>
      </div>

      <div className="df-import-card__actions">
        {/* Neutral per-card actions: the composer's Import and the bulk bar's
            Push are the only filled blue buttons on this page. */}
        {canPush ? (
          <Button variant="secondary" size="sm" icon="arrow-right" loading={pushing} disabled={removing} onClick={onPush}>
            Push
          </Button>
        ) : null}
        <Button href={editHref} variant="ghost" size="sm" icon="settings">
          Edit
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon="trash"
          className="df-import-card__remove"
          aria-label={`Remove ${item.title}`}
          title="Remove from import list"
          disabled={pushing || removing}
          onClick={onDelete}
        />
      </div>
    </GlassCard>
  );
}

function SkeletonCard() {
  return (
    <GlassCard as="article" padding="none" className="df-import-card df-import-card--skeleton" aria-busy="true">
      <div className="df-import-card__media">
        <Skeleton width="100%" height="100%" radius={0} />
        <span className="df-import-card__fetching">
          <Icon name="refresh" size={14} />
          Fetching product
        </span>
      </div>
      <div className="df-import-card__body">
        <Skeleton width="88%" height={14} />
        <Skeleton width="62%" height={14} />
        <Skeleton width="40%" height={11} />
        <div className="df-row df-row--nowrap" style={{ ["--df-gap" as string]: "12px", marginTop: 6 }}>
          <Skeleton width={70} height={30} radius={8} />
          <Skeleton width={70} height={30} radius={8} />
          <Skeleton width={64} height={22} radius={999} />
        </div>
      </div>
      <div className="df-import-card__actions">
        <Skeleton width={64} height={30} radius={10} />
        <Skeleton width={64} height={30} radius={10} />
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Bulk bar
// ---------------------------------------------------------------------------

function BulkBar({
  count,
  status,
  pushing,
  canPush,
  onClear,
  onPush,
  onDelete,
}: {
  count: number;
  status: ProductStatusDefault;
  pushing: boolean;
  canPush: boolean;
  onClear: () => void;
  onPush: () => void;
  onDelete: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <div className="df-import-bulk-dock">
    <AnimatePresence>
      {count > 0 ? (
        <motion.div
          key="bulk"
          className="df-import-bulk"
          role="region"
          aria-label="Bulk actions"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 96, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 96, scale: 0.96 }}
          transition={gentleSpring}
        >
          <div className="df-import-bulk__count">
            <motion.span
              key={count}
              className="df-import-bulk__num df-num"
              initial={reduced ? false : { y: -8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={snappySpring}
            >
              {count}
            </motion.span>
            <span>
              selected
              <span className="df-import-bulk__hint df-subtle">
                Pushes as {status === "ACTIVE" ? "active" : "draft"}
              </span>
            </span>
          </div>
          <div className="df-import-bulk__actions">
            <Button variant="ghost" size="sm" onClick={onClear}>
              Clear
            </Button>
            <Button variant="danger" size="sm" icon="trash" disabled={pushing} onClick={onDelete}>
              Remove
            </Button>
            {canPush ? (
              <Button variant="primary" size="md" icon="arrow-right" loading={pushing} onClick={onPush}>
                Push {count} to Shopify
              </Button>
            ) : null}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preview props (dev gallery)
// ---------------------------------------------------------------------------

const noop = () => {};

export const previewProps: ImportViewProps = {
  items: mockImportList.filter((i) => i.status === "draft"),
  currency: "USD",
  defaultProductStatus: "DRAFT",
  aliexpressConnected: true,
  importing: 1,
  pushingIds: [],
  onImport: noop,
  onImportMany: noop,
  onDelete: noop,
  onPush: noop,
};
