// Product data from a public product page (schema.org JSON-LD and Open Graph
// tags), and validation of the payload the browser extension sends.
//
// Alibaba and Temu don't offer a public dropshipping product API like
// AliExpress does, and their pages often block server-side requests. The
// reliable path for them is the browser extension in /extension, which reads
// the page the merchant is already looking at and sends it here. The server
// fetch below is a best-effort fallback for pages that do serve JSON-LD.

import type { ImportVariant, NormalizedProduct, SourceName } from "../types";
import { BlockedUrlError, safeFetch } from "../safe-fetch.server";

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

function metaContent(html: string, prop: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop.replace(/[:.]/g, "\\$&")}["'][^>]*>`,
    "i",
  );
  const tag = html.match(re)?.[0];
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return content ? decode(content) : null;
}

function jsonLdProducts(html: string): any[] {
  const out: any[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      const data = JSON.parse(m[1].trim());
      const stack = Array.isArray(data) ? [...data] : [data];
      while (stack.length) {
        const node = stack.shift();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node["@graph"])) stack.push(...node["@graph"]);
        const t = node["@type"];
        if (t === "Product" || (Array.isArray(t) && t.includes("Product"))) out.push(node);
      }
    } catch {
      // ignore malformed blocks
    }
  }
  return out;
}

const toNum = (v: unknown) => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const asArray = <T,>(v: T | T[] | undefined | null): T[] =>
  v == null ? [] : Array.isArray(v) ? v : [v];

export function parseProductHtml(
  html: string,
  url: string,
  source: SourceName,
  fallbackId: string | null,
): NormalizedProduct | null {
  const ld = jsonLdProducts(html)[0];
  const title = ld?.name || metaContent(html, "og:title") || html.match(/<title>([^<]*)/i)?.[1];
  if (!title) return null;

  const images = [
    ...asArray(ld?.image).map((i: any) => (typeof i === "string" ? i : i?.url)),
    metaContent(html, "og:image"),
  ]
    .filter((s): s is string => typeof s === "string" && s.length > 0)
    .map((s) => (s.startsWith("//") ? `https:${s}` : s))
    .filter((s) => /^https?:\/\//i.test(s));

  const offers = asArray(ld?.offers).flatMap((o: any) =>
    o?.["@type"] === "AggregateOffer" ? [{ ...o, price: o.lowPrice ?? o.price }] : [o],
  );
  const firstOffer = offers[0] ?? {};
  const price =
    toNum(firstOffer.price) ||
    toNum(metaContent(html, "product:price:amount")) ||
    toNum(metaContent(html, "og:price:amount"));
  const currency =
    firstOffer.priceCurrency ||
    metaContent(html, "product:price:currency") ||
    metaContent(html, "og:price:currency") ||
    "USD";

  const sourceId =
    fallbackId || String(ld?.sku || ld?.productID || "") || hashId(url);

  return {
    source,
    sourceId,
    sourceUrl: url,
    title: decode(String(title)).trim(),
    descriptionHtml: ld?.description
      ? `<p>${escapeHtml(String(ld.description))}</p>`
      : metaContent(html, "og:description")
        ? `<p>${escapeHtml(metaContent(html, "og:description")!)}</p>`
        : "",
    currency: String(currency),
    images: [...new Set(images)],
    options: [],
    variants: [
      {
        sourceSkuId: String(ld?.sku ?? ""),
        optionValues: [],
        cost: price,
        price,
        enabled: true,
      },
    ],
    vendor: typeof ld?.brand === "string" ? ld.brand : ld?.brand?.name,
  };
}

export async function fetchProductPage(
  url: string,
  source: SourceName,
  productId: string | null,
): Promise<NormalizedProduct> {
  // safeFetch refuses private/loopback/link-local hosts and re-checks every
  // redirect hop, so a pasted link can't reach the app's own network.
  let res;
  try {
    res = await safeFetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
        Accept: "text/html,application/xhtml+xml",
      },
      timeoutMs: 15000,
      maxBytes: 5 * 1024 * 1024,
    });
  } catch (e) {
    if (e instanceof BlockedUrlError) throw new Error(`${e.message} Paste a public supplier product link.`);
    throw new Error(
      `Couldn't reach the supplier page (${e instanceof Error ? e.message : "network error"}). Use the browser extension to import this product.`,
    );
  }
  if (!res.ok) {
    throw new Error(
      `The supplier page answered HTTP ${res.status}. Use the browser extension to import this product.`,
    );
  }
  const html = res.text;
  const product = parseProductHtml(html, res.url || url, source, productId);
  if (!product || !product.variants[0].cost) {
    throw new Error(
      "Couldn't read product details from that page (it may need a browser). Use the DropFlow browser extension on the product page instead.",
    );
  }
  return product;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function hashId(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return `u${(h >>> 0).toString(36)}`;
}

// ---------------------------------------------------------------------------
// Browser extension payload
// ---------------------------------------------------------------------------

const SOURCES: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];
const MAX_VARIANTS = 2048;

