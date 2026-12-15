import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  list,
  normalizeDsProduct,
  signParams,
} from "../app/lib/sources/aliexpress.server";
import { DS_PRODUCT_ID, DS_PRODUCT_URL, dsProductResult } from "./fixtures/ds-product";

// Independent implementation of the documented IOP signature:
// sort parameter names (excluding "sign" and empty values) in ASCII order,
// concatenate name+value pairs, prefix the API path for system APIs, then
// HMAC-SHA256 with the app secret and upper-case the hex digest.
function referenceSign(params: Record<string, string>, secret: string, apiPath = "") {
  const names = Object.keys(params)
    .filter((k) => k !== "sign" && params[k] !== "")
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  let base = apiPath;
  for (const k of names) base += k + params[k];
  return crypto.createHmac("sha256", secret).update(base, "utf8").digest("hex").toUpperCase();
}

const SECRET = "c8f2e1a07d9b4c3e8f6a5b2d1e0c9f7a";
const BUSINESS = {
  app_key: "509812",
  method: "aliexpress.ds.product.get",
  timestamp: "1765843200000",
  sign_method: "sha256",
  session: "50000600c12abcdEFghIJkLmNOpq3e9f2a1b",
  product_id: "1005006123456789",
  ship_to_country: "US",
  target_currency: "USD",
  target_language: "en",
};

describe("signParams", () => {
  it("matches the reference algorithm for a business API call", () => {
    const expected = referenceSign(BUSINESS, SECRET);
    expect(signParams(BUSINESS, SECRET)).toBe(expected);
    expect(expected).toMatch(/^[0-9A-F]{64}$/);
  });

  it("signs the exact sorted key+value string", () => {
    const base =
      "app_key509812methodaliexpress.ds.product.getproduct_id1005006123456789" +
      "session50000600c12abcdEFghIJkLmNOpq3e9f2a1bship_to_countryUSsign_methodsha256" +
      "target_currencyUSDtarget_languageentimestamp1765843200000";
    const expected = crypto.createHmac("sha256", SECRET).update(base).digest("hex").toUpperCase();
    expect(signParams(BUSINESS, SECRET)).toBe(expected);
  });

  it("is independent of parameter insertion order", () => {
    const reversed = Object.fromEntries(Object.entries(BUSINESS).reverse());
    expect(signParams(reversed, SECRET)).toBe(signParams(BUSINESS, SECRET));
  });

  it("ignores an existing sign parameter and empty values", () => {
    const withExtras = { ...BUSINESS, sign: "STALE", memo: "" };
    expect(signParams(withExtras, SECRET)).toBe(signParams(BUSINESS, SECRET));
  });

  it("prefixes the API path for system APIs such as /auth/token/create", () => {
    const tokenParams = {
      app_key: "509812",
      timestamp: "1765843200000",
      sign_method: "sha256",
      code: "3_509812_k3Jd9sL2mQ8xYz",
    };
    const path = "/auth/token/create";
    const signed = signParams(tokenParams, SECRET, path);
    expect(signed).toBe(referenceSign(tokenParams, SECRET, path));
    expect(signed).toBe(
      crypto
        .createHmac("sha256", SECRET)
        .update(
          "/auth/token/createapp_key509812code3_509812_k3Jd9sL2mQ8xYzsign_methodsha256timestamp1765843200000",
        )
        .digest("hex")
        .toUpperCase(),
    );
    expect(signed).not.toBe(signParams(tokenParams, SECRET));
  });

  it("changes with the secret and with any value", () => {
    const a = signParams(BUSINESS, SECRET);
    expect(signParams(BUSINESS, SECRET + "x")).not.toBe(a);
    expect(signParams({ ...BUSINESS, product_id: "1005006123456780" }, SECRET)).not.toBe(a);
  });

  it("handles UTF-8 values", () => {
    const p = { ...BUSINESS, memo: "Без счёта, пожалуйста" };
    expect(signParams(p, SECRET)).toBe(referenceSign(p, SECRET));
  });
});

describe("list", () => {
  it("unwraps AliExpress list wrappers and passes arrays through", () => {
    expect(list({ ae_item_sku_info_d_t_o: [1, 2] })).toEqual([1, 2]);
    expect(list([3])).toEqual([3]);
  });

  it("wraps a single object and drops empty input", () => {
    expect(list({ order_id: "8190" })).toEqual([{ order_id: "8190" }]);
    expect(list(null)).toEqual([]);
    expect(list(undefined)).toEqual([]);
    expect(list("8190")).toEqual([]);
  });
});

