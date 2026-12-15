// DropFlow Importer: shared extractor helpers.
//
// These files are injected into the page's MAIN world on demand (only when
// the merchant clicks "Import to DropFlow"), because supplier state objects
// such as window.runParams are invisible to an isolated content script.
// Everything here is defensive: supplier pages change often, so every read is
// guarded and a missing field never throws out of an extractor.
//
// The output of an extractor is the JSON payload accepted by
// app/lib/sources/page.server.ts normalizeExtensionPayload():
//   { source, sourceUrl, sourceId, title, descriptionHtml, currency, vendor,
//     price, images[], options[{name, values[]}],
//     variants[{ sourceSkuId, sourceSkuAttr?, optionValues[], cost, stock, image }] }

(function () {
  "use strict";

  const root = (window.__dropflowImporter = window.__dropflowImporter || {});
  root.extractors = root.extractors || {};

  const MAX_IMAGES = 50;
  const MAX_VARIANTS = 2048;
  const MAX_DESCRIPTION = 60000;
  const MAX_OPTIONS = 3;

  /** Run fn, return its value or `fallback` if it throws. */
  function safe(fn, fallback) {
    try {
      const v = fn();
      return v === undefined ? fallback : v;
    } catch (_) {
      return fallback;
    }
  }

  /** Read a dotted path ("a.b.0.c") from an object without throwing. */
  function get(obj, path) {
    return safe(() => {
      let cur = obj;
      for (const key of path.split(".")) {
        if (cur == null) return undefined;
        cur = cur[key];
      }
      return cur;
    }, undefined);
  }

  /** First non-empty value among paths on obj. */
  function pick(obj, paths) {
    for (const p of paths) {
      const v = get(obj, p);
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }

  /**
   * Breadth-first search through a state tree for the first object that owns
   * `key` (or satisfies a predicate). Bounded so huge page states stay fast.
   */
  function findDeep(start, test, maxNodes = 40000, maxDepth = 12) {
    if (!start || typeof start !== "object") return undefined;
    const isMatch = typeof test === "function" ? test : (o) => Object.prototype.hasOwnProperty.call(o, test);
    const seen = new Set();
    const queue = [[start, 0]];
    let visited = 0;
    while (queue.length && visited < maxNodes) {
      const [node, depth] = queue.shift();
      if (!node || typeof node !== "object" || seen.has(node)) continue;
      seen.add(node);
      visited++;
      if (safe(() => isMatch(node), false)) return node;
      if (depth >= maxDepth) continue;
      // Avoid walking into DOM nodes and window-like objects.
      if (safe(() => node.nodeType !== undefined || node.window === node, true)) continue;
      const keys = safe(() => Object.keys(node), []);
      for (const k of keys) {
        const child = safe(() => node[k], undefined);
        if (child && typeof child === "object") queue.push([child, depth + 1]);
      }
    }
    return undefined;
  }

  const str = (v, max = 500) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, max);

  const decoder = document.createElement("textarea");
  /** Decode HTML entities ("&amp;" -> "&") in plain-text fields. Textarea content is inert. */
  function decodeEntities(v) {
    const s = v == null ? "" : String(v);
    if (!/&(?:#\d+|#x[0-9a-f]+|[a-z]+);/i.test(s)) return s;
    decoder.innerHTML = s;
    return decoder.value;
  }
  const text = (v, max) => str(decodeEntities(v), max);

  /** Parse "US $12.34", "12,34 €", "1.299,00" or numbers into a number. */
  function toNumber(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
    if (v == null) return NaN;
    let s = String(v).replace(/[^\d.,-]/g, "");
    if (!s) return NaN;
    const lastComma = s.lastIndexOf(",");
    const lastDot = s.lastIndexOf(".");
    if (lastComma > -1 && lastDot > -1) {
      // The later separator is the decimal one.
      s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    } else if (lastComma > -1) {
      // "12,34" is decimal; "1,299" is thousands.
      s = /,\d{1,2}$/.test(s) ? s.replace(/,/g, ".") : s.replace(/,/g, "");
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function money(v) {
    const n = toNumber(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
  }

  const SYMBOLS = [
    ["US $", "USD"], ["US$", "USD"], ["C$", "CAD"], ["CA$", "CAD"], ["A$", "AUD"], ["AU$", "AUD"],
    ["NZ$", "NZD"], ["HK$", "HKD"], ["S$", "SGD"], ["R$", "BRL"], ["MX$", "MXN"], ["€", "EUR"],
    ["£", "GBP"], ["¥", "CNY"], ["₹", "INR"], ["₩", "KRW"], ["₽", "RUB"], ["zł", "PLN"],
    ["₺", "TRY"], ["kr", "SEK"], ["$", "USD"],
  ];

  /** Guess an ISO currency code from a displayed price such as "€12,99". */
  function currencyFromText(text) {
    const s = str(text, 80);
    const iso = s.match(/\b([A-Z]{3})\b/);
    if (iso && iso[1] !== "PCS") return iso[1];
    for (const [sym, code] of SYMBOLS) if (s.includes(sym)) return code;
    return "";
  }

  function normalizeCurrency(v) {
    const s = str(v, 10).toUpperCase();
    return /^[A-Z]{3}$/.test(s) ? s : "";
  }

  /** Make an image URL absolute, https, and the largest size the CDN offers. */
  function upgradeImage(raw) {
    let url = str(raw, 2000);
    if (!url || url.startsWith("data:")) return "";
    if (url.startsWith("//")) url = "https:" + url;
    else if (url.startsWith("/")) url = location.origin + url;
    url = url.replace(/^http:\/\//i, "https://");
    if (!/^https:\/\//i.test(url)) return "";
    try {
      const u = new URL(url);
      const host = u.hostname;
      if (/alicdn\.com$|aliexpress-media\.com$|alibaba\.com$/i.test(host)) {
        // H1a2b.jpg_640x640q75.jpg_.avif  ->  H1a2b.jpg
        u.pathname = u.pathname.replace(/(\.(?:jpe?g|png|webp|gif))(?:_[^/]*)$/i, "$1");
        u.search = "";
      } else if (/kwcdn\.com$|temu\.com$/i.test(host)) {
        // Temu's CDN resizes with imageView2 query parameters.
        u.search = "";
      } else {
        u.pathname = u.pathname.replace(/(\.(?:jpe?g|png|webp))_\d+x\d+[^/]*$/i, "$1");
      }
      u.hash = "";
      return u.toString();
    } catch (_) {
      return "";
    }
  }

  function uniqueImages(list) {
    const out = [];
    const seen = new Set();
    for (const raw of list || []) {
      const candidate = typeof raw === "string" ? raw : raw && (raw.url || raw.src || raw.contentUrl);
      const url = upgradeImage(candidate);
      if (!url) continue;
      const key = url.replace(/^https:\/\/[^/]+/, "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(url);
      if (out.length >= MAX_IMAGES) break;
    }
    return out;
  }

  function meta(name) {
    return safe(() => {
      const el =
        document.querySelector(`meta[property="${name}"]`) || document.querySelector(`meta[name="${name}"]`);
      return el ? str(el.getAttribute("content"), 4000) : "";
    }, "");
  }

  /** All schema.org Product / ProductGroup nodes on the page. */
  function jsonLdProducts() {
    const out = [];
    const scripts = safe(() => Array.from(document.querySelectorAll('script[type="application/ld+json"]')), []);
    for (const s of scripts) {
      const data = safe(() => JSON.parse(s.textContent || ""), null);
      if (!data) continue;
      const stack = Array.isArray(data) ? data.slice() : [data];
      while (stack.length) {
        const node = stack.shift();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node["@graph"])) stack.push(...node["@graph"]);
        const types = [].concat(node["@type"] || []);
        if (types.includes("Product") || types.includes("ProductGroup")) out.push(node);
      }
    }
    return out;
  }

  const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

  /**
   * Clean a description element into portable HTML: keep structure, text and
   * images; drop scripts, styles, handlers and site chrome. The server also
   * sanitises, this just keeps the payload small and tidy.
   */
  function cleanDescription(el) {
    if (!el) return "";
    const clone = safe(() => el.cloneNode(true), null);
    if (!clone) return "";
    safe(() =>
      clone
        .querySelectorAll("script,style,iframe,object,embed,form,link,meta,noscript,button,input,select,textarea,svg")
        .forEach((n) => n.remove()),
    );
    safe(() =>
      clone.querySelectorAll("*").forEach((n) => {
        for (const attr of Array.from(n.attributes)) {
          const name = attr.name.toLowerCase();
          if (n.tagName === "IMG" && (name === "data-src" || name === "data-lazy-src") && attr.value) {
            n.setAttribute("src", attr.value);
          }
          const keep =
            (n.tagName === "IMG" && (name === "src" || name === "alt")) ||
            (n.tagName === "A" && name === "href") ||
            name === "colspan" ||
            name === "rowspan";
          if (!keep) n.removeAttribute(attr.name);
        }
        if (n.tagName === "IMG") {
          const src = upgradeImage(n.getAttribute("src"));
          if (src) n.setAttribute("src", src);
          else n.remove();
        }
        if (n.tagName === "A") {
          const href = n.getAttribute("href") || "";
          if (!/^https?:\/\//i.test(href)) n.removeAttribute("href");
        }
      }),
    );
    const html = safe(() => clone.innerHTML, "") || "";
    const compact = html.replace(/<(div|span|p)>\s*<\/\1>/gi, "").replace(/\s{2,}/g, " ").trim();
    return compact.slice(0, MAX_DESCRIPTION);
  }

  function firstElement(selectors) {
    for (const sel of selectors) {
      const el = safe(() => document.querySelector(sel), null);
      if (el && str(el.textContent, 20).length + (el.querySelector && el.querySelector("img") ? 1 : 0) > 0) return el;
    }
    return null;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  }

  function textToHtml(text) {
    const t = str(text, MAX_DESCRIPTION);
    return t ? `<p>${escapeHtml(t)}</p>` : "";
  }

  /** Fetch a supplier-hosted description document, best effort, with a timeout. */
  async function fetchDescription(url, timeoutMs = 5000) {
    let href = str(url, 2000);
    if (!href) return "";
    if (href.startsWith("//")) href = "https:" + href;
    if (!/^https:\/\//i.test(href)) return "";
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(href, { credentials: "omit", signal: ctrl.signal });
      if (!res.ok) return "";
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, "text/html");
      return cleanDescription(doc.body);
    } catch (_) {
      return "";
    } finally {
      clearTimeout(timer);
    }
  }

  /** Supplier product id from the URL, using the same patterns as the app. */
  function sourceIdFromUrl(source, href) {
    const patterns = {
      aliexpress: [/\/item\/(?:[^/]*?)(\d{8,})\.html/i, /[?&]productIds?=(\d{8,})/i],
      alibaba: [/_(\d{8,})\.html/i, /\/product\/(\d{8,})/i, /[?&]productId=(\d{8,})/i],
      temu: [/-g-(\d{6,})\.html/i, /[?&]goods_id=(\d{6,})/i],
    };
    for (const re of patterns[source] || []) {
      const m = String(href).match(re);
      if (m) return m[1];
    }
    return "";
  }

  /** Canonical product URL without tracking parameters. */
  function cleanUrl(href) {
    try {
      const u = new URL(href);
      const keep = ["goods_id", "productId", "productIds", "id", "variant", "sku"];
      const params = new URLSearchParams();
      for (const k of keep) if (u.searchParams.has(k)) params.set(k, u.searchParams.get(k));
      u.search = params.toString() ? `?${params}` : "";
      u.hash = "";
      return u.toString();
    } catch (_) {
      return String(href);
    }
  }

  /**
   * Keep at most three options (Shopify's limit). A single-valued
   * "Ships from" option is noise and is dropped first; when there are still
   * too many options, variants are narrowed to one value of the dropped option
   * so no two variants end up with the same option values.
   */
  function limitOptions(options, variants) {
    let opts = options.map((o) => ({ name: o.name, values: o.values.slice() }));
    let vars = variants.map((v) => ({ ...v, optionValues: v.optionValues.slice() }));

    const dropAt = (index, keepValue) => {
      vars = vars.filter((v) => keepValue == null || v.optionValues[index] === keepValue);
      vars.forEach((v) => v.optionValues.splice(index, 1));
      opts.splice(index, 1);
    };

    for (let i = opts.length - 1; i >= 0; i--) {
      if (/ships?\s*from/i.test(opts[i].name) && opts[i].values.length <= 1) dropAt(i, null);
    }
    while (opts.length > MAX_OPTIONS) {
      let index = opts.findIndex((o) => /ships?\s*from/i.test(o.name));
      if (index < 0) index = opts.length - 1;
      const values = opts[index].values;
      const preferred = values.find((v) => /china/i.test(v)) || values[0];
      dropAt(index, preferred);
    }
    // Remove values no variant uses any more.
    opts = opts.map((o, i) => ({
      name: o.name,
      values: o.values.filter((val) => vars.some((v) => v.optionValues[i] === val)),
    }));
    return { options: opts.filter((o) => o.values.length), variants: vars };
  }

  /** Final shaping and size limits shared by every extractor. */
  function finalize(p) {
    const images = uniqueImages(p.images);
    let options = (p.options || [])
      .map((o) => ({
        name: text(o.name, 255) || "Option",
        values: Array.from(new Set(asArray(o.values).map((v) => text(v, 255)).filter(Boolean))),
      }))
      .filter((o) => o.values.length);

    let variants = (p.variants || [])
      .filter((v) => v && Array.isArray(v.optionValues))
      .map((v) => ({
        sourceSkuId: str(v.sourceSkuId, 100),
        sourceSkuAttr: v.sourceSkuAttr ? str(v.sourceSkuAttr, 500) : undefined,
        optionValues: v.optionValues.map((x) => text(x, 255)),
        cost: Number.isFinite(v.cost) ? v.cost : NaN,
        stock: Number.isFinite(v.stock) ? Math.max(0, Math.floor(v.stock)) : null,
        image: upgradeImage(v.image) || null,
      }))
      .filter((v) => v.optionValues.length === options.length && v.optionValues.every(Boolean));

    if (options.length && variants.length) {
      const limited = limitOptions(options, variants);
      options = limited.options;
      variants = limited.variants;
    } else if (!variants.length) {
      options = [];
    }

    // De-duplicate variants by their option combination.
    const seen = new Set();
    variants = variants.filter((v) => {
      const key = v.optionValues.join("\u0001");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const fallbackPrice = Number.isFinite(p.price) ? p.price : NaN;
    variants = variants.slice(0, MAX_VARIANTS).map((v) => ({
      ...v,
      cost: Number.isFinite(v.cost) ? v.cost : Number.isFinite(fallbackPrice) ? fallbackPrice : 0,
    }));
    const prices = variants.map((v) => v.cost).filter((n) => n > 0);
    const price = Number.isFinite(fallbackPrice) && fallbackPrice > 0 ? fallbackPrice : prices.length ? Math.min(...prices) : 0;

    if (!variants.length) {
      variants = [{ sourceSkuId: str(p.sourceSkuId, 100), optionValues: [], cost: price, stock: null, image: null }];
    }

    return {
      source: p.source,
      sourceUrl: cleanUrl(p.sourceUrl || location.href),
      sourceId: str(p.sourceId, 100),
      title: text(p.title, 255),
      descriptionHtml: String(p.descriptionHtml || "").slice(0, MAX_DESCRIPTION),
      currency: normalizeCurrency(p.currency) || "USD",
      vendor: p.vendor ? text(p.vendor, 255) : undefined,
      price,
      images,
      options,
      variants: variants.map((v) => {
        const out = { sourceSkuId: v.sourceSkuId, optionValues: v.optionValues, cost: v.cost, stock: v.stock, image: v.image };
        if (v.sourceSkuAttr) out.sourceSkuAttr = v.sourceSkuAttr;
        return out;
      }),
    };
  }

  root.util = {
    safe,
    get,
    pick,
    findDeep,
    str,
    text,
    decodeEntities,
    toNumber,
    money,
    currencyFromText,
    normalizeCurrency,
    upgradeImage,
    uniqueImages,
    meta,
    jsonLdProducts,
    asArray,
    cleanDescription,
    firstElement,
    textToHtml,
    escapeHtml,
    fetchDescription,
    sourceIdFromUrl,
    cleanUrl,
    limitOptions,
    finalize,
  };
})();
