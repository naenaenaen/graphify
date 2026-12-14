import type { SourceName } from "../types";

export interface DetectedSource {
  source: SourceName;
  /** Supplier product id parsed from the URL, when it is in the URL. */
  productId: string | null;
  url: string;
}

const PATTERNS: Array<{
  source: SourceName;
  host: RegExp;
  id: RegExp[];
}> = [
  {
    source: "aliexpress",
    host: /(^|\.)aliexpress\.(com|us|ru)$|(^|\.)aliexpress\.[a-z.]+$/i,
    id: [/\/item\/(?:[^/]*?)(\d{8,})\.html/i, /[?&]productIds?=(\d{8,})/i],
  },
  {
    source: "alibaba",
    host: /(^|\.)alibaba\.com$/i,
    id: [/_(\d{8,})\.html/i, /\/product\/(\d{8,})/i, /[?&]productId=(\d{8,})/i],
  },
  {
    source: "temu",
    host: /(^|\.)temu\.com$/i,
    id: [/-g-(\d{6,})\.html/i, /[?&]goods_id=(\d{6,})/i],
  },
];

export function detectSource(input: string): DetectedSource {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("That doesn't look like a product link. Paste the full URL.");
  }
  if (!/^https?:$/.test(url.protocol)) {
    throw new Error("Only http(s) product links can be imported.");
  }

  for (const p of PATTERNS) {
    if (!p.host.test(url.hostname)) continue;
    const haystack = url.pathname + url.search;
    for (const re of p.id) {
      const m = haystack.match(re);
      if (m) return { source: p.source, productId: m[1], url: url.toString() };
    }
    return { source: p.source, productId: null, url: url.toString() };
  }
  return { source: "other", productId: null, url: url.toString() };
}

export const SOURCE_LABEL: Record<SourceName, string> = {
  aliexpress: "AliExpress",
  alibaba: "Alibaba",
  temu: "Temu",
  other: "Other",
};
