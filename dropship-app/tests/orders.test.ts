import { beforeEach, describe, expect, it, vi } from "vitest";
import { importedRow, v } from "./fixtures/imported";

const findMany = vi.fn();
vi.mock("../app/db.server", () => ({
  default: {
    importedProduct: { findMany: (...args: unknown[]) => findMany(...args) },
    supplierOrder: { upsert: vi.fn() },
  },
}));

const { addressFromPayload, matchLines } = await import("../app/lib/orders.server");
type Payload = Parameters<typeof matchLines>[2];

const SHOP = "northpeak-outdoor.myshopify.com";

const payload = (over: Partial<Payload> = {}): Payload => ({
  id: 5820193456321,
  admin_graphql_api_id: "gid://shopify/Order/5820193456321",
  name: "#1042",
  customer: { first_name: "Maya", last_name: "Okafor" },
  shipping_address: {
    first_name: "Maya",
    last_name: "Okafor",
    address1: "418 Larkin Street",
    address2: "Apt 5",
    city: "San Francisco",
    province: "California",
    province_code: "CA",
    zip: "94102",
    country: "United States",
    country_code: "US",
    phone: "+1 415-555-0134",
  },
  line_items: [],
  ...over,
});

describe("addressFromPayload", () => {
  it("builds the name from first and last name", () => {
    expect(addressFromPayload(payload())).toEqual({
      name: "Maya Okafor",
      address1: "418 Larkin Street",
      address2: "Apt 5",
      city: "San Francisco",
      province: "California",
      provinceCode: "CA",
      zip: "94102",
      country: "United States",
      countryCode: "US",
      phone: "+1 415-555-0134",
    });
  });

  it("prefers the full name field when present", () => {
    const p = payload();
    p.shipping_address = { ...p.shipping_address!, name: "Dr. Maya Okafor" };
    expect(addressFromPayload(p)?.name).toBe("Dr. Maya Okafor");
  });

  it("returns null without a street address", () => {
    expect(addressFromPayload(payload({ shipping_address: null }))).toBeNull();
    expect(addressFromPayload(payload({ shipping_address: undefined }))).toBeNull();
    expect(addressFromPayload(payload({ shipping_address: { city: "Leeds", zip: "LS1 4AP" } }))).toBeNull();
  });

  it("turns empty optional fields into undefined and missing required ones into empty strings", () => {
    expect(
      addressFromPayload(
        payload({
          shipping_address: { last_name: "Lindqvist", address1: "Storgatan 12", address2: "", phone: "" },
        }),
      ),
    ).toEqual({
      name: "Lindqvist",
      address1: "Storgatan 12",
      address2: undefined,
      city: "",
      province: undefined,
      provinceCode: undefined,
      zip: "",
      country: "",
      countryCode: "",
      phone: undefined,
    });
  });
});

