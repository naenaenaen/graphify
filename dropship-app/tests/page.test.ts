import { describe, expect, it } from "vitest";
import {
  hashId,
  normalizeExtensionPayload,
  parseProductHtml,
  sanitizeHtml,
} from "../app/lib/sources/page.server";

const ALIBABA_URL =
  "https://www.alibaba.com/product-detail/Custom-Logo-Stainless-Steel-Water-Bottle_1600512345678.html";
const TEMU_URL = "https://www.temu.com/wireless-earbuds-bluetooth-5-3-g-601099512345678.html";

const page = (head: string, body = "") =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

const ld = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe("parseProductHtml", () => {
  it("reads a Product nested in an @graph with an AggregateOffer", () => {
    const html = page(
      ld({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "Organization", name: "Yongkang Hongda Drinkware Co., Ltd." },
          { "@type": "BreadcrumbList", itemListElement: [] },
          {
            "@type": "Product",
            name: "Custom Logo 500ml Stainless Steel Water Bottle &amp; Lid",
            sku: "HD-SS500",
            description: "Double-wall vacuum insulated. Keeps drinks cold for 24h <b>&</b> hot for 12h.",
            image: [
              "//s.alicdn.com/@sc04/kf/H1a2b3.jpg",
              { "@type": "ImageObject", url: "https://s.alicdn.com/@sc04/kf/H4c5d6.jpg" },
            ],
            brand: { "@type": "Brand", name: "Hongda" },
            offers: {
              "@type": "AggregateOffer",
              lowPrice: "2.35",
              highPrice: "3.10",
              priceCurrency: "USD",
              offerCount: 3,
            },
          },
        ],
      }) + `<meta property="og:image" content="https://s.alicdn.com/@sc04/kf/H1a2b3.jpg">`,
    );
    const p = parseProductHtml(html, ALIBABA_URL, "alibaba", "1600512345678")!;
    expect(p).toMatchObject({
      source: "alibaba",
      sourceId: "1600512345678",
      sourceUrl: ALIBABA_URL,
      title: "Custom Logo 500ml Stainless Steel Water Bottle & Lid",
      currency: "USD",
      vendor: "Hongda",
      options: [],
    });
    expect(p.images).toEqual([
      "https://s.alicdn.com/@sc04/kf/H1a2b3.jpg",
      "https://s.alicdn.com/@sc04/kf/H4c5d6.jpg",
    ]);
    expect(p.variants).toEqual([
      { sourceSkuId: "HD-SS500", optionValues: [], cost: 2.35, price: 2.35, enabled: true },
    ]);
    // Description is escaped text, never raw supplier markup.
    expect(p.descriptionHtml).toBe(
      "<p>Double-wall vacuum insulated. Keeps drinks cold for 24h &#60;b&#62;&#38;&#60;/b&#62; hot for 12h.</p>",
    );
  });

  it("reads a top-level array of JSON-LD nodes with a list of offers", () => {
    const html = page(
      ld([
        { "@type": "WebSite", name: "Temu" },
        {
          "@type": ["Product", "Thing"],
          name: "Wireless Earbuds Bluetooth 5.3",
          productID: "601099512345678",
          image: "https://img.kwcdn.com/product/earbuds-1.jpg",
          brand: "Soundcore Lite",
          offers: [
            { "@type": "Offer", price: "€12,49", priceCurrency: "EUR" },
            { "@type": "Offer", price: "15.00", priceCurrency: "EUR" },
          ],
        },
      ]),
    );
    const p = parseProductHtml(html, TEMU_URL, "temu", null)!;
    expect(p.sourceId).toBe("601099512345678");
    expect(p.vendor).toBe("Soundcore Lite");
    expect(p.currency).toBe("EUR");
    expect(p.images).toEqual(["https://img.kwcdn.com/product/earbuds-1.jpg"]);
    expect(p.variants[0].cost).toBeGreaterThan(0);
  });

  it("skips malformed JSON-LD blocks and uses the next Product", () => {
    const html = page(
      `<script type="application/ld+json">{ "@type": "Product", name: broken </script>` +
        ld({ "@type": "Product", name: "Bamboo Cutting Board", offers: { price: 8.9, priceCurrency: "GBP" } }),
    );
    const p = parseProductHtml(html, "https://shop.example.com/p/board", "other", null)!;
    expect(p.title).toBe("Bamboo Cutting Board");
    expect(p.currency).toBe("GBP");
    expect(p.variants[0].cost).toBe(8.9);
  });

  it("falls back to Open Graph and product meta tags", () => {
    const html = page(
      `<title>ignored title</title>
       <meta property="og:title" content="LED Strip Lights 10m &quot;Smart&quot; RGB">
       <meta property="og:description" content="App control & music sync">
       <meta property="og:image" content="//img.kwcdn.com/product/led-strip.jpg">
       <meta property="product:price:amount" content="9.87">
       <meta property="product:price:currency" content="CAD">`,
    );
    const p = parseProductHtml(html, TEMU_URL, "temu", "601099512345678")!;
    expect(p.title).toBe('LED Strip Lights 10m "Smart" RGB');
    expect(p.descriptionHtml).toBe("<p>App control &#38; music sync</p>");
    expect(p.images).toEqual(["https://img.kwcdn.com/product/led-strip.jpg"]);
    expect(p.currency).toBe("CAD");
    expect(p.variants[0].cost).toBe(9.87);
    expect(p.vendor).toBeUndefined();
  });

  it("supports og:price tags and the <title> element as last resorts", () => {
    const html = page(
      `<title>Ceramic Pour-Over Coffee Dripper</title>
       <meta property="og:price:amount" content="14.00">`,
    );
    const p = parseProductHtml(html, "https://shop.example.com/dripper", "other", null)!;
    expect(p.title).toBe("Ceramic Pour-Over Coffee Dripper");
    expect(p.variants[0].cost).toBe(14);
    expect(p.currency).toBe("USD");
    expect(p.sourceId).toBe(hashId("https://shop.example.com/dripper"));
    expect(p.descriptionHtml).toBe("");
  });

  it("returns null when the page has no product title at all", () => {
    expect(parseProductHtml(page(""), TEMU_URL, "temu", null)).toBeNull();
    expect(parseProductHtml("", TEMU_URL, "temu", null)).toBeNull();
  });

  it("de-duplicates images that appear in JSON-LD and og:image", () => {
    const html = page(
      ld({ "@type": "Product", name: "Desk Lamp", image: "https://cdn.example.com/lamp.jpg" }) +
        `<meta content="https://cdn.example.com/lamp.jpg" property="og:image">`,
    );
    expect(parseProductHtml(html, "https://x.example/l", "other", "l1")!.images).toEqual([
      "https://cdn.example.com/lamp.jpg",
    ]);
  });
});

