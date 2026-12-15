// Small, dependency-free CSV reader and writer (RFC 4180 plus the things real
// spreadsheets produce): quoted fields with "" escapes and embedded newlines,
// CRLF / LF / CR line endings, a leading UTF-8 BOM, and comma, semicolon or
// tab delimiters (auto-detected). Safe to use on the client and the server.

export type CsvDelimiter = "," | ";" | "\t";

export interface ParseCsvOptions {
  /** "auto" (default) picks whichever of , ; or tab is most common in the first record. */
  delimiter?: CsvDelimiter | "auto";
  /** Stop after this many non-empty records (the rest is reported as truncated). */
  maxRows?: number;
  /** Trim surrounding whitespace from unquoted fields. Default true. */
  trim?: boolean;
}

export interface CsvRecord {
  /** 1-based physical line the record starts on, for error messages. */
  line: number;
  cells: string[];
}

export interface CsvParseResult {
  records: CsvRecord[];
  delimiter: CsvDelimiter;
  /** True when maxRows cut the file short. */
  truncated: boolean;
  /** Recoverable problems (for example an unterminated quote). */
  warnings: string[];
}

const BOM = "﻿";
const DELIMITERS: CsvDelimiter[] = [",", ";", "\t"];

/** Pick the delimiter used in the first record, ignoring quoted text. */
export function detectDelimiter(text: string): CsvDelimiter {
  const counts: Record<CsvDelimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (ch === "\n" || ch === "\r") {
      // Only the first non-empty line decides.
      if (counts[","] + counts[";"] + counts["\t"] > 0) break;
      continue;
    }
    if (ch === "," || ch === ";" || ch === "\t") counts[ch]++;
  }
  let best: CsvDelimiter = ",";
  for (const d of DELIMITERS) if (counts[d] > counts[best]) best = d;
  return best;
}

/**
 * Parse CSV text into records. Blank lines are skipped. Lenient where
 * spreadsheets are sloppy: a quote inside an unquoted field is kept as text,
 * text after a closing quote is appended, and an unterminated quote runs to
 * the end of the input (with a warning).
 */
export function parseCsv(input: string, options: ParseCsvOptions = {}): CsvParseResult {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const delimiter =
    !options.delimiter || options.delimiter === "auto" ? detectDelimiter(text) : options.delimiter;
  const trim = options.trim ?? true;
  const maxRows = options.maxRows ?? Number.POSITIVE_INFINITY;

  const records: CsvRecord[] = [];
  const warnings: string[] = [];
  let truncated = false;

  let cells: string[] = [];
  let field = "";
  let fieldQuoted = false;
  let inQuotes = false;
  let atFieldStart = true;
  let line = 1;
  let recordLine = 1;
  let quoteOpenedOn = 0;

  const endField = () => {
    cells.push(fieldQuoted || !trim ? field : field.trim());
    field = "";
    fieldQuoted = false;
    atFieldStart = true;
  };
  /** Returns false once maxRows is reached. */
  const endRecord = (): boolean => {
    endField();
    const empty = cells.every((c) => c === "");
    if (!empty) {
      if (records.length >= maxRows) {
        truncated = true;
        return false;
      }
      records.push({ line: recordLine, cells });
    }
    cells = [];
    return true;
  };

  let i = 0;
  for (; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) line++;
        field += ch;
      }
      continue;
    }

    if (ch === '"' && atFieldStart) {
      // Discard whitespace that preceded the opening quote ( , "a").
      field = "";
      inQuotes = true;
      fieldQuoted = true;
      atFieldStart = false;
      quoteOpenedOn = line;
      continue;
    }
    if (ch === delimiter) {
      endField();
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (!endRecord()) break;
      line++;
      recordLine = line;
      continue;
    }
    // Whitespace before a field, or after a closing quote, is padding.
    if (ch === " " && trim && (atFieldStart || fieldQuoted)) continue;
    atFieldStart = false;
    field += ch;
  }

  if (!truncated) {
    if (inQuotes) {
      warnings.push(
        `A quoted field opened on line ${quoteOpenedOn} is never closed, so the rest of the file was read as one value.`,
      );
    }
    if (field !== "" || cells.length > 0 || fieldQuoted) endRecord();
  }

  return { records, delimiter, truncated, warnings };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export type CsvCell = string | number | boolean | null | undefined;

export interface ToCsvOptions {
  delimiter?: CsvDelimiter;
  /** Line ending between records. Default CRLF (RFC 4180, Excel-friendly). */
  newline?: "\r\n" | "\n";
  /** Prefix a UTF-8 BOM so Excel opens accented text correctly. Default false. */
  bom?: boolean;
  /**
   * Neutralise spreadsheet formulas in text cells (CSV injection): text that
   * starts with = + - @ tab or CR gets a leading apostrophe. Default true.
   * Numbers are never altered.
   */
  guardFormulas?: boolean;
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** Escape one cell: quote it when it holds the delimiter, a quote or a line break. */
export function escapeCsvCell(
  value: CsvCell,
  { delimiter = ",", guardFormulas = true }: Pick<ToCsvOptions, "delimiter" | "guardFormulas"> = {},
): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (typeof value === "number") {
    s = Number.isFinite(value) ? String(value) : "";
  } else if (typeof value === "boolean") {
    s = value ? "true" : "false";
  } else {
    s = value;
    if (guardFormulas && FORMULA_START.test(s)) s = `'${s}`;
  }
  if (s.includes('"') || s.includes(delimiter) || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Serialise rows (the first is usually the header) to CSV text. */
export function toCsv(rows: CsvCell[][], options: ToCsvOptions = {}): string {
  const { delimiter = ",", newline = "\r\n", bom = false, guardFormulas = true } = options;
  const body = rows
    .map((row) => row.map((cell) => escapeCsvCell(cell, { delimiter, guardFormulas })).join(delimiter))
    .join(newline);
  return (bom ? BOM : "") + body + (rows.length ? newline : "");
}
