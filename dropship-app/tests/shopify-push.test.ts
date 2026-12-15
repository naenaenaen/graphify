import { describe, expect, it } from "vitest";
import { METAFIELD_NAMESPACE, buildProductSetInput } from "../app/lib/shopify-push.server";
import { parsed, v } from "./fixtures/imported";

describe("buildProductSetInput", () => {
  it("uses Shopify's default Title option for a single-variant product", () => {
    const input = buildProductSetInput(
      parsed({ variants: [v("12000040000000001", [], { sku: "AE-1005-1" })] }),
      "DRAFT",
    );
    expect(input.productOptions).toEqual([
      { name: "Title", position: 1, values: [{ name: "Default Title" }] },
    ]);
    expect(input.variants).toHaveLength(1);
    expect(input.variants[0]).toMatchObject({
      optionValues: [{ optionName: "Title", name: "Default Title" }],
      price: "24.99",
      compareAtPrice: null,
      sku: "AE-1005-1",
      inventoryPolicy: "DENY",
      position: 1,
      inventoryItem: { cost: "12.40", tracked: false },
    });
    expect(input.variants[0]).not.toHaveProperty("file");
    expect(input.status).toBe("DRAFT");
  });

  it("maps product fields, splits tags and adds source metafields", () => {
    const input = buildProductSetInput(parsed({ variants: [v("1", [])] }), "ACTIVE");
    expect(input).toMatchObject({
      title: "Men's Lightweight Windbreaker Jacket",
      descriptionHtml: "<p>Breathable shell with a packable hood.</p>",
      vendor: "Northpeak",
      productType: "Jackets",
      tags: ["outerwear", "rain", "new-in"],
      status: "ACTIVE",
    });
    expect(input.metafields).toEqual([
      { namespace: METAFIELD_NAMESPACE, key: "source", type: "single_line_text_field", value: "aliexpress" },
      { namespace: METAFIELD_NAMESPACE, key: "source_id", type: "single_line_text_field", value: "1005006123456789" },
      {
        namespace: METAFIELD_NAMESPACE,
        key: "source_url",
        type: "url",
        value: "https://www.aliexpress.com/item/1005006123456789.html",
      },
    ]);
    expect(METAFIELD_NAMESPACE).toBe("dropflow");
  });

  it("omits empty vendor, product type and tags", () => {
    const input = buildProductSetInput(
      parsed({ vendor: "", productType: "", tags: "", variants: [v("1", [])] }),
      "DRAFT",
    );
    expect(input.vendor).toBeUndefined();
    expect(input.productType).toBeUndefined();
    expect(input.tags).toEqual([]);
  });

  const options = [
    { name: "Color", values: ["Navy", "Black", "Olive"] },
    { name: "Size", values: ["S", "M", "L"] },
  ];

  it("lists only option values used by enabled variants, in original order", () => {
    const input = buildProductSetInput(
      parsed({
        options,
        variants: [
          v("11", ["Navy", "M"]),
          v("12", ["Olive", "S"], { enabled: false }),
          v("13", ["Black", "L"]),
          v("14", ["Navy", "L"]),
        ],
      }),
      "DRAFT",
    );
    expect(input.productOptions).toEqual([
      { name: "Color", position: 1, values: [{ name: "Navy" }, { name: "Black" }] },
      { name: "Size", position: 2, values: [{ name: "M" }, { name: "L" }] },
    ]);
    expect(input.variants.map((x) => x.optionValues)).toEqual([
      [
        { optionName: "Color", name: "Navy" },
        { optionName: "Size", name: "M" },
      ],
      [
        { optionName: "Color", name: "Black" },
        { optionName: "Size", name: "L" },
      ],
      [
        { optionName: "Color", name: "Navy" },
        { optionName: "Size", name: "L" },
      ],
    ]);
    expect(input.variants.map((x) => x.position)).toEqual([1, 2, 3]);
  });

  it("formats money, compare-at and the source SKU metafield per variant", () => {
    const input = buildProductSetInput(
      parsed({
        options,
        variants: [
          v("12000037145872311", ["Navy", "M"], { price: 39, compareAtPrice: 59.5, cost: 18.333 }),
          v("", ["Black", "M"], { compareAtPrice: 0 }),
        ],
      }),
      "ACTIVE",
    );
    expect(input.variants[0]).toMatchObject({
      price: "39.00",
      compareAtPrice: "59.50",
      inventoryItem: { cost: "18.33", tracked: false },
      metafields: [
        {
          namespace: "dropflow",
          key: "source_sku",
          type: "single_line_text_field",
          value: "12000037145872311",
        },
      ],
    });
    expect(input.variants[0].sku).toBeUndefined();
    expect(input.variants[1].compareAtPrice).toBeNull();
    expect(input.variants[1].metafields[0].value).toBe("-");
  });

  it("attaches variant images and adds them to the gallery once", () => {
    const input = buildProductSetInput(
      parsed({
        options,
        images: ["https://ae01.alicdn.com/kf/main.jpg", "https://ae01.alicdn.com/kf/Snavy.jpg"],
        variants: [
          v("1", ["Navy", "M"], { image: "https://ae01.alicdn.com/kf/Snavy.jpg" }),
          v("2", ["Navy", "L"], { image: "https://ae01.alicdn.com/kf/Snavy.jpg" }),
          v("3", ["Black", "M"], { image: "https://ae01.alicdn.com/kf/Sblack.jpg" }),
          v("4", ["Olive", "M"], { image: "https://ae01.alicdn.com/kf/Solive.jpg", enabled: false }),
          v("5", ["Black", "L"], { image: null }),
        ],
      }),
      "DRAFT",
    );
    expect(input.files.map((f) => f.originalSource)).toEqual([
      "https://ae01.alicdn.com/kf/main.jpg",
      "https://ae01.alicdn.com/kf/Snavy.jpg",
      "https://ae01.alicdn.com/kf/Sblack.jpg",
    ]);
    expect(input.files[0]).toEqual({
      originalSource: "https://ae01.alicdn.com/kf/main.jpg",
      contentType: "IMAGE",
      alt: "Men's Lightweight Windbreaker Jacket",
    });
    expect(input.variants[0].file).toEqual({
      originalSource: "https://ae01.alicdn.com/kf/Snavy.jpg",
      contentType: "IMAGE",
    });
    expect(input.variants[2].file?.originalSource).toBe("https://ae01.alicdn.com/kf/Sblack.jpg");
    expect(input.variants[3]).not.toHaveProperty("file");
  });

  it("truncates image alt text to 255 characters", () => {
    const input = buildProductSetInput(
      parsed({ title: "Jacket ".repeat(60), variants: [v("1", [])] }),
      "DRAFT",
    );
    expect(input.files[0].alt).toHaveLength(255);
  });

  it("throws when no variant is enabled", () => {
    expect(() =>
      buildProductSetInput(
        parsed({ options, variants: [v("1", ["Navy", "M"], { enabled: false })] }),
        "DRAFT",
      ),
    ).toThrow("Select at least one variant to push.");
    expect(() => buildProductSetInput(parsed({ variants: [] }), "DRAFT")).toThrow(/at least one variant/);
  });

  it("throws above Shopify's 2048-variant limit", () => {
    const variants = Array.from({ length: 2049 }, (_, i) => v(String(i), [String(i)]));
    expect(() =>
      buildProductSetInput(
        parsed({ options: [{ name: "Style", values: variants.map((x) => x.optionValues[0]) }], variants }),
        "DRAFT",
      ),
    ).toThrow(/2048/);
  });
});