describe("hashId", () => {
  it("is stable, short and prefixed", () => {
    expect(hashId("https://shop.example.com/a")).toBe(hashId("https://shop.example.com/a"));
    expect(hashId("https://shop.example.com/a")).not.toBe(hashId("https://shop.example.com/b"));
    expect(hashId("x")).toMatch(/^u[0-9a-z]+$/);
  });
});

describe("normalizeExtensionPayload", () => {
  const base = {
    source: "temu",
    sourceId: "601099512345678",
    sourceUrl: TEMU_URL,
    title: "  Wireless Earbuds Bluetooth 5.3  ",
    currency: "usd",
    price: "11.20",
  };

  it("rejects missing bodies, bad URLs and missing titles", () => {
    expect(() => normalizeExtensionPayload(null)).toThrow(/Missing product data/);
    expect(() => normalizeExtensionPayload("hello")).toThrow(/Missing product data/);
    expect(() => normalizeExtensionPayload({ ...base, sourceUrl: "" })).toThrow(/http\(s\) URL/);
    expect(() => normalizeExtensionPayload({ ...base, sourceUrl: "not a url" })).toThrow(
      /http\(s\) URL/,
    );
    expect(() =>
      normalizeExtensionPayload({ ...base, sourceUrl: "javascript:alert(document.cookie)" }),
    ).toThrow(/http\(s\) URL/);
    expect(() => normalizeExtensionPayload({ ...base, sourceUrl: "file:///etc/passwd" })).toThrow(
      /http\(s\) URL/,
    );
    expect(() => normalizeExtensionPayload({ ...base, title: "   " })).toThrow(/title is missing/);
  });

  it("fills defaults for a minimal payload", () => {
    const p = normalizeExtensionPayload({
      sourceUrl: "https://shop.example.com/products/mug",
      title: "Stoneware Mug",
    });
    expect(p).toEqual({
      source: "other",
      sourceId: hashId("https://shop.example.com/products/mug"),
      sourceUrl: "https://shop.example.com/products/mug",
      title: "Stoneware Mug",
      descriptionHtml: "",
      currency: "USD",
      images: [],
      options: [],
      variants: [{ sourceSkuId: "", optionValues: [], cost: 0, price: 0, enabled: true }],
      vendor: undefined,
    });
  });

  it("trims strings, upper-cases currency and uses the top-level price", () => {
    const p = normalizeExtensionPayload({ ...base, vendor: "Temu seller 6345" });
    expect(p.title).toBe("Wireless Earbuds Bluetooth 5.3");
    expect(p.currency).toBe("USD");
    expect(p.source).toBe("temu");
    expect(p.variants).toEqual([
      { sourceSkuId: "", optionValues: [], cost: 11.2, price: 11.2, enabled: true },
    ]);
    expect(p.vendor).toBe("Temu seller 6345");
  });

  it("falls back to other for unknown sources and limits long fields", () => {
    const p = normalizeExtensionPayload({
      ...base,
      source: "shein",
      title: "T".repeat(400),
      currency: "EURO",
      sourceId: "9".repeat(150),
    });
    expect(p.source).toBe("other");
    expect(p.title).toHaveLength(255);
    expect(p.currency).toBe("EUR");
    expect(p.sourceId).toHaveLength(100);
  });

  it("keeps only https images, fixes protocol-relative ones and drops javascript:", () => {
    const p = normalizeExtensionPayload({
      ...base,
      images: [
        "https://img.kwcdn.com/a.jpg",
        "//img.kwcdn.com/b.jpg",
        "javascript:alert(1)",
        "http://img.kwcdn.com/insecure.jpg",
        "data:image/png;base64,AAAA",
        "",
        null,
      ],
    });
    expect(p.images).toEqual(["https://img.kwcdn.com/a.jpg", "https://img.kwcdn.com/b.jpg"]);
  });

  it("caps the gallery at 50 images and accepts a single image string", () => {
    const many = Array.from({ length: 80 }, (_, i) => `https://img.kwcdn.com/${i}.jpg`);
    expect(normalizeExtensionPayload({ ...base, images: many }).images).toHaveLength(50);
    expect(normalizeExtensionPayload({ ...base, images: "https://img.kwcdn.com/one.jpg" }).images).toEqual([
      "https://img.kwcdn.com/one.jpg",
    ]);
  });

  it("keeps at most 3 options and de-duplicates their values", () => {
    const p = normalizeExtensionPayload({
      ...base,
      options: [
        { name: "Color", values: ["Black", "White", "Black", ""] },
        { name: "Size", values: ["S", "M"] },
        { name: "", values: ["Cotton"] },
        { name: "Pack", values: ["1", "2"] },
      ],
      variants: [{ optionValues: ["Black", "S", "Cotton", "1"], cost: 4 }],
    });
    expect(p.options).toEqual([
      { name: "Color", values: ["Black", "White"] },
      { name: "Size", values: ["S", "M"] },
      { name: "Option", values: ["Cotton"] },
    ]);
    // Extra option values beyond the kept options are trimmed, not kept.
    expect(p.variants[0].optionValues).toEqual(["Black", "S", "Cotton"]);
  });

  it("drops options without values", () => {
    const p = normalizeExtensionPayload({
      ...base,
      options: [{ name: "Color", values: [] }, { name: "Size" }],
    });
    expect(p.options).toEqual([]);
  });

  it("drops variants whose option values don't cover every option", () => {
    const p = normalizeExtensionPayload({
      ...base,
      options: [
        { name: "Color", values: ["Black", "White"] },
        { name: "Size", values: ["S", "M"] },
      ],
      variants: [
        { skuId: "17592186044416", optionValues: ["Black", "S"], price: "9.99", stock: "120" },
        { skuId: "17592186044417", optionValues: ["White"], price: "9.99" },
        { skuId: "17592186044418", optionValues: [], price: "9.99" },
        { sourceSkuId: "17592186044419", optionValues: ["White", "M"], cost: 10.5, price: 99 },
      ],
    });
    expect(p.variants.map((v) => v.sourceSkuId)).toEqual(["17592186044416", "17592186044419"]);
    expect(p.variants[0]).toMatchObject({ cost: 9.99, price: 9.99, stock: 120, compareAtPrice: null, enabled: true });
    // cost wins over price when both are sent.
    expect(p.variants[1].cost).toBe(10.5);
  });

  it("falls back to a single default variant when every variant is invalid", () => {
    const p = normalizeExtensionPayload({
      ...base,
      options: [{ name: "Color", values: ["Black"] }],
      variants: [{ optionValues: [], price: 3 }],
    });
    expect(p.variants).toEqual([
      { sourceSkuId: "", optionValues: [], cost: 11.2, price: 11.2, enabled: true },
    ]);
  });

  it("uses the index as SKU id and validates variant images", () => {
    const p = normalizeExtensionPayload({
      ...base,
      options: [{ name: "Color", values: ["Red", "Blue", "Green"] }],
      variants: [
        { optionValues: ["Red"], price: 5, image: "//img.kwcdn.com/red.jpg" },
        { optionValues: ["Blue"], price: 5, image: "javascript:alert(1)" },
        { optionValues: ["Green"], price: 5, image: "https://img.kwcdn.com/green.jpg", sourceSkuAttr: "14:173" },
      ],
    });
    expect(p.variants.map((v) => v.sourceSkuId)).toEqual(["0", "1", "2"]);
    expect(p.variants.map((v) => v.image)).toEqual([
      "https://img.kwcdn.com/red.jpg",
      null,
      "https://img.kwcdn.com/green.jpg",
    ]);
    expect(p.variants[2].sourceSkuAttr).toBe("14:173");
    expect(p.variants[0].stock).toBeNull();
  });

  it("sanitizes the description", () => {
    const p = normalizeExtensionPayload({
      ...base,
      descriptionHtml: '<p onclick="steal()">Great sound</p><script>alert(1)</script>',
    });
    expect(p.descriptionHtml).toBe("<p>Great sound</p>");
  });
});

