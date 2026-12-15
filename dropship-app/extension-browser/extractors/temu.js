// DropFlow Importer: Temu extractor.
//
// Temu renders from window.rawData (rawData.store holds goods, sku and
// gallery data). SKUs carry a specs array ([{specKey, specValue}]) and prices
// that are either display strings ("$12.99") or integer minor units (1299).
// The SPA also changes product without a reload, so every read here happens
// at click time against the current URL.

(function () {
  "use strict";

  const root = window.__dropflowImporter;
  if (!root || !root.util) return;
  const u = root.util;

  function stateRoots() {
    const w = window;
    return [
      u.safe(() => w.rawData && (w.rawData.store || w.rawData), null),
      u.safe(() => w.__INITIAL_STATE__, null),
      u.safe(() => w.__NEXT_DATA__ && w.__NEXT_DATA__.props, null),
    ].filter((r) => r && typeof r === "object");
  }

  function findInRoots(roots, test) {
    for (const r of roots) {
      const hit = u.findDeep(r, test);
      if (hit) return hit;
    }
    return undefined;
  }

  const isSkuArray = (arr) =>
    Array.isArray(arr) &&
    arr.length > 0 &&
    arr[0] &&
    typeof arr[0] === "object" &&
    (arr[0].skuId != null || arr[0].sku_id != null) &&
    Array.isArray(arr[0].specs || arr[0].specList);

  function findSkuList(roots) {
    const owner = findInRoots(roots, (o) => Object.keys(o).some((k) => isSkuArray(o[k])));
    if (!owner) return [];
    const key = Object.keys(owner).find((k) => isSkuArray(owner[k]));
    return key ? owner[key] : [];
  }

  /**
   * Convert a Temu price field to a decimal amount. Strings are display
   * prices. Integers are minor units unless that would be far from the page's
   * reference price.
   */
  function temuPrice(raw, reference) {
    if (raw == null || raw === "") return NaN;
    if (typeof raw === "string" && /[^\d]/.test(raw.trim())) return u.money(raw);
    const n = typeof raw === "number" ? raw : u.toNumber(raw);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    if (!Number.isInteger(n)) return Math.round(n * 100) / 100;
    if (Number.isFinite(reference) && reference > 0) {
      const asMinor = n / 100;
      return Math.abs(asMinor - reference) <= Math.abs(n - reference) ? asMinor : n;
    }
    return n / 100;
  }

  function skuPrice(sku, reference) {
    const candidates = [
      sku.normalPriceStr,
      sku.priceStr,
      sku.salePriceStr,
      u.get(sku, "priceInfo.priceStr"),
      u.get(sku, "priceInfo.reductionText"),
      u.get(sku, "priceInfo.price"),
      sku.normalPrice,
      sku.price,
      sku.salePrice,
    ];
    for (const c of candidates) {
      const p = temuPrice(c, reference);
      if (Number.isFinite(p) && p > 0) return p;
    }
    return NaN;
  }

  root.extractors.temu = async function extractTemu() {
    const base = root.extractors.generic("temu");
    const roots = stateRoots();

    const goods = findInRoots(roots, (o) => o.goodsName != null && (o.goodsId != null || o.goods_id != null)) || {};
    const title =
      u.str(goods.goodsName, 255) ||
      u.str(u.safe(() => document.querySelector("h1").textContent, ""), 255) ||
      base.title.replace(/\s*[-|]\s*Temu.*$/i, "");

    const domPriceText = u.safe(
      () => document.querySelector('[data-type="price"], [class*="goods-price"], [aria-label*="price" i]').textContent,
      "",
    );
    const reference = [base.price, u.money(domPriceText)].find((n) => Number.isFinite(n) && n > 0);

    const skuList = findSkuList(roots);
    const options = [];
    const variants = [];
    skuList.forEach((sku) => {
      const specs = u.asArray(sku.specs || sku.specList);
      const optionValues = new Array(options.length).fill("");
      specs.forEach((spec) => {
        const name = u.str(spec.specKey || spec.spec_key || spec.parentSpecName, 255) || "Option";
        const value = u.str(spec.specValue || spec.spec_value || spec.specName, 255);
        if (!value) return;
        let idx = options.findIndex((o) => o.name === name);
        if (idx < 0) {
          options.push({ name, values: [] });
          idx = options.length - 1;
          variants.forEach((v) => v.optionValues.push(""));
          optionValues.push("");
        }
        if (!options[idx].values.includes(value)) options[idx].values.push(value);
        optionValues[idx] = value;
      });
      const stock = u.toNumber(sku.stockQuantity != null ? sku.stockQuantity : sku.quantity != null ? sku.quantity : sku.stock);
      variants.push({
        sourceSkuId: u.str(sku.skuId != null ? sku.skuId : sku.sku_id, 100),
        sourceSkuAttr: specs.map((s) => `${s.specKeyId || s.specKey}:${s.specValueId || s.specValue}`).join(";") || undefined,
        optionValues,
        cost: skuPrice(sku, reference),
        stock: Number.isFinite(stock) ? stock : null,
        image: sku.thumbUrl || sku.thumb_url || sku.imageUrl || null,
      });
    });
    const usable = variants.filter((v) => v.optionValues.length === options.length && v.optionValues.every(Boolean));

    const galleryOwner = findInRoots(roots, (o) => Array.isArray(o.gallery) && o.gallery.length);
    const gallery = u
      .asArray(galleryOwner && galleryOwner.gallery)
      .map((g) => (typeof g === "string" ? g : g && (g.url || g.imgUrl)));
    const domImages = u.safe(
      () =>
        Array.from(document.querySelectorAll('img[src*="kwcdn.com"]'))
          .filter((img) => (img.naturalWidth || img.width) >= 300)
          .map((img) => img.getAttribute("src")),
      [],
    );

    let descriptionHtml = u.cleanDescription(
      u.firstElement(['[class*="goods-detail"] [class*="description"]', '[data-testid="goods-description"]', "#goodsDescription"]),
    );
    if (!descriptionHtml) {
      const descOwner = findInRoots(roots, (o) => typeof o.goodsDesc === "string" || Array.isArray(o.goodsProperty));
      if (descOwner) {
        const parts = [];
        if (typeof descOwner.goodsDesc === "string") parts.push(u.textToHtml(descOwner.goodsDesc));
        const props = u.asArray(descOwner.goodsProperty).filter((p) => p && (p.key || p.name));
        if (props.length) {
          parts.push(
            "<ul>" +
              props
                .slice(0, 40)
                .map((p) => `<li><strong>${u.escapeHtml(u.str(p.key || p.name, 120))}:</strong> ${u.escapeHtml(u.str([].concat(p.values || p.value || []).join(", "), 300))}</li>`)
                .join("") +
              "</ul>",
          );
        }
        descriptionHtml = parts.join("");
      }
    }

    const currency =
      u.normalizeCurrency(u.pick(goods, ["currency", "currencyCode"])) ||
      u.normalizeCurrency(u.get(findInRoots(roots, "currencyCode") || {}, "currencyCode")) ||
      base.currency ||
      u.currencyFromText(domPriceText);

    const prices = usable.map((v) => v.cost).filter((n) => n > 0);

    return {
      ...base,
      source: "temu",
      sourceId: u.sourceIdFromUrl("temu", location.href) || u.str(goods.goodsId || goods.goods_id, 100) || base.sourceId,
      title,
      descriptionHtml: descriptionHtml || base.descriptionHtml,
      currency,
      vendor: u.str(u.get(findInRoots(roots, "mallName") || {}, "mallName"), 255) || base.vendor,
      price: prices.length ? Math.min(...prices) : reference,
      images: [...gallery, ...base.images, ...domImages, ...usable.map((v) => v.image)],
      options: usable.length ? options : base.options,
      variants: usable.length ? usable : base.variants,
    };
  };
})();
