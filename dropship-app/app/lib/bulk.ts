// Bulk import: turn CSV / pasted text into import rows, and validate the
// chunks the client sends to the server. Pure, so it runs on both sides.

import { parseCsv } from "./csv";
import { detectSource } from "./sources/detect";
import type { SourceName } from "./types";

/** Rows imported per server request. Keeps each request well under a minute. */
export const BULK_CHUNK_SIZE = 10;
/** Most rows one bulk import accepts. */
export const BULK_MAX_ROWS = 500;
export const BULK_TITLE_MAX = 255;
export const BULK_PRICE_MAX = 1_000_000;

export type BulkRowStatus =
  | "invalid" // can't be imported (bad link, bad price); never sent
  | "duplicate" // same link appears earlier in the file; never sent
  | "queued"
  | "importing"
  | "done"
  | "skipped" // already pushed to Shopify, left unchanged
  | "failed";

export interface BulkRow {
  /** Stable id for React keys and matching server results. */
  key: string;
  /** Line in the source text, for messages. */
  line: number;
  url: string;
  source: SourceName | null;
  /** Custom title override, or null to keep the supplier's. */
  title: string | null;
  /** Selling price override for every variant, or null to use pricing rules. */
  price: number | null;
  status: BulkRowStatus;
  message: string | null;
  importId: string | null;
  /** Title of the saved import-list product. */
  savedTitle: string | null;
}

export interface BulkParseResult {
  rows: BulkRow[];
  headerDetected: boolean;
  warnings: string[];
}

/** What the client sends per row; validated again on the server. */
export interface BulkImportItem {
  key: string;
  url: string;
  title: string | null;
  price: number | null;
}

export interface BulkItemResult {
  key: string;
  status: "done" | "skipped" | "failed";
  message: string | null;
  importId: string | null;
  title: string | null;
}

const URL_ALIASES = ["url", "urls", "link", "links", "product url", "product link", "source url", "supplier url", "supplier link", "source link", "href"];
const TITLE_ALIASES = ["title", "custom title", "product title", "name", "product name", "title override"];
const PRICE_ALIASES = ["price", "custom price", "price override", "selling price", "sale price", "retail price"];

function normHeader(s: string) {
  return s.toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();
}

const looksLikeUrl = (s: string) => /^https?:\/\//i.test(s.trim());

/**
 * Parse a price cell. Accepts "12.99", "$12.99", "12,99", "1,299.50",
 * "1.299,50" and "USD 12". Returns null for an empty cell and NaN when the
 * cell has text that isn't a usable price.
 */
export function parsePriceCell(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  let s = raw.replace(/[^\d.,\-]/g, "");
  if (raw.trim() === "") return null;
  if (!/\d/.test(s) || s.includes("-")) return Number.NaN;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot !== -1 && lastComma !== -1) {
    // Whichever comes last is the decimal mark.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma !== -1) {
    // A lone comma followed by 1-2 digits is a decimal comma; otherwise thousands.
    const decimals = s.length - lastComma - 1;
    s = (s.match(/,/g)?.length === 1 && decimals > 0 && decimals <= 2) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if ((s.match(/\./g)?.length ?? 0) > 1) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return Number.NaN;
  return Math.round(n * 100) / 100;
}

/** Canonical form used to spot the same product link twice. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url.trim());
    u.hash = "";
    const host = u.hostname.toLowerCase().replace(/^(www|m|[a-z]{2})\./, "");
    return `${host}${u.pathname.replace(/\/+$/, "")}`.toLowerCase() + u.search;
  } catch {
    return url.trim().toLowerCase();
  }
}

function cleanTitle(raw: string | undefined): string | null {
  const t = (raw ?? "").replace(/\s+/g, " ").trim();
  return t ? t : null;
}

interface RawRow {
  line: number;
  url: string;
  title: string | null;
  priceRaw: string | null;
}

/**
 * Build import rows from CSV text or a pasted list. With a header row the
 * url / title / price columns are found by name (url, link, product url,
 * title, name, price, price override, ...). Without one, a line is
 * "url[, title[, price]]", and lines holding several links become one row each.
 */