describe("sanitizeHtml", () => {
  it("removes script, style, iframe, object, embed and form elements with content", () => {
    const out = sanitizeHtml(
      `<p>Keep</p><script type="text/javascript">alert("x")</script>` +
        `<STYLE>body{display:none}</STYLE><iframe src="https://evil.example"></iframe>` +
        `<object data="x.swf"></object><embed src="x.swf"><form action="/steal"><input name="cc"></form>`,
    );
    expect(out).toBe("<p>Keep</p>");
  });

  it("removes self-closing and unclosed dangerous tags", () => {
    expect(sanitizeHtml('<p>a</p><script src="https://evil.example/x.js"/><link rel="stylesheet" href="x.css"><meta http-equiv="refresh" content="0;url=https://evil.example">')).toBe(
      "<p>a</p>",
    );
  });

  it("strips inline event handlers in every quoting style", () => {
    expect(sanitizeHtml('<img src="https://ae01.alicdn.com/a.jpg" onerror="alert(1)">')).toBe(
      '<img src="https://ae01.alicdn.com/a.jpg">',
    );
    expect(sanitizeHtml("<div onmouseover='x()' class=\"spec\">Spec</div>")).toBe(
      '<div class="spec">Spec</div>',
    );
    expect(sanitizeHtml("<svg onload=alert(1)><circle/></svg>")).toBe("<svg><circle/></svg>");
    expect(sanitizeHtml("<img/onerror=alert(1) src=x.jpg>")).toBe("<img src=x.jpg>");
    expect(sanitizeHtml('<a ONCLICK = "go()" href="https://x.example">x</a>')).toBe(
      '<a href="https://x.example">x</a>',
    );
  });

  it("neutralises javascript: URLs in href and src", () => {
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>')).toBe('<a href="#">x</a>');
    expect(sanitizeHtml("<a href='JavaScript:void(0)'>x</a>")).toBe('<a href="#">x</a>');
    expect(sanitizeHtml('<a href=" javascript:alert(1)">x</a>')).toBe('<a href="#">x</a>');
    expect(sanitizeHtml(`<a href="javascript:alert('pwned')">x</a>`)).toBe('<a href="#">x</a>');
    expect(sanitizeHtml("<a href=javascript:alert(1)>x</a>")).toBe('<a href="#">x</a>');
    expect(sanitizeHtml('<img src="javascript:alert(1)">')).toBe('<img src="#">');
  });

  it("leaves ordinary supplier markup alone", () => {
    const html =
      '<div class="detail"><h2>Specifications</h2><ul><li>Material: 304 stainless steel</li></ul>' +
      '<img src="https://ae01.alicdn.com/kf/spec.jpg" alt="Size chart"><a href="https://example.com/care">Care</a></div>';
    expect(sanitizeHtml(html)).toBe(html);
  });
});

