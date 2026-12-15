import { describe, expect, it } from "vitest";
import { SOURCE_LABEL, detectSource } from "../app/lib/sources/detect";

describe("detectSource: AliExpress", () => {
  it.each([
    ["https://www.aliexpress.com/item/1005006123456789.html", "1005006123456789"],
    ["https://www.aliexpress.com/item/1005006123456789.html?spm=a2g0o.productlist.main.1.6c2f&algo_pvid=9f1c", "1005006123456789"],
    ["https://www.aliexpress.us/item/3256805123456789.html?gatewayAdapt=glo2usa", "3256805123456789"],
    ["https://m.aliexpress.com/item/1005006123456789.html", "1005006123456789"],
    ["https://m.aliexpress.us/item/1005006123456789.html#nav-review", "1005006123456789"],
    ["https://aliexpress.ru/item/1005006123456789.html", "1005006123456789"],
    ["https://de.aliexpress.com/item/1005006123456789.html", "1005006123456789"],
    ["https://pt.aliexpress.com/item/32812345678.html", "32812345678"],
    ["https://www.aliexpress.com/item/Wireless-Bluetooth-Earbuds/32812345678.html", "32812345678"],
    ["https://www.aliexpress.com/gcp/300000512/nnmixupdatev3?productIds=1005006123456789&pha_manifest=ssr", "1005006123456789"],
    ["https://www.aliexpress.com/ssr/300000512/BundleDeals2?productId=1005006123456789", "1005006123456789"],
    ["  https://www.aliexpress.com/item/1005006123456789.html  ", "1005006123456789"],
  ])("%s", (url, id) => {
    const r = detectSource(url);
    expect(r.source).toBe("aliexpress");
    expect(r.productId).toBe(id);
  });

  it("recognises AliExpress links without an id in the path", () => {
    expect(detectSource("https://a.aliexpress.com/_mKqZ1Tg")).toEqual({
      source: "aliexpress",
      productId: null,
      url: "https://a.aliexpress.com/_mKqZ1Tg",
    });
    expect(detectSource("https://www.aliexpress.com/store/1102345678").productId).toBeNull();
  });

  it("does not take short numbers for product ids", () => {
    expect(detectSource("https://www.aliexpress.com/item/1234567.html").productId).toBeNull();
  });
});

describe("detectSource: Alibaba", () => {
  it.each([
    [
      "https://www.alibaba.com/product-detail/Custom-Logo-Stainless-Steel-Water-Bottle_1600512345678.html",
      "1600512345678",
    ],
    [
      "https://www.alibaba.com/product-detail/2024-New-Arrival-Portable-Blender_62512345678.html?spm=a2700.galleryofferlist.normal_offer.d_title",
      "62512345678",
    ],
    ["https://m.alibaba.com/product/1600512345678/Custom-Logo-Water-Bottle.html", "1600512345678"],
    ["https://sale.alibaba.com/p/rank/detail.html?productId=1600512345678", "1600512345678"],
  ])("%s", (url, id) => {
    const r = detectSource(url);
    expect(r.source).toBe("alibaba");
    expect(r.productId).toBe(id);
  });

  it("recognises supplier storefronts without a product id", () => {
    const r = detectSource("https://shenzhenxyz.en.alibaba.com/productlist.html");
    expect(r).toMatchObject({ source: "alibaba", productId: null });
  });

  it("does not treat 1688.com as Alibaba.com", () => {
    expect(detectSource("https://detail.1688.com/offer/612345678901.html").source).toBe("other");
  });
});

describe("detectSource: Temu", () => {
  it.each([
    ["https://www.temu.com/wireless-earbuds-bluetooth-5-3-g-601099512345678.html", "601099512345678"],
    ["https://www.temu.com/uk/led-strip-lights-g-601099523456789.html?_oak_mp_inf=xyz&top_gallery_url=abc", "601099523456789"],
    ["https://www.temu.com/goods.html?goods_id=601099512345678", "601099512345678"],
    ["https://www.temu.com/goods.html?_bg_fs=1&goods_id=601099512345678&sku_id=17592186044416", "601099512345678"],
    ["https://m.temu.com/kitchen-scale-g-601099534567890.html", "601099534567890"],
  ])("%s", (url, id) => {
    const r = detectSource(url);
    expect(r.source).toBe("temu");
    expect(r.productId).toBe(id);
  });

  it("recognises Temu category pages without an id", () => {
    expect(detectSource("https://www.temu.com/channel/best-sellers.html")).toMatchObject({
      source: "temu",
      productId: null,
    });
  });
});

describe("detectSource: other and junk input", () => {
  it("classifies unknown shops as other", () => {
    expect(detectSource("https://shop.example.com/products/mug")).toEqual({
      source: "other",
      productId: null,
      url: "https://shop.example.com/products/mug",
    });
  });

  it("does not match look-alike hosts", () => {
    expect(detectSource("https://notaliexpress.com/item/1005006123456789.html").source).toBe("other");
    expect(detectSource("https://aliexpress.com.phish.example/item/1005006123456789.html").source).toBe("other");
    expect(detectSource("https://myalibaba.com/product-detail/x_1600512345678.html").source).toBe("other");
    expect(detectSource("https://temu.com.evil.example/x-g-601099512345678.html").source).toBe("other");
  });

  it.each(["", "   ", "not a url", "aliexpress.com/item/1005006123456789.html", "www.temu.com"])(
    "rejects %j as not a link",
    (input) => {
      expect(() => detectSource(input)).toThrow(/full URL/);
    },
  );

  it.each([
    "javascript:alert(1)",
    "ftp://www.aliexpress.com/item/1005006123456789.html",
    "file:///etc/passwd",
    "data:text/html,<script>alert(1)</script>",
  ])("rejects non-http(s) scheme %s", (input) => {
    expect(() => detectSource(input)).toThrow(/http\(s\)/);
  });

  it("returns the normalised URL", () => {
    expect(detectSource("HTTPS://WWW.AliExpress.com/item/1005006123456789.html").url).toBe(
      "https://www.aliexpress.com/item/1005006123456789.html",
    );
  });

  it("labels every source", () => {
    expect(SOURCE_LABEL).toEqual({
      aliexpress: "AliExpress",
      alibaba: "Alibaba",
      temu: "Temu",
      other: "Other",
    });
  });
});