/** Validate and clean the JSON the extension POSTs. Throws on bad input. */
export function normalizeExtensionPayload(body: any): NormalizedProduct {
  if (!body || typeof body !== "object") throw new Error("Missing product data.");
  const str = (v: unknown, max = 500) => String(v ?? "").slice(0, max).trim();

  const source = SOURCES.includes(body.source) ? (body.source as SourceName) : "other";
  const sourceUrl = str(body.sourceUrl, 2000);
  try {
    const u = new URL(sourceUrl);
    if (!/^https?:$/.test(u.protocol)) throw new Error();
  } catch {
    throw new Error("sourceUrl must be an http(s) URL.");
  }
  const title = str(body.title, 255);
  if (!title) throw new Error("Product title is missing.");

  const images = asArray(body.images)
    .map((i) => str(i, 2000))
    .map((s) => (s.startsWith("//") ? `https:${s}` : s))
    .filter((s) => /^https:\/\//.test(s))
    .slice(0, 50);

  const options = asArray(body.options)
    .slice(0, 3) // Shopify allows 3 options per product
    .map((o: any) => ({
      name: str(o?.name, 255) || "Option",
      values: [...new Set(asArray(o?.values).map((v) => str(v, 255)).filter(Boolean))],
    }))
    .filter((o) => o.values.length);

  let variants: ImportVariant[] = asArray(body.variants)
    .slice(0, MAX_VARIANTS)
    .map((v: any, i: number) => {
      const cost = toNum(v?.cost ?? v?.price);
      return {
        sourceSkuId: str(v?.sourceSkuId ?? v?.skuId ?? i, 100),
        sourceSkuAttr: v?.sourceSkuAttr ? str(v.sourceSkuAttr, 500) : undefined,
        optionValues: asArray(v?.optionValues)
          .slice(0, options.length)
          .map((x) => str(x, 255)),
        cost,
        price: cost,
        compareAtPrice: null,
        stock: v?.stock != null ? toNum(v.stock) : null,
        image: v?.image && /^(https:)?\/\//.test(String(v.image))
          ? str(v.image, 2000).replace(/^\/\//, "https://")
          : null,
        enabled: true,
      };
    })
    .filter((v) => v.optionValues.length === options.length);

  if (!variants.length) {
    const cost = toNum(body.price);
    variants = [{ sourceSkuId: "", optionValues: [], cost, price: cost, enabled: true }];
  }

  return {
    source,
    sourceId: str(body.sourceId, 100) || hashId(sourceUrl),
    sourceUrl,
    title,
    descriptionHtml: sanitizeHtml(String(body.descriptionHtml ?? "")).slice(0, 60000),
    currency: str(body.currency, 3).toUpperCase() || "USD",
    images,
    options: variants.length > 1 || options.length ? options : [],
    variants,
    vendor: body.vendor ? str(body.vendor, 255) : undefined,
  };
}

const URL_ATTR = /(\s)((?:xlink:)?href|src|action|formaction|poster|background|data|lowsrc|dynsrc)(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/gi;
const SAFE_SCHEME = /^(https?|mailto|tel):/;

/** Decode the entities and control characters browsers ignore in URLs. */
function decodeUrlForCheck(v: string): string {
  return v
    .replace(/&#x([0-9a-f]+);?/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16) || 0))
    .replace(/&#(\d+);?/g, (_m, d: string) => String.fromCodePoint(Number(d) || 0))
    .replace(/&colon;/gi, ":")
    .replace(/&(tab|newline);/gi, "")
    // Browsers drop control characters and whitespace inside URL schemes.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0020\u007f-\u009f]/g, "")
    .toLowerCase();
}

/** Replace any URL attribute whose scheme isn't http(s)/mailto/tel with "#". */
function neutraliseUrlAttributes(html: string): string {
  return html.replace(/<[a-z][^>]*>/gi, (tag) =>
    tag
      .replace(URL_ATTR, (m, sp: string, attr: string, _eq: string, raw: string) => {
        const value = raw.replace(/^["']|["']$/g, "");
        const plain = decodeUrlForCheck(value);
        const hasScheme = /^[a-z][a-z0-9+.-]*:/.test(plain);
        return hasScheme && !SAFE_SCHEME.test(plain) ? `${sp}${attr}="#"` : m;
      })
      // CSS expressions and script URLs inside inline styles.
      .replace(/\sstyle\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (m, v: string) =>
        /expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding/i.test(decodeUrlForCheck(v)) ? "" : m,
      ),
  );
}

/** Strip scripts, styles, iframes and inline handlers from supplier HTML. */
export function sanitizeHtml(html: string): string {
  const out = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|form|frameset|applet|template|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?(script|style|iframe|object|embed|link|meta|base|frame|frameset|applet)[^>]*\/?>/gi, "")
    // "<img/onerror=...>" is parsed like "<img onerror=...>".
    .replace(/(<[a-z][a-z0-9-]*)\/+(?=on\w+\s*=)/gi, "$1 ")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    // javascript: URLs, including ones whose code contains the other quote.
    .replace(
      /(href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]*)/gi,
      (_m, attr: string) => `${attr}="#"`,
    );
  // Entity-encoded or obfuscated schemes (java&#x09;script:, data:text/html,
  // vbscript:) that the plain patterns above can't see.
  return neutraliseUrlAttributes(out);
}