describe("matchLines", () => {
  const options = [
    { name: "Color", values: ["Navy", "Black"] },
    { name: "Size", values: ["M", "L"] },
  ];
  const jacket = importedRow({
    shop: SHOP,
    options,
    shopifyProductId: "gid://shopify/Product/9001",
    variants: [
      v("SKU-NAVY-M", ["Navy", "M"], { sourceSkuAttr: "14:193#Navy;5:100014064", cost: 24.7 }),
      v("SKU-NAVY-L", ["Navy", "L"], { sourceSkuAttr: "14:193#Navy;5:361386", cost: 24.7, enabled: false }),
      v("SKU-BLACK-M", ["Black", "M"], { sourceSkuAttr: "14:173;5:100014064", cost: 26.1 }),
    ],
  });
  const bottle = importedRow({
    id: "clx0imp0002",
    shop: SHOP,
    source: "alibaba",
    sourceId: "1600512345678",
    sourceUrl: "https://www.alibaba.com/product-detail/Water-Bottle_1600512345678.html",
    title: "Stainless Steel Water Bottle",
    shopifyProductId: "gid://shopify/Product/9002",
    variants: [v("", [], { cost: 2.35 })],
  });

  const line = (
    id: number,
    productId: number | null,
    variantId: number | null,
    variantTitle: string | null,
    quantity = 1,
  ) => ({
    id,
    product_id: productId,
    variant_id: variantId,
    title: productId === 9002 ? "Stainless Steel Water Bottle" : "Men's Lightweight Windbreaker Jacket",
    variant_title: variantTitle,
    quantity,
  });

  const graphqlReturning = (nodes: unknown[]) =>
    vi.fn(async () => new Response(JSON.stringify({ data: { nodes } })));

  beforeEach(() => {
    findMany.mockReset();
  });

  it("returns nothing and skips the database when no line has a product", async () => {
    const out = await matchLines(SHOP, null, payload({ line_items: [line(1, null, null, null)] }));
    expect(out).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("scopes the lookup to the shop and de-duplicates product ids", async () => {
    findMany.mockResolvedValue([]);
    await matchLines(
      SHOP,
      null,
      payload({ line_items: [line(1, 9001, 1, "Navy / M"), line(2, 9001, 3, "Black / M"), line(3, 9002, 4, null)] }),
    );
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        shop: SHOP,
        shopifyProductId: { in: ["gid://shopify/Product/9001", "gid://shopify/Product/9002"] },
      },
    });
  });

  it("returns nothing when none of the products were imported", async () => {
    findMany.mockResolvedValue([]);
    const graphql = graphqlReturning([]);
    expect(await matchLines(SHOP, graphql, payload({ line_items: [line(1, 777, 1, null)] }))).toEqual([]);
    expect(graphql).not.toHaveBeenCalled();
  });

  it("matches by the source_sku metafield first", async () => {
    findMany.mockResolvedValue([jacket]);
    const graphql = graphqlReturning([
      { id: "gid://shopify/ProductVariant/501", metafield: { value: "SKU-BLACK-M" } },
    ]);
    // The variant title says Navy / M, but the metafield is authoritative.
    const out = await matchLines(SHOP, graphql, payload({ line_items: [line(11, 9001, 501, "Navy / M", 2)] }));
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining("source_sku"), {
      variables: { ids: ["gid://shopify/ProductVariant/501"] },
    });
    expect(out).toEqual([
      {
        shopifyLineItemId: "11",
        title: "Men's Lightweight Windbreaker Jacket",
        variantTitle: "Navy / M",
        quantity: 2,
        source: "aliexpress",
        sourceUrl: "https://www.aliexpress.com/item/1005006123456789.html",
        sourceId: "1005006123456789",
        sourceSkuId: "SKU-BLACK-M",
        sourceSkuAttr: "14:173;5:100014064",
        cost: 26.1,
      },
    ]);
  });

  it("falls back to the variant title when there is no metafield or no Admin API", async () => {
    findMany.mockResolvedValue([jacket]);
    const graphql = graphqlReturning([{ id: "gid://shopify/ProductVariant/502", metafield: null }]);
    const out = await matchLines(SHOP, graphql, payload({ line_items: [line(12, 9001, 502, "Black / M")] }));
    expect(out[0].sourceSkuId).toBe("SKU-BLACK-M");

    const offline = await matchLines(SHOP, null, payload({ line_items: [line(13, 9001, 503, "Black / M")] }));
    expect(offline[0].sourceSkuId).toBe("SKU-BLACK-M");
  });

  it("does not match disabled variants by title or guess among several enabled ones", async () => {
    findMany.mockResolvedValue([jacket]);
    // Navy / L is disabled; buying Navy / M instead would ship the wrong size.
    const out = await matchLines(SHOP, null, payload({ line_items: [line(14, 9001, 504, "Navy / L")] }));
    expect(out).toEqual([]);
  });

  it("falls back to the only enabled variant when the title can't be matched", async () => {
    findMany.mockResolvedValue([
      importedRow({
        shop: SHOP,
        options,
        shopifyProductId: "gid://shopify/Product/9004",
        variants: [
          v("SKU-ONLY", ["Navy", "M"], { cost: 24.7 }),
          v("SKU-OFF", ["Black", "M"], { cost: 26.1, enabled: false }),
        ],
      }),
    ]);
    const out = await matchLines(SHOP, null, payload({ line_items: [line(15, 9004, 505, "Default Title")] }));
    expect(out[0].sourceSkuId).toBe("SKU-ONLY");
  });

  it("maps single-variant products and keeps line order across products", async () => {
    findMany.mockResolvedValue([bottle, jacket]);
    const out = await matchLines(
      SHOP,
      null,
      payload({
        line_items: [
          line(21, 9001, 505, "Navy / M"),
          line(22, 9002, 601, null, 3),
          line(23, 4242, 700, "Gift card"),
        ],
      }),
    );
    expect(out.map((l) => [l.shopifyLineItemId, l.source, l.sourceSkuId, l.quantity, l.variantTitle])).toEqual([
      ["21", "aliexpress", "SKU-NAVY-M", 1, "Navy / M"],
      ["22", "alibaba", "", 3, ""],
    ]);
    expect(out[1].cost).toBe(2.35);
  });

  it("skips products whose variants are all disabled", async () => {
    findMany.mockResolvedValue([
      importedRow({
        shop: SHOP,
        shopifyProductId: "gid://shopify/Product/9003",
        variants: [v("X", [], { enabled: false })],
      }),
    ]);
    expect(await matchLines(SHOP, null, payload({ line_items: [line(31, 9003, 1, null)] }))).toEqual([]);
  });
});
