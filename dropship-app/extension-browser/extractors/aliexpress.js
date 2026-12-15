// DropFlow Importer: AliExpress extractor.
//
// AliExpress has shipped several page generations. All of them carry the
// same SKU model under different wrappers:
//   - classic:   window.runParams.data.{titleModule, imageModule, skuModule, ...}
//   - 2023+:     window.runParams.data.{productInfoComponent, skuComponent, priceComponent, ...}
//   - DCData:    window.DCData / window._d_c_.DCData (images, description URL)
//   - SSR state: window._dida_config_._init_data_ / window.__INIT_DATA__
// Rather than trusting one path, we search the known roots for the objects
// that own productSKUPropertyList and skuPriceList.

(function () {
  "use strict";

  const root = window.__dropflowImporter;
  if (!root || !root.util) return;
  const u = root.util;

  function stateRoots() {
    const w = window;
    return [
      u.safe(() => w.runParams && (w.runParams.data || w.runParams), null),
      u.safe(() => w._dida_config_ && w._dida_config_._init_data_, null),
      u.safe(() => w.__INIT_DATA__, null),
      u.safe(() => w.__AER_DATA__, null),
      u.safe(() => w._d_c_ && w._d_c_.DCData, null),
      u.safe(() => w.DCData, null),
    ].filter((r) => r && typeof r === "object");
  }

  function findInRoots(roots, key) {
    for (const r of roots) {
      const hit = u.findDeep(r, key);
      if (hit) return hit;
    }
    return undefined;
  }

  /** First value at any of the explicit paths, across all state roots. */
  function fromRoots(roots, paths) {
    for (const r of roots) {
      const v = u.pick(r, paths);
      if (v !== undefined) return v;
    }
    return undefined;
  }

  function skuPrice(entry) {
    const val = entry.skuVal || entry;
    const candidates = [
      u.get(val, "skuActivityAmount.value"),
      u.get(val, "skuActivityAmountLocal"),
      u.get(val, "actSkuCalPrice"),
      u.get(val, "salePrice.value"),
      u.get(val, "skuAmount.value"),
      u.get(val, "skuCalPrice"),
      u.get(val, "skuAmountLocal"),
      u.get(entry, "price"),
    ];
    for (const c of candidates) {
      const n = u.money(c);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return NaN;
  }

  function skuCurrency(entry) {
    const val = entry.skuVal || entry;
    return u.normalizeCurrency(
      u.pick(val, ["skuActivityAmount.currency", "skuAmount.currency", "salePrice.currency"]),
    );
  }

  function readSkus(roots) {
    const propsOwner = findInRoots(roots, "productSKUPropertyList");
    const priceOwner = findInRoots(roots, "skuPriceList") || findInRoots(roots, "skuPaths");
    const properties = u.asArray(propsOwner && propsOwner.productSKUPropertyList);
    const skuList = u.asArray(priceOwner && (priceOwner.skuPriceList || priceOwner.skuPaths));
    if (!skuList.length) return null;

    const options = [];
    const optionIndexByPid = new Map();
    const valueName = new Map(); // "pid:vid" -> display name
    const valueImage = new Map(); // "pid:vid" -> image

    properties.forEach((prop) => {
      const pid = String(prop.skuPropertyId != null ? prop.skuPropertyId : prop.skuPropertyName);
      const values = u.asArray(prop.skuPropertyValues);
      if (!values.length) return;
      optionIndexByPid.set(pid, options.length);
      const option = { name: u.str(prop.skuPropertyName, 255) || "Option", values: [] };
      values.forEach((val) => {
        const vid = String(val.propertyValueId != null ? val.propertyValueId : val.propertyValueIdLong);
        const name =
          u.str(val.propertyValueDisplayName, 255) ||
          u.str(val.propertyValueName, 255) ||
          u.str(val.propertyValueDefinitionName, 255) ||
          vid;
        valueName.set(`${pid}:${vid}`, name);
        const img = val.skuPropertyImagePath || val.skuPropertyImageSummPath;
        if (img) valueImage.set(`${pid}:${vid}`, img);
        if (!option.values.includes(name)) option.values.push(name);
      });
      options.push(option);
    });

    let currency = "";
    const variants = [];
    for (const entry of skuList) {
      if (!entry || typeof entry !== "object") continue;
      const attr = String(entry.skuAttr || entry.path || entry.skuPath || "");
      const optionValues = new Array(options.length).fill("");
      let image = null;
      if (attr) {
        attr.split(";").forEach((pair) => {
          const [ids, custom] = pair.split("#");
          const [pid, vid] = String(ids || "").split(":");
          if (pid == null || vid == null) return;
          const idx = optionIndexByPid.get(pid);
          if (idx == null) return;
          const key = `${pid}:${vid}`;
          optionValues[idx] = valueName.get(key) || u.str(custom, 255);
          if (!image && valueImage.has(key)) image = valueImage.get(key);
        });
      } else if (entry.skuPropIds && options.length) {
        // Fallback: only value ids, in property order.
        String(entry.skuPropIds)
          .split(",")
          .forEach((vid, i) => {
            const pid = Array.from(optionIndexByPid.keys())[i];
            if (pid != null) optionValues[i] = valueName.get(`${pid}:${vid}`) || "";
          });
      }
      if (options.length && optionValues.some((v) => !v)) continue;
      currency = currency || skuCurrency(entry);
      const stock = u.toNumber(
        u.pick(entry, ["skuVal.availQuantity", "skuVal.inventory", "availQuantity", "skuStock"]),
      );
      variants.push({
        sourceSkuId: u.str(entry.skuIdStr || entry.skuId || entry.id, 100),
        sourceSkuAttr: attr || undefined,
        optionValues,
        cost: skuPrice(entry),
        stock: Number.isFinite(stock) ? stock : null,
        image,
      });
    }
    return { options, variants, currency };
  }

  function cleanTitle(t) {
    return u.str(t, 400).replace(/\s*[-|]\s*AliExpress(?:\s*\d+)?\s*$/i, "").slice(0, 255);
  }

  root.extractors.aliexpress = async function extractAliexpress() {
    const base = root.extractors.generic("aliexpress");
    const roots = stateRoots();

    const title = cleanTitle(
      u.str(
        fromRoots(roots, [
          "titleModule.subject",
          "productInfoComponent.subject",
          "data.titleModule.subject",
          "data.productInfoComponent.subject",
          "PRODUCT_TITLE",
        ]),
        400,
      ) ||
        u.safe(() => document.querySelector('h1[data-pl="product-title"]').textContent, "") ||
        base.title,
    );

    const imageOwner = findInRoots(roots, "imagePathList");
    const images = u.asArray(imageOwner && imageOwner.imagePathList);
    const domImages = u.safe(
      () =>
        Array.from(
          document.querySelectorAll('[class*="slider--img"] img, [class*="image-view"] img, .images-view-item img'),
        ).map((img) => img.getAttribute("src")),
      [],
    );

    const skus = u.safe(() => readSkus(roots), null);
    // Variant images first is wrong for a gallery: keep the gallery order and
    // append colour swatches after it.
    const swatches = skus ? skus.variants.map((v) => v.image).filter(Boolean) : [];

    const currencyOwner = findInRoots(roots, "currencyCode");
    const currency =
      u.normalizeCurrency(currencyOwner && currencyOwner.currencyCode) ||
      (skus && skus.currency) ||
      base.currency ||
      u.currencyFromText(
        u.safe(() => document.querySelector('[class*="price--current"], .product-price-current').textContent, ""),
      );

    const vendor =
      u.str(
        fromRoots(roots, [
          "storeModule.storeName",
          "sellerComponent.storeName",
          "data.storeModule.storeName",
          "data.sellerComponent.storeName",
        ]),
        255,
      ) || base.vendor;

    const sourceId =
      u.sourceIdFromUrl("aliexpress", location.href) ||
      u.str(
        fromRoots(roots, [
          "actionModule.productId",
          "pageModule.productId",
          "productInfoComponent.id",
          "data.actionModule.productId",
          "data.productInfoComponent.id",
        ]),
        100,
      ) ||
      base.sourceId;

    // Description: the rendered block if it has loaded, otherwise the
    // description document AliExpress links to.
    let descriptionHtml = u.cleanDescription(
      u.firstElement([
        "#product-description",
        '[class*="detail-desc-decorate-richtext"]',
        "#nav-description .product-description",
        ".description--product-description",
      ]),
    );
    if (!descriptionHtml || descriptionHtml.length < 40) {
      const descOwner = findInRoots(roots, "descriptionUrl") || findInRoots(roots, "productDescUrl");
      const descUrl = descOwner && (descOwner.descriptionUrl || descOwner.productDescUrl);
      if (descUrl) descriptionHtml = (await u.fetchDescription(descUrl)) || descriptionHtml;
    }

    const prices = skus ? skus.variants.map((v) => v.cost).filter((n) => n > 0) : [];
    const domPrice = u.money(
      u.safe(() => document.querySelector('[class*="price--current"], .product-price-current').textContent, ""),
    );

    return {
      ...base,
      source: "aliexpress",
      sourceId,
      title: title || base.title,
      descriptionHtml: descriptionHtml || base.descriptionHtml,
      currency,
      vendor,
      price: prices.length ? Math.min(...prices) : Number.isFinite(domPrice) && domPrice > 0 ? domPrice : base.price,
      images: [...images, ...domImages, ...base.images, ...swatches],
      options: skus && skus.variants.length ? skus.options : base.options,
      variants: skus && skus.variants.length ? skus.variants : base.variants,
    };
  };
})();