describe("sanitizeHtml obfuscated URLs", () => {
  it("neutralises entity-encoded and non-web schemes", () => {
    expect(sanitizeHtml('<a href="java&#x09;script:alert(1)">x</a>')).toBe('<a href="#">x</a>');
    expect(sanitizeHtml('<a href="&#106;avascript:alert(1)">x</a>')).toBe('<a href="#">x</a>');
    expect(sanitizeHtml('<a href="javascript&colon;alert(1)">x</a>')).toBe('<a href="#">x</a>');
    expect(sanitizeHtml('<a href="data:text/html,<script>alert(1)</script>">x</a>')).not.toMatch(/data:/);
    expect(sanitizeHtml('<svg><a xlink:href="vbscript:msgbox(1)">x</a></svg>')).toBe('<svg><a xlink:href="#">x</a></svg>');
    expect(sanitizeHtml('<base href="https://evil.example/"><p>a</p>')).toBe("<p>a</p>");
    expect(sanitizeHtml('<div style="width:expression(alert(1))">a</div>')).toBe("<div>a</div>");
  });

  it("keeps relative, anchor, mailto and https links", () => {
    const html = '<a href="/care">a</a><a href="#spec">b</a><a href="mailto:sales@example.com">c</a><img src="https://ae01.alicdn.com/kf/x.jpg">';
    expect(sanitizeHtml(html)).toBe(html);
  });
});