describe("normalizeDsProduct", () => {
  const p = normalizeDsProduct(dsProductResult, DS_PRODUCT_ID, DS_PRODUCT_URL);

  it("maps the base info, store and currency", () => {
    expect(p).toMatchObject({
      source: "aliexpress",
      sourceId: DS_PRODUCT_ID,
      sourceUrl: DS_PRODUCT_URL,
      title: "Men's Lightweight Windbreaker Jacket Hooded Waterproof Outdoor Coat",
      descriptionHtml: "<div><p>Breathable shell with a packable hood.</p></div>",
      currency: "USD",
      vendor: "Northpeak Outdoor Official Store",
    });
  });

  it("splits, trims and protocol-fixes image URLs", () => {
    expect(p.images).toEqual([
      "https://ae01.alicdn.com/kf/S1a2b3c4d5e6f.jpg",
      "https://ae01.alicdn.com/kf/S7a8b9c0d1e2f.jpg",
      "https://ae01.alicdn.com/kf/S3c4d5e6f7a8b.jpg",
    ]);
  });

  it("builds both options in first-seen order using custom value labels", () => {
    expect(p.options).toEqual([
      { name: "Color", values: ["Navy", "Black"] },
      { name: "Size", values: ["M", "L"] },
    ]);
  });

  it("builds one variant per SKU with costs, stock, attrs and images", () => {
    expect(p.variants).toHaveLength(3);
    expect(p.variants[0]).toEqual({
      sourceSkuId: "12000037145872311",
      sourceSkuAttr: "14:193#Navy;5:100014064",
      optionValues: ["Navy", "M"],
      cost: 24.7,
      price: 24.7,
      compareAtPrice: null,
      stock: 412,
      image: "https://ae01.alicdn.com/kf/Snavy.jpg",
      sku: `AE-${DS_PRODUCT_ID}-12000037145872311`,
      enabled: true,
    });
    expect(p.variants[1].stock).toBe(0);
    expect(p.variants[1].optionValues).toEqual(["Navy", "L"]);
  });

  it("falls back to sku_price when there is no sale price", () => {
    expect(p.variants[2].cost).toBe(39.5);
    expect(p.variants[2].optionValues).toEqual(["Black", "M"]);
    expect(p.variants[2].image).toBe("https://ae01.alicdn.com/kf/Sblack.jpg");
  });

  it("accepts plain arrays instead of wrapper objects", () => {
    const unwrapped = {
      ...dsProductResult,
      ae_item_sku_info_dtos: dsProductResult.ae_item_sku_info_dtos.ae_item_sku_info_d_t_o.map(
        (s) => ({ ...s, ae_sku_property_dtos: s.ae_sku_property_dtos.ae_sku_property_d_t_o }),
      ),
    };
    expect(normalizeDsProduct(unwrapped, DS_PRODUCT_ID, DS_PRODUCT_URL)).toEqual(p);
  });

  it("handles a single SKU returned as an object rather than a list", () => {
    const single = {
      ae_item_base_info_dto: { subject: "Silicone Phone Stand" },
      ae_item_sku_info_dtos: {
        ae_item_sku_info_d_t_o: {
          sku_id: "12000040000000001",
          sku_price: "US $3.18",
          currency_code: "EUR",
        },
      },
    };
    const r = normalizeDsProduct(single, "1005007000000001", DS_PRODUCT_URL);
    expect(r.options).toEqual([]);
    expect(r.currency).toBe("EUR");
    expect(r.variants).toEqual([
      expect.objectContaining({
        sourceSkuId: "12000040000000001",
        optionValues: [],
        cost: 3.18,
        stock: null,
        image: null,
      }),
    ]);
  });

  it("survives a result with every field missing", () => {
    const r = normalizeDsProduct({}, DS_PRODUCT_ID, DS_PRODUCT_URL);
    expect(r).toEqual({
      source: "aliexpress",
      sourceId: DS_PRODUCT_ID,
      sourceUrl: DS_PRODUCT_URL,
      title: `AliExpress product ${DS_PRODUCT_ID}`,
      descriptionHtml: "",
      currency: "USD",
      images: [],
      options: [],
      variants: [{ sourceSkuId: "", optionValues: [], cost: 0, price: 0, enabled: true }],
      vendor: undefined,
    });
    expect(normalizeDsProduct(null, DS_PRODUCT_ID, DS_PRODUCT_URL).variants).toHaveLength(1);
  });

  it("uses mobile_detail when detail is missing", () => {
    const r = normalizeDsProduct(
      { ae_item_base_info_dto: { subject: "Mug", mobile_detail: "<p>Ceramic, 350 ml</p>" } },
      DS_PRODUCT_ID,
      DS_PRODUCT_URL,
    );
    expect(r.descriptionHtml).toBe("<p>Ceramic, 350 ml</p>");
  });
});

describe("list: single wrapped item", () => {
  it("unwraps a one-item list sent as a wrapped object", () => {
    expect(list({ ae_sku_property_d_t_o: { sku_property_name: "Color" } })).toEqual([
      { sku_property_name: "Color" },
    ]);
  });
});
