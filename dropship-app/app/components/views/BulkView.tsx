import { useCallback, useId, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AnimatedNumber,
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  SourceBadge,
  StaggerItem,
  cx,
  formatMoney,
  gentleSpring,
  spring,
  type BadgeTone,
  type IconName,
} from "../ui";
import { BULK_CHUNK_SIZE, BULK_MAX_ROWS, summarizeRows, type BulkRow, type BulkRowStatus } from "../../lib/bulk";
import { toCsv } from "../../lib/csv";
import type { PricingRules } from "../../lib/pricing";
import "../../styles/features/bulk.css";

export type BulkPhase = "idle" | "preview" | "running" | "stopping" | "stopped" | "finished";

export interface RepriceSummary {
  ok: boolean;
  drafts: number;
  updated: number;
  variants: number;
  skippedNoCost: number;
  error: string | null;
}

export interface BulkViewProps {
  counts: { drafts: number; pushed: number; total: number };
  rules: PricingRules;
  currency: string;
  aliexpressConnected: boolean;
  rows: BulkRow[];
  warnings: string[];
  headerDetected: boolean;
  /** File name the rows came from, or null for pasted text. */
  sourceName: string | null;
  phase: BulkPhase;
  onLoadText: (text: string, fileName: string | null) => void;
  onStart: () => void;
  onStop: () => void;
  onRetryFailed: () => void;
  onRemoveRow: (key: string) => void;
  onReset: () => void;
  exporting: boolean;
  onExport: () => void;
  repricing: boolean;
  repriceResult: RepriceSummary | null;
  onReprice: () => void;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;

const STATUS_META: Record<BulkRowStatus, { label: string; tone: BadgeTone; icon?: IconName }> = {
  queued: { label: "Queued", tone: "neutral", icon: "clock" },
  importing: { label: "Importing", tone: "accent" },
  done: { label: "Imported", tone: "success", icon: "check" },
  skipped: { label: "Skipped", tone: "neutral", icon: "info" },
  failed: { label: "Failed", tone: "critical", icon: "x" },
  invalid: { label: "Can't import", tone: "warning", icon: "alert" },
  duplicate: { label: "Duplicate", tone: "neutral", icon: "copy" },
};

function describeRules(rules: PricingRules, currency: string) {
  const parts = [`Cost × ${rules.priceMultiplier}`];
  if (rules.priceFixedAdd) parts.push(`+ ${formatMoney(rules.priceFixedAdd, currency)}`);
  const ending = rules.roundToCents >= 0 ? `ends in .${String(rules.roundToCents).padStart(2, "0")}` : "no rounding";
  const compare =
    rules.compareAtMultiplier > 1 ? `compare-at × ${rules.compareAtMultiplier}` : "no compare-at price";
  return `${parts.join(" ")}, ${ending}, ${compare}`;
}

function shortUrl(url: string) {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 42 ? `${u.pathname.slice(0, 40)}…` : u.pathname;
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return url;
  }
}