export function parseBulkInput(text: string): BulkParseResult {
  const warnings: string[] = [];
  const csv = parseCsv(text, { maxRows: BULK_MAX_ROWS * 2 + 1 });
  warnings.push(...csv.warnings);
  const records = csv.records;
  if (records.length === 0) return { rows: [], headerDetected: false, warnings };

  const header = records[0].cells.map(normHeader);
  const urlCol = header.findIndex((h) => URL_ALIASES.includes(h));
  const headerDetected =
    urlCol !== -1 || (!records[0].cells.some(looksLikeUrl) && records.length > 1 && records[0].cells.length > 1);

  const raw: RawRow[] = [];
  if (headerDetected) {
    let uCol = urlCol;
    if (uCol === -1) {
      // Header present but the link column has an unusual name: use the first
      // column whose values are links.
      const sample = records.slice(1, 6);
      uCol = header.findIndex((_, i) => sample.some((r) => looksLikeUrl(r.cells[i] ?? "")));
      if (uCol === -1) {
        warnings.push(
          'No column of product links was found. Name it "url" (optionally add "title" and "price" columns).',
        );
        return { rows: [], headerDetected, warnings };
      }
    }
    const tCol = header.findIndex((h) => TITLE_ALIASES.includes(h));
    const pCol = header.findIndex((h) => PRICE_ALIASES.includes(h));
    for (const r of records.slice(1)) {
      raw.push({
        line: r.line,
        url: (r.cells[uCol] ?? "").trim(),
        title: tCol === -1 ? null : cleanTitle(r.cells[tCol]),
        priceRaw: pCol === -1 ? null : (r.cells[pCol] ?? "").trim() || null,
      });
    }
  } else {
    for (const r of records) {
      const cells = r.cells.map((c) => c.trim());
      const links = cells.filter(looksLikeUrl);
      if (links.length > 1) {
        // "url1, url2, url3" or space-separated links: one row per link.
        for (const l of links) for (const part of l.split(/\s+/).filter(looksLikeUrl)) raw.push({ line: r.line, url: part, title: null, priceRaw: null });
        continue;
      }
      const spaced = (cells[0] ?? "").split(/\s+/).filter(looksLikeUrl);
      if (cells.length === 1 && spaced.length > 1) {
        for (const part of spaced) raw.push({ line: r.line, url: part, title: null, priceRaw: null });
        continue;
      }
      raw.push({
        line: r.line,
        url: cells[0] ?? "",
        title: cleanTitle(cells[1]),
        priceRaw: cells[2] || null,
      });
    }
  }

  if (raw.length > BULK_MAX_ROWS) {
    warnings.push(
      `Only the first ${BULK_MAX_ROWS} rows are imported at a time. Split the file and import the remaining ${raw.length - BULK_MAX_ROWS} separately.`,
    );
  }
  if (csv.truncated) {
    warnings.push(`The file has more than ${BULK_MAX_ROWS} rows; the extra rows were ignored.`);
  }

  const seen = new Map<string, number>();
  const rows: BulkRow[] = raw.slice(0, BULK_MAX_ROWS).map((r, i) => {
    const base: BulkRow = {
      key: `r${i}-${r.line}`,
      line: r.line,
      url: r.url,
      source: null,
      title: r.title ? r.title.slice(0, BULK_TITLE_MAX) : null,
      price: null,
      status: "queued",
      message: null,
      importId: null,
      savedTitle: null,
    };
    if (!r.url) return { ...base, status: "invalid", message: "This row has no product link." };
    let idKey: string | null = null;
    try {
      const detected = detectSource(r.url);
      base.url = detected.url;
      if (detected.productId) idKey = `${detected.source}:${detected.productId}`;
      base.source = detected.source;
      if (detected.source === "aliexpress" && !detected.productId) {
        return { ...base, status: "invalid", message: "No AliExpress product id in this link. Use the item page URL." };
      }
    } catch (e) {
      return { ...base, status: "invalid", message: e instanceof Error ? e.message : "Not a valid link." };
    }
    if (r.title && r.title.length > BULK_TITLE_MAX) {
      base.message = `Title shortened to ${BULK_TITLE_MAX} characters.`;
    }
    if (r.priceRaw !== null) {
      const p = parsePriceCell(r.priceRaw);
      if (p === null) {
        // empty: fall through to pricing rules
      } else if (!Number.isFinite(p) || p <= 0 || p > BULK_PRICE_MAX) {
        return { ...base, status: "invalid", message: `"${r.priceRaw}" isn't a usable price. Leave it empty to use your pricing rules.` };
      } else {
        base.price = p;
      }
    }
    const k = idKey ?? urlKey(base.url);
    const first = seen.get(k);
    if (first !== undefined) {
      return { ...base, status: "duplicate", message: `Same product as line ${first}.` };
    }
    seen.set(k, r.line);
    return base;
  });

  return { rows, headerDetected, warnings };
}

/** Server-side check of one item from a chunk. Returns an error string when invalid. */
export function validateBulkItem(input: unknown): BulkImportItem | string {
  if (!input || typeof input !== "object") return "Malformed row.";
  const o = input as Record<string, unknown>;
  const key = typeof o.key === "string" ? o.key.slice(0, 64) : "";
  if (!key) return "Malformed row.";
  if (typeof o.url !== "string" || !o.url.trim() || o.url.length > 2048) return "Missing or overlong product link.";
  let title: string | null = null;
  if (o.title !== null && o.title !== undefined) {
    if (typeof o.title !== "string") return "Title must be text.";
    title = cleanTitle(o.title)?.slice(0, BULK_TITLE_MAX) ?? null;
  }
  let price: number | null = null;
  if (o.price !== null && o.price !== undefined) {
    const n = typeof o.price === "number" ? o.price : Number.NaN;
    if (!Number.isFinite(n) || n <= 0 || n > BULK_PRICE_MAX) return "Price override must be a positive amount.";
    price = Math.round(n * 100) / 100;
  }
  return { key, url: o.url.trim(), title, price };
}

export function summarizeRows(rows: BulkRow[]) {
  const c = { total: rows.length, ready: 0, invalid: 0, duplicate: 0, queued: 0, importing: 0, done: 0, skipped: 0, failed: 0 };
  for (const r of rows) {
    c[r.status]++;
  }
  c.ready = c.queued + c.importing + c.done + c.skipped + c.failed;
  return c;
}
export type BulkSummary = ReturnType<typeof summarizeRows>;
