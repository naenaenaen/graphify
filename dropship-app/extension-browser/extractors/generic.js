// DropFlow Importer: generic extractor.
//
// Works on any product page that publishes schema.org JSON-LD (Product or
// ProductGroup with hasVariant) or Open Graph product tags. The marketplace
// extractors start from this result and replace fields they can read better
// from the site's own embedded state.

(function () {
  "use strict";

  const root = window.__dropflowImporter;
  if (!root || !root.util) return;
  const u = root.util;

  const SCHEMA_PROPS = {
    color: "Color",
    size: "Size",
    material: "Material",
    pattern: "Pattern",
    suggestedAge: "Age",
    suggestedGender: "Gender",
  };

  function offerPrice(offers) {
    for (const o of u.asArray(offers)) {
      if (!o || typeof o !== "object") continue;
      const candidates = [o.price, o.lowPrice, u.get(o, "priceSpecification.price"), u.get(o, "priceSpecification.0.price")];
      for (const c of candidates) {
        const n = u.money(c);
        if (Number.isFinite(n) && n > 0) return { price: n, currency: o.priceCurrency || u.get(o, "priceSpecification.priceCurrency") };
      }
    }
    return null;
  }

  function offerStock(offers) {
    const o = u.asArray(offers)[0];
    if (!o) return null;
    const qty = u.toNumber(u.get(o, "inventoryLevel.value"));
    if (Number.isFinite(qty)) return qty;
    const availability = String(o.availability || "");
    if (/OutOfStock|SoldOut|Discontinued/i.test(availability)) return 0;
    return null;
  }

  /** Read ProductGroup.hasVariant into options and variants. */
  function variantsFromGroup(group) {
    const items = u.asArray(group.hasVariant).filter((v) => v && typeof v === "object");
    if (items.length < 2) return null;
    const varies = u
      .asArray(group.variesBy)
      .map((p) => String(p).replace(/^https?:\/\/schema\.org\//, ""))
      .filter((p) => SCHEMA_PROPS[p] || items.some((it) => it[p] != null));
    const props = varies.length ? varies : Object.keys(SCHEMA_PROPS).filter((p) => items.some((it) => it[p] != null));
    if (!props.length) return null;

    const options = props.map((p) => ({ name: SCHEMA_PROPS[p] || p, values: [] }));
    const variants = items.map((it, i) => {
      const optionValues = props.map((p, idx) => {
        const raw = it[p];
        const val = u.str(typeof raw === "object" && raw ? raw.name || raw.value : raw, 255);
        if (val && !options[idx].values.includes(val)) options[idx].values.push(val);
        return val;
      });
      const offer = offerPrice(it.offers);
      const image = u.asArray(it.image)[0];
      return {
        sourceSkuId: u.str(it.sku || it.productID || it.gtin13 || it["@id"] || i, 100),
        optionValues,
        cost: offer ? offer.price : NaN,
        stock: offerStock(it.offers),
        image: typeof image === "string" ? image : image && image.url,
      };
    });
    return { options, variants };
  }

  function descriptionFromDom() {
    const el = u.firstElement([
      '[itemprop="description"]',
      "#product-description",
      "#productDescription",
      ".product-description",
      ".product__description",
      ".product-single__description",
      "#description",
      '[data-testid="product-description"]',
    ]);
    return u.cleanDescription(el);
  }

  root.extractors.generic = function extractGeneric(source) {
    const products = u.jsonLdProducts();
    const group = products.find((p) => [].concat(p["@type"]).includes("ProductGroup"));
    const ld = group || products[0] || null;

    const title =
      u.str(ld && ld.name, 255) ||
      u.meta("og:title") ||
      u.meta("twitter:title") ||
      u.str(u.safe(() => document.querySelector("h1").textContent, ""), 255) ||
      u.str(document.title, 255);

    const images = [];
    if (ld) images.push(...u.asArray(ld.image));
    if (group) u.asArray(group.hasVariant).forEach((v) => images.push(...u.asArray(v && v.image)));
    images.push(u.meta("og:image"), u.meta("og:image:secure_url"), u.meta("twitter:image"));

    const offer = ld ? offerPrice(ld.offers) || (group && offerPrice(u.get(group, "hasVariant.0.offers"))) : null;
    const metaPrice = u.money(u.meta("product:price:amount") || u.meta("og:price:amount"));
    const price = offer ? offer.price : metaPrice;
    const currency =
      u.normalizeCurrency(offer && offer.currency) ||
      u.normalizeCurrency(u.meta("product:price:currency") || u.meta("og:price:currency"));

    const ldDescription = ld && ld.description ? u.textToHtml(ld.description) : "";
    const domDescription = descriptionFromDom();
    const descriptionHtml =
      domDescription && domDescription.length > ldDescription.length
        ? domDescription
        : ldDescription || u.textToHtml(u.meta("og:description") || u.meta("description"));

    const grouped = group ? variantsFromGroup(group) : null;
    const brand = ld && ld.brand;

    return {
      source: source || "other",
      sourceUrl: location.href,
      sourceId: u.sourceIdFromUrl(source, location.href) || u.str(ld && (ld.productGroupID || ld.sku || ld.productID), 100),
      sourceSkuId: u.str(ld && ld.sku, 100),
      title,
      descriptionHtml,
      currency,
      vendor: typeof brand === "string" ? brand : brand && brand.name,
      price,
      images,
      options: grouped ? grouped.options : [],
      variants: grouped ? grouped.variants : [],
    };
  };
})();