function downloadTemplate() {
  const csv = toCsv(
    [
      ["url", "title", "price"],
      ["https://www.aliexpress.com/item/1005006000000000.html", "Minimal ceramic vase", "24.99"],
      ["https://www.temu.com/example-product-g-601099500000000.html", "", ""],
    ],
    { bom: true },
  );
  const href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = "dropflow-bulk-import-template.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

// ---------------------------------------------------------------------------
// Input: drop a file or paste links
// ---------------------------------------------------------------------------

function ImportInput({
  onLoadText,
  aliexpressConnected,
}: Pick<BulkViewProps, "onLoadText" | "aliexpressConnected">) {
  const reduced = useReducedMotion() ?? false;
  const fileRef = useRef<HTMLInputElement>(null);
  const pasteId = useId();
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");

  const readFile = useCallback(
    (file: File) => {
      setFileError(null);
      if (!/\.(csv|tsv|txt)$/i.test(file.name) && !/csv|text/.test(file.type)) {
        setFileError("Choose a .csv, .tsv or .txt file. Excel files need to be saved as CSV first.");
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError("That file is larger than 2 MB. Split it into smaller files.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => onLoadText(String(reader.result ?? ""), file.name);
      reader.onerror = () => setFileError("The file couldn't be read. Try saving it again as CSV (UTF-8).");
      reader.readAsText(file, "utf-8");
    },
    [onLoadText],
  );

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readFile(file);
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readFile(file);
    e.target.value = "";
  };

  return (
    <div className="df-bulk-input">
      <motion.label
        className={cx("df-bulk-drop", dragging && "df-bulk-drop--active")}
        onDragOver={(e: DragEvent<HTMLLabelElement>) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        animate={reduced ? undefined : { scale: dragging ? 1.01 : 1 }}
        transition={spring}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="df-visually-hidden"
          onChange={onPick}
        />
        <span className="df-bulk-drop__orb" aria-hidden="true">
          <Icon name="import" size={22} />
        </span>
        <span className="df-bulk-drop__title">Drop a CSV file here</span>
        <span className="df-bulk-drop__body">
          or <span className="df-bulk-drop__link">choose a file</span>. One supplier link per row, with optional
          <code>title</code> and <code>price</code> columns.
        </span>
        {fileError ? (
          <span className="df-bulk-drop__error" role="alert">
            <Icon name="alert" size={13} /> {fileError}
          </span>
        ) : null}
      </motion.label>

      <div className="df-bulk-paste">
        <label htmlFor={pasteId} className="df-field__label">
          Or paste links
        </label>
        <textarea
          id={pasteId}
          className="df-field__input df-bulk-paste__area"
          rows={6}
          spellCheck={false}
          placeholder={"https://www.aliexpress.com/item/1005006….html\nhttps://www.alibaba.com/product-detail/…_1600….html, Custom title, 19.99"}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <div className="df-bulk-paste__actions">
          <Button variant="ghost" size="sm" onClick={downloadTemplate}>
            Download template
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!pasted.trim()}
            onClick={() => onLoadText(pasted, null)}
          >
            Preview rows
          </Button>
        </div>
        {!aliexpressConnected ? (
          <p className="df-bulk-note">
            <Icon name="info" size={13} /> AliExpress isn't connected, so AliExpress rows are read from the public page
            and may miss variants. Connect it in Settings for full data.
          </p>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function StatusPill({ row }: { row: BulkRow }) {
  const reduced = useReducedMotion() ?? false;
  const meta = STATUS_META[row.status];
  return (
    <span className="df-bulk-status" aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={row.status}
          className="df-bulk-status__inner"
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: -4 }}
          transition={spring}
        >
          <Badge tone={meta.tone} className={cx(row.status === "importing" && "df-bulk-status--live")}>
            {row.status === "importing" ? (
              <span className="df-bulk-pulse" aria-hidden="true" />
            ) : meta.icon ? (
              <Icon name={meta.icon} size={12} />
            ) : null}
            {meta.label}
          </Badge>
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function RowsTable({
  rows,
  currency,
  locked,
  onRemoveRow,
}: {
  rows: BulkRow[];
  currency: string;
  locked: boolean;
  onRemoveRow: (key: string) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const animateLayout = rows.length <= 80 && !reduced;
  return (
    <div className="df-table-wrap df-bulk-table-wrap">
      <table className="df-table df-bulk-table">
        <thead>
          <tr>
            <th scope="col" className="df-bulk-col-line">Line</th>
            <th scope="col">Product</th>
            <th scope="col" className="df-num df-bulk-col-price">Price override</th>
            <th scope="col">Status</th>
            <th scope="col" className="df-bulk-col-actions">
              <span className="df-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {rows.map((row, i) => (
              <motion.tr
                key={row.key}
                layout={animateLayout ? "position" : false}
                className={cx("df-bulk-row", `df-bulk-row--${row.status}`)}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { ...spring, delay: Math.min(i, 24) * 0.02 } }}
                exit={{ opacity: 0, transition: { duration: 0.16 } }}
              >
                <td className="df-bulk-col-line df-num">{row.line}</td>
                <td>
                  <div className="df-bulk-product">
                    {row.source ? <SourceBadge source={row.source} /> : <Badge tone="warning">Unknown</Badge>}
                    <div className="df-bulk-product__text">
                      <span className="df-bulk-product__title">
                        {row.savedTitle ?? row.title ?? <span className="df-bulk-muted">Supplier title</span>}
                      </span>
                      <a
                        className="df-bulk-product__url"
                        href={row.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={row.url}
                      >
                        {shortUrl(row.url) || "No link"}
                      </a>
                      {row.message ? (
                        <span
                          className={cx(
                            "df-bulk-product__message",
                            (row.status === "failed" || row.status === "invalid") && "df-bulk-product__message--error",
                          )}
                        >
                          {row.message}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </td>
                <td className="df-num df-bulk-col-price">
                  {row.price !== null ? formatMoney(row.price, currency) : <span className="df-bulk-muted">Rules</span>}
                </td>
                <td>
                  <StatusPill row={row} />
                </td>
                <td className="df-bulk-col-actions">
                  {row.importId && (row.status === "done" || row.status === "skipped") ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      href={`/app/import/${row.importId}`}
                      iconEnd="arrow-right"
                      aria-label={`Open ${row.savedTitle ?? "product"}`}
                    >
                      Open
                    </Button>
                  ) : !locked && row.status !== "importing" && row.status !== "done" ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="x"
                      aria-label={`Remove line ${row.line}`}
                      onClick={() => onRemoveRow(row.key)}
                    />
                  ) : null}
                </td>
              </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Progress + controls
// ---------------------------------------------------------------------------

function ImportPanel(props: BulkViewProps) {
  const { rows, phase, currency, warnings, headerDetected, sourceName } = props;
  const reduced = useReducedMotion() ?? false;
  const s = useMemo(() => summarizeRows(rows), [rows]);
  const settled = s.done + s.skipped + s.failed;
  const progress = s.ready ? settled / s.ready : 0;
  const active = phase === "running" || phase === "stopping";
  const chunks = Math.ceil(s.queued / BULK_CHUNK_SIZE);

  let headline: string;
  if (phase === "preview") headline = `${s.queued} ${s.queued === 1 ? "product" : "products"} ready to import`;
  else if (phase === "running") headline = `Importing ${settled + s.importing} of ${s.ready}`;
  else if (phase === "stopping") headline = "Finishing the current batch";
  else if (phase === "stopped") headline = `Paused after ${settled} of ${s.ready}`;
  else headline = s.failed ? `Imported ${s.done}, ${s.failed} failed` : `Imported ${s.done} ${s.done === 1 ? "product" : "products"}`;

  return (
    <GlassCard padding="lg" className="df-bulk-panel">
      <div className="df-bulk-panel__head">
        <div>
          <span className="df-eyebrow">{sourceName ?? "Pasted links"}{headerDetected ? " · header row detected" : ""}</span>
          <h2 className="df-bulk-panel__title">{headline}</h2>
          <div className="df-bulk-counts">
            <span><strong><AnimatedNumber value={s.done} /></strong> imported</span>
            {s.skipped ? <span><strong><AnimatedNumber value={s.skipped} /></strong> skipped</span> : null}
            {s.failed ? <span className="df-bulk-counts--bad"><strong><AnimatedNumber value={s.failed} /></strong> failed</span> : null}
            {s.invalid ? <span className="df-bulk-counts--warn"><strong>{s.invalid}</strong> can't import</span> : null}
            {s.duplicate ? <span><strong>{s.duplicate}</strong> duplicate</span> : null}
            {s.queued && !active ? <span><strong>{s.queued}</strong> queued{chunks > 1 ? ` · ${chunks} batches` : ""}</span> : null}
          </div>
        </div>
        <div className="df-bulk-panel__actions">
          {active ? (
            <Button variant="secondary" loading={phase === "stopping"} onClick={props.onStop} icon="x">
              {phase === "stopping" ? "Stopping" : "Stop"}
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={props.onReset}>
                Start over
              </Button>
              {s.failed > 0 && phase !== "preview" ? (
                <Button variant="secondary" icon="refresh" onClick={props.onRetryFailed}>
                  Retry {s.failed} failed
                </Button>
              ) : null}
              {s.queued > 0 ? (
                <Button variant="primary" icon="import" onClick={props.onStart}>
                  {phase === "stopped" ? `Resume (${s.queued})` : `Import ${s.queued}`}
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {phase !== "preview" ? (
        <div
          className="df-bulk-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={s.ready}
          aria-valuenow={settled}
          aria-label="Import progress"
        >
          <motion.div
            className={cx("df-bulk-progress__bar", active && "df-bulk-progress__bar--live")}
            initial={false}
            animate={{ width: `${Math.max(progress * 100, active ? 2 : 0)}%` }}
            transition={reduced ? { duration: 0 } : gentleSpring}
          />
          {s.failed > 0 ? (
            <motion.div
              className="df-bulk-progress__fail"
              initial={false}
              animate={{ width: `${(s.failed / Math.max(s.ready, 1)) * 100}%` }}
              transition={reduced ? { duration: 0 } : gentleSpring}
            />
          ) : null}
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {warnings.length ? (
          <motion.ul
            key="bulk-warnings"
            className="df-bulk-warnings"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring}
          >
            {warnings.map((w) => (
              <li key={w}>
                <Icon name="alert" size={13} /> {w}
              </li>
            ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>

      <RowsTable rows={rows} currency={currency} locked={active} onRemoveRow={props.onRemoveRow} />
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Export + reprice
// ---------------------------------------------------------------------------

function RepriceCard({
  counts,
  rules,
  currency,
  repricing,
  repriceResult,
  onReprice,
}: Pick<BulkViewProps, "counts" | "rules" | "currency" | "repricing" | "repriceResult" | "onReprice">) {
  const [confirming, setConfirming] = useState(false);
  return (
    <GlassCard padding="lg" className="df-bulk-tool">
      <span className="df-bulk-tool__icon df-bulk-tool__icon--indigo" aria-hidden="true">
        <Icon name="tag" size={18} />
      </span>
      <h2 className="df-bulk-tool__title">Reprice drafts</h2>
      <p className="df-bulk-tool__body">
        Apply your current pricing rules to every product still in the import list. Manual price edits on drafts are
        replaced; pushed products are not touched.
      </p>
      <p className="df-bulk-rule">{describeRules(rules, currency)}</p>
      <AnimatePresence mode="wait" initial={false}>
        {repriceResult && !repricing ? (
          <motion.p
            key={`${repriceResult.updated}-${repriceResult.variants}-${repriceResult.error}`}
            className={cx("df-bulk-result", !repriceResult.ok && "df-bulk-result--error")}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={spring}
          >
            {repriceResult.ok
              ? repriceResult.updated
                ? `Updated ${repriceResult.variants} ${repriceResult.variants === 1 ? "variant" : "variants"} across ${repriceResult.updated} of ${repriceResult.drafts} drafts.`
                : `All ${repriceResult.drafts} drafts already match your rules.`
              : repriceResult.error}
            {repriceResult.ok && repriceResult.skippedNoCost
              ? ` ${repriceResult.skippedNoCost} ${repriceResult.skippedNoCost === 1 ? "variant has" : "variants have"} no supplier cost and kept ${repriceResult.skippedNoCost === 1 ? "its" : "their"} price.`
              : ""}
          </motion.p>
        ) : null}
      </AnimatePresence>
      <div className="df-bulk-tool__actions">
        {confirming ? (
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={repricing}
              onClick={() => {
                setConfirming(false);
                onReprice();
              }}
            >
              Reprice {counts.drafts} {counts.drafts === 1 ? "draft" : "drafts"}
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            icon="refresh"
            loading={repricing}
            disabled={counts.drafts === 0}
            onClick={() => setConfirming(true)}
          >
            {counts.drafts === 0 ? "No drafts to reprice" : "Reprice drafts"}
          </Button>
        )}
        <Button variant="ghost" size="sm" href="/app/settings">
          Edit rules
        </Button>
      </div>
    </GlassCard>
  );
}

function ExportCard({ counts, exporting, onExport }: Pick<BulkViewProps, "counts" | "exporting" | "onExport">) {
  return (
    <GlassCard padding="lg" className="df-bulk-tool">
      <span className="df-bulk-tool__icon" aria-hidden="true">
        <Icon name="box" size={18} />
      </span>
      <h2 className="df-bulk-tool__title">Export products</h2>
      <p className="df-bulk-tool__body">
        Download every imported product as CSV: title, supplier, link, status, variant count, lowest cost and price,
        and Shopify ID.
      </p>
      <div className="df-bulk-export-stats">
        <span>
          <strong><AnimatedNumber value={counts.drafts} /></strong> drafts
        </span>
        <span>
          <strong><AnimatedNumber value={counts.pushed} /></strong> pushed
        </span>
      </div>
      <div className="df-bulk-tool__actions">
        <Button variant="secondary" icon="external" loading={exporting} disabled={counts.total === 0} onClick={onExport}>
          {counts.total === 0 ? "Nothing to export yet" : `Export ${counts.total} as CSV`}
        </Button>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function BulkView(props: BulkViewProps) {
  const { rows, phase } = props;
  const reduced = useReducedMotion() ?? false;
  const hasRows = rows.length > 0;

  return (
    <MotionPage className="df-bulk">
      <PageHeader
        eyebrow="Bulk"
        title="Bulk operations"
        subtitle={`Import up to ${BULK_MAX_ROWS} supplier links at once, export your catalogue, and reprice every draft in one step.`}
        actions={
          <Button variant="secondary" icon="external" loading={props.exporting} disabled={props.counts.total === 0} onClick={props.onExport}>
            Export CSV
          </Button>
        }
      />

      <StaggerItem>
        <AnimatePresence mode="wait" initial={false}>
          {hasRows && phase !== "idle" ? (
            <motion.div
              key="panel"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={gentleSpring}
            >
              <ImportPanel {...props} />
            </motion.div>
          ) : (
            <motion.div
              key="input"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={gentleSpring}
            >
              <GlassCard padding="lg" className="df-bulk-hero">
                <div className="df-bulk-hero__intro">
                  <span className="df-eyebrow">Import many</span>
                  <h2 className="df-bulk-hero__title">Bring a whole list of products in at once</h2>
                  <p className="df-bulk-hero__body">
                    Links from AliExpress, Alibaba and Temu are detected automatically. Rows are imported{" "}
                    {BULK_CHUNK_SIZE} at a time and land in your import list as drafts.
                  </p>
                </div>
                <ImportInput onLoadText={props.onLoadText} aliexpressConnected={props.aliexpressConnected} />
                {props.warnings.length ? (
                  <ul className="df-bulk-warnings">
                    {props.warnings.map((w) => (
                      <li key={w}>
                        <Icon name="alert" size={13} /> {w}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </GlassCard>
            </motion.div>
          )}
        </AnimatePresence>
      </StaggerItem>

      <StaggerItem className="df-bulk-tools">
        <ExportCard counts={props.counts} exporting={props.exporting} onExport={props.onExport} />
        <RepriceCard
          counts={props.counts}
          rules={props.rules}
          currency={props.currency}
          repricing={props.repricing}
          repriceResult={props.repriceResult}
          onReprice={props.onReprice}
        />
      </StaggerItem>

      {props.counts.total === 0 && !hasRows ? (
        <StaggerItem>
          <EmptyState
            art="import"
            title="Your import list is empty"
            body="Import a CSV of supplier links above, or paste a single link on the Import page."
            action={
              <Button variant="secondary" href="/app/import">
                Go to Import
              </Button>
            }
          />
        </StaggerItem>
      ) : null}
    </MotionPage>
  );
}

// ---------------------------------------------------------------------------
// Preview data for /preview/Bulk (dev only): a run part-way through.
// ---------------------------------------------------------------------------

const previewRow = (
  line: number,
  url: string,
  source: BulkRow["source"],
  status: BulkRowStatus,
  savedTitle: string | null = null,
  message: string | null = null,
): BulkRow => ({ key: `r${line}`, line, url, source, title: null, price: null, status, message, importId: null, savedTitle });

export const previewProps: BulkViewProps = {
  counts: { drafts: 18, pushed: 42, total: 60 },
  rules: { priceMultiplier: 2.4, priceFixedAdd: 1.5, compareAtMultiplier: 1.35, roundToCents: 99 },
  currency: "USD",
  aliexpressConnected: true,
  rows: [
    previewRow(2, "https://www.aliexpress.com/item/1005006100000001.html", "aliexpress", "done", "Ceramic Pour-Over Mug, 350 ml"),
    previewRow(3, "https://www.aliexpress.com/item/1005006100000002.html", "aliexpress", "done", "Minimal Arc Desk Lamp"),
    previewRow(4, "https://www.alibaba.com/product-detail/planter_1600000000001.html", "alibaba", "skipped", "Self-Watering Planter", "Already in your store, left unchanged."),
    previewRow(5, "https://www.temu.com/steel-bottle-g-601099500000001.html", "temu", "importing"),
    previewRow(6, "https://www.aliexpress.com/item/1005006100000005.html", "aliexpress", "queued"),
    previewRow(7, "https://www.aliexpress.com/item/1005006100000006.html", "aliexpress", "queued"),
    previewRow(8, "https://example.com/not-a-supplier", null, "invalid", null, "This link isn't from a supported supplier."),
  ],
  warnings: [],
  headerDetected: true,
  sourceName: "best-sellers.csv",
  phase: "running",
  onLoadText: () => {},
  onStart: () => {},
  onStop: () => {},
  onRetryFailed: () => {},
  onRemoveRow: () => {},
  onReset: () => {},
  exporting: false,
  onExport: () => {},
  repricing: false,
  repriceResult: null,
  onReprice: () => {},
};
