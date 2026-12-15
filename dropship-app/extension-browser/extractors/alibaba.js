// DropFlow Importer: Alibaba.com extractor.
//
// Alibaba product pages embed their state as window.detailData (current
// pages: detailData.globalData.product.{subject, mediaItems, sku, price}) and,
// on older templates, window.iDetailData / skuInfo. SKUs are described by
// skuAttrs (option names and values) plus skuInfoMap keyed by
// "attrId:valueId;attrId:valueId". Prices are tiered by quantity; DropFlow
// imports the unit price at the lowest order tier, which is what a
// dropshipper pays for single-unit orders.

(function () {
  "use strict";

  const root = window.__dropflowImporter;
  if (!root || !root.util) return;
  const u = root.util;

  function stateRoots() {
    const w = window;
    return [
      u.safe(() => w.detailData, null),
      u.safe(() => w.iDetailData, null),
      u.safe(() => w.iDetailConfig, null),
      u.safe(() => w.skuInfo, null),
      u.safe(() => w.__INIT_DATA__, null),
    ].filter((r) => r && typeof r === "object");
  }

  function findInRoots(roots, test) {
    for (const r of roots) {
      const hit = u.findDeep(r, test);
      if (hit) return hit;
    }
    return undefined;
  }

  function fromRoots(roots, paths) {
    for (const r of roots) {
      const v = u.pick(r, paths);
      if (v !== undefined) return v;
    }
    return undefined;
  }

  /** Lowest-tier unit price from a ladder like [{min:1,max:9,price:12.5}, ...]. */
  function ladderPrice(ladder) {
    const tiers = u
      .asArray(ladder)
      .filter((t) => t && typeof t === "object")
      .map((t) => ({ min: u.toNumber(t.min != null ? t.min : t.beginAmount), price: u.money(t.dollarPrice != null ? t.dollarPrice : t.price) }))
      .filter((t) => Number.isFinite(t.price) && t.price > 0)
      .sort((a, b) => (Number.isFinite(a.min) ? a.min : 0) - (Number.isFinite(b.min) ? b.min : 0));
    return tiers.length ? tiers[0].price : NaN;
  }

  function entryPrice(entry) {
    if (entry == null) return NaN;
    if (typeof entry !== "object") return u.money(entry);
    const direct = [entry.price, entry.skuPrice, entry.dollarPrice, entry.salePrice, u.get(entry, "price.price")];
    for (const c of direct) {
      if (c != null && typeof c !== "object") {
        const n = u.money(c);
        if (Number.isFinite(n) && n > 0) return n;
      }
    }
    return ladderPrice(entry.ladderPrices || entry.ladderPrice || entry.priceList);
  }

  function readSkus(roots) {
    const attrsOwner = findInRoots(roots, (o) => Array.isArray(o.skuAttrs) && o.skuAttrs.length);
    const attrs = u.asArray(attrsOwner && attrsOwner.skuAttrs);
    if (!attrs.length) return null;
    const mapOwner =
      (attrsOwner && attrsOwner.skuInfoMap && attrsOwner) ||
      findInRoots(roots, (o) => o.skuInfoMap && typeof o.skuInfoMap === "object");
    const skuMap = (mapOwner && mapOwner.skuInfoMap) || {};

    const options = [];
    const indexByAttr = new Map();
    const valueName = new Map();
    const valueImage = new Map();
    attrs.forEach((attr) => {
      const aid = String(attr.id != null ? attr.id : attr.attrId != null ? attr.attrId : attr.name);
      const values = u.asArray(attr.values || attr.attrValues || attr.propertyValues);
      if (!values.length) return;
      indexByAttr.set(aid, options.length);
      const option = { name: u.str(attr.name || attr.attrName, 255) || "Option", values: [] };
      values.forEach((val) => {
        const vid = String(val.id != null ? val.id : val.attrValueId != null ? val.attrValueId : val.name);
        const name = u.str(val.name || val.attrValueName || val.value, 255) || vid;
        valueName.set(`${aid}:${vid}`, name);
        const img = val.originImage || val.imageUrl || val.image || val.largeImage;
        if (img) valueImage.set(`${aid}:${vid}`, img);
        if (!option.values.includes(name)) option.values.push(name);
      });
      options.push(option);
    });

    const variants = [];
    for (const [key, entry] of Object.entries(skuMap)) {
      const optionValues = new Array(options.length).fill("");
      let image = null;
      key
        .split(";")
        .filter(Boolean)
        .forEach((pair) => {
          const [aid, vid] = pair.split(":");
          const idx = indexByAttr.get(String(aid));
          if (idx == null) return;
          optionValues[idx] = valueName.get(`${aid}:${vid}`) || "";
          if (!image && valueImage.has(`${aid}:${vid}`)) image = valueImage.get(`${aid}:${vid}`);
        });
      if (optionValues.some((v) => !v)) continue;
      const stock = u.toNumber(entry && (entry.inventory != null ? entry.inventory : entry.stock));
      variants.push({
        sourceSkuId: u.str(entry && (entry.id || entry.skuId), 100) || key,
        sourceSkuAttr: key,
        optionValues,
        cost: entryPrice(entry),
        stock: Number.isFinite(stock) ? stock : null,
        image,
      });
    }

    // Single-attribute products sometimes ship without a skuInfoMap.
    if (!variants.length && options.length === 1) {
      options[0].values.forEach((name, i) => {
        const aid = Array.from(indexByAttr.keys())[0];
        const valueKey = Array.from(valueName.entries()).find(([k, v]) => k.startsWith(`${aid}:`) && v === name);
        variants.push({
          sourceSkuId: valueKey ? valueKey[0] : String(i),
          optionValues: [name],
          cost: NaN,
          stock: null,
          image: valueKey ? valueImage.get(valueKey[0]) || null : null,
        });
      });
    }
    return { options, variants };
  }

  root.extractors.alibaba = async function extractAlibaba() {
    const base = root.extractors.generic("alibaba");
    const roots = stateRoots();

    const title =
      u.str(fromRoots(roots, ["globalData.product.subject", "product.subject", "subject", "productTitle"]), 255) ||
      u.str(u.safe(() => document.querySelector(".product-title-container h1, h1").textContent, ""), 255) ||
      base.title;

    const media = u.asArray(fromRoots(roots, ["globalData.product.mediaItems", "product.mediaItems"]));
    const images = media
      .filter((m) => m && (m.type === "image" || !m.type))
      .map((m) => u.pick(m, ["imageUrl.big", "imageUrl.normal", "imageUrl", "url"]));
    const legacyImages = u.asArray(fromRoots(roots, ["imageList", "product.imageList", "globalData.product.productImages"]));
    const domImages = u.safe(
      () =>
        Array.from(document.querySelectorAll('[class*="main-image"] img, [class*="detail-next-slick"] img')).map(
          (img) => img.getAttribute("src"),
        ),
      [],
    );

    const skus = u.safe(() => readSkus(roots), null);
    const productLadder = ladderPrice(
      fromRoots(roots, [
        "globalData.product.price.productLadderPrices",
        "product.price.productLadderPrices",
        "price.productLadderPrices",
        "ladderPrices",
      ]),
    );
    const rangeLow = u.money(
      fromRoots(roots, [
        "globalData.product.price.productRangePrices.dollarPriceRangeLow",
        "product.price.productRangePrices.dollarPriceRangeLow",
      ]),
    );
    const fallbackPrice = [productLadder, rangeLow, base.price].find((n) => Number.isFinite(n) && n > 0);
    const variants = skus
      ? skus.variants.map((v) => ({ ...v, cost: Number.isFinite(v.cost) && v.cost > 0 ? v.cost : fallbackPrice }))
      : [];

    const currency =
      u.normalizeCurrency(
        fromRoots(roots, [
          "globalData.product.price.currencyRule.currencyCode",
          "product.price.currencyRule.currencyCode",
          "globalData.trade.currency",
          "currencyCode",
        ]),
      ) ||
      base.currency ||
      u.currencyFromText(u.safe(() => document.querySelector('[class*="price"]').textContent, "")) ||
      "USD";

    const vendor =
      u.str(fromRoots(roots, ["globalData.seller.companyName", "seller.companyName", "companyName"]), 255) ||
      u.str(u.safe(() => document.querySelector('[class*="company-name"]').textContent, ""), 255) ||
      base.vendor;

    const sourceId =
      u.sourceIdFromUrl("alibaba", location.href) ||
      u.str(fromRoots(roots, ["globalData.product.productId", "product.productId", "productId"]), 100) ||
      base.sourceId;

    let descriptionHtml = u.cleanDescription(
      u.firstElement([
        "#J-rich-text-description",
        ".module_description",
        '[class*="description-layout"]',
        '[class*="product-description"]',
        ".do-entry-list",
      ]),
    );
    if (!descriptionHtml || descriptionHtml.length < 40) {
      const descUrl = fromRoots(roots, [
        "globalData.product.descIframeUrl",
        "product.descIframeUrl",
        "globalData.product.description.url",
        "descIframeUrl",
        "descUrl",
      ]);
      if (typeof descUrl === "string") descriptionHtml = (await u.fetchDescription(descUrl)) || descriptionHtml;
    }

    const swatches = variants.map((v) => v.image).filter(Boolean);
    const hasSkus = variants.length > 0;

    return {
      ...base,
      source: "alibaba",
      sourceId,
      title,
      descriptionHtml: descriptionHtml || base.descriptionHtml,
      currency,
      vendor,
      price: fallbackPrice,
      images: [...images, ...legacyImages, ...domImages, ...base.images, ...swatches],
      options: hasSkus ? skus.options : base.options,
      variants: hasSkus ? variants : base.variants,
    };
  };
})();
