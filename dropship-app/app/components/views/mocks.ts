// Realistic mock data for every view, used by the dev preview gallery
// (/preview/<View>) and by tests. Dates are fixed so server and client render
// the same markup.

import type {
  ActivityItem,
  DashboardData,
  EditableProduct,
  ImportListItem,
  ImportVariant,
  PricingRulesView,
  PushedProduct,
  SettingsData,
  SetupStep,
  SupplierOrderView,
} from "./types";

/** Reference "now" for all mock timestamps. */
export const MOCK_NOW = new Date("2026-12-14T15:00:00.000Z");

function ago(minutes: number): string {
  return new Date(MOCK_NOW.getTime() - minutes * 60_000).toISOString();
}
const HOUR = 60;
const DAY = 24 * HOUR;

// Studio-style product renders live in public/mock (800x800 SVG, neutral backdrop).
const img = (name: string) => `/mock/${name}.svg`;

export const mockShop = "northwind-goods.myshopify.com";

export const mockPricingRules: PricingRulesView = {
  priceMultiplier: 2.4,
  priceFixedAdd: 1.5,
  compareAtMultiplier: 1.35,
  roundToCents: 99,
};

// ---------------------------------------------------------------------------
// Import list
// ---------------------------------------------------------------------------

export const mockImportList: ImportListItem[] = [
  {
    id: "clx8k2a1f0001df7q9w1m4z2a",
    source: "aliexpress",
    sourceId: "1005006842391175",
    sourceUrl: "https://www.aliexpress.com/item/1005006842391175.html",
    title: "Minimalist Ceramic Pour-Over Coffee Mug, 350 ml Matte Glaze",
    image: img("mug"),
    imageCount: 7,
    variantCount: 6,
    currency: "USD",
    costMin: 6.42,
    costMax: 8.15,
    priceMin: 16.99,
    priceMax: 20.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(18),
    updatedAt: ago(18),
  },
  {
    id: "clx8k2a1f0002df7q3hd8s0pk",
    source: "alibaba",
    sourceId: "1600935718842",
    sourceUrl: "https://www.alibaba.com/product-detail/Adjustable-LED-Desk-Lamp_1600935718842.html",
    title: "Adjustable LED Desk Lamp with Touch Dimmer and USB-C Charging Port",
    image: img("lamp"),
    imageCount: 9,
    variantCount: 3,
    currency: "USD",
    costMin: 11.8,
    costMax: 13.2,
    priceMin: 29.99,
    priceMax: 33.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(2 * HOUR + 4),
    updatedAt: ago(HOUR + 40),
  },
  {
    id: "clx8k2a1f0003df7qk2b7c1nn",
    source: "temu",
    sourceId: "601099527384122",
    sourceUrl: "https://www.temu.com/wireless-earbuds-g-601099527384122.html",
    title: "Wireless Earbuds Bluetooth 5.3 with Charging Case, 32h Playtime",
    image: img("earbuds"),
    imageCount: 6,
    variantCount: 2,
    currency: "USD",
    costMin: 9.37,
    costMax: 9.37,
    priceMin: 24.99,
    priceMax: 24.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(5 * HOUR),
    updatedAt: ago(5 * HOUR),
  },
  {
    id: "clx8k2a1f0004df7qm1a6r9tt",
    source: "aliexpress",
    sourceId: "1005005519203846",
    sourceUrl: "https://www.aliexpress.com/item/1005005519203846.html",
    title: "Water-Resistant Rolltop Laptop Backpack 20L, Recycled Canvas",
    image: img("backpack-sage"),
    imageCount: 11,
    variantCount: 4,
    currency: "USD",
    costMin: 17.65,
    costMax: 19.9,
    priceMin: 43.99,
    priceMax: 49.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(DAY + 3 * HOUR),
    updatedAt: ago(DAY),
  },
  {
    id: "clx8k2a1f0005df7qv8e2p4ll",
    source: "aliexpress",
    sourceId: "1005007012284561",
    sourceUrl: "https://www.aliexpress.com/item/1005007012284561.html",
    title: "Smart Fitness Watch 1.8\" AMOLED, Heart Rate and Sleep Tracking",
    image: img("watch"),
    imageCount: 8,
    variantCount: 5,
    currency: "USD",
    costMin: 21.4,
    costMax: 23.75,
    priceMin: 52.99,
    priceMax: 58.99,
    status: "pushed",
    shopifyProductId: "gid://shopify/Product/8841203957821",
    createdAt: ago(3 * DAY),
    updatedAt: ago(2 * DAY),
  },
  {
    id: "clx8k2a1f0006df7qa4u5y3gg",
    source: "temu",
    sourceId: "601099301175560",
    sourceUrl: "https://www.temu.com/self-watering-planter-g-601099301175560.html",
    title: "Self-Watering Ceramic Planter Set of 2, Speckled Stoneware",
    image: img("planter"),
    imageCount: 5,
    variantCount: 3,
    currency: "USD",
    costMin: 7.1,
    costMax: 9.85,
    priceMin: 18.99,
    priceMax: 25.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(4 * DAY),
    updatedAt: ago(4 * DAY),
  },
  {
    id: "clx8k2a1f0007df7qz7o3w8ff",
    source: "alibaba",
    sourceId: "1601127745093",
    sourceUrl: "https://www.alibaba.com/product-detail/Insulated-Stainless-Steel-Bottle_1601127745093.html",
    title: "Insulated Stainless Steel Water Bottle 750 ml, Leakproof Lid",
    image: img("bottle"),
    imageCount: 6,
    variantCount: 8,
    currency: "USD",
    costMin: 4.85,
    costMax: 5.6,
    priceMin: 14.99,
    priceMax: 15.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(6 * DAY),
    updatedAt: ago(5 * DAY),
  },
  {
    id: "clx8k2a1f0008df7qc5t1x6dd",
    source: "other",
    sourceId: "cushion-sneaker-ivory",
    sourceUrl: "https://shop.cushionlab.co/products/cloud-knit-sneaker",
    title: "Cloud Knit Everyday Sneaker, Breathable Mesh Upper",
    image: null,
    imageCount: 0,
    variantCount: 12,
    currency: "USD",
    costMin: 18.2,
    costMax: 18.2,
    priceMin: 45.99,
    priceMax: 45.99,
    status: "draft",
    shopifyProductId: null,
    createdAt: ago(9 * DAY),
    updatedAt: ago(9 * DAY),
  },
];

// ---------------------------------------------------------------------------
// Editor: a multi-variant product with Color / Size
// ---------------------------------------------------------------------------

const colors = [
  { name: "Sage", skuAttr: "14:1052#Sage", image: img("backpack-sage") },
  { name: "Sand", skuAttr: "14:771#Sand", image: img("backpack-sand") },
  { name: "Charcoal", skuAttr: "14:193#Charcoal", image: img("backpack-charcoal") },
];
const sizes = [
  { name: "15\"", skuAttr: "200000639:200003528", extra: 0 },
  { name: "17\"", skuAttr: "200000639:200003529", extra: 2.25 },
];

function editorVariants(): ImportVariant[] {
  const rows: ImportVariant[] = [];
  let n = 0;
  for (const c of colors) {
    for (const s of sizes) {
      n += 1;
      const cost = Math.round((17.65 + s.extra + (c.name === "Charcoal" ? 0.6 : 0)) * 100) / 100;
      const price = Math.floor(cost * mockPricingRules.priceMultiplier + mockPricingRules.priceFixedAdd) + 0.99;
      rows.push({
        sourceSkuId: `12000038${4417 + n}${n}`,
        sourceSkuAttr: `${c.skuAttr};${s.skuAttr}`,
        optionValues: [c.name, s.name],
        cost,
        price,
        compareAtPrice: Math.floor(price * mockPricingRules.compareAtMultiplier) + 0.99,
        stock: c.name === "Sand" && s.name === "17\"" ? 0 : 140 + n * 37,
        image: c.image,
        sku: `NW-RTB-${c.name.slice(0, 3).toUpperCase()}-${s.name.replace(/\D/g, "")}`,
        enabled: !(c.name === "Sand" && s.name === "17\""),
      });
    }
  }
  return rows;
}

export const mockEditorProduct: EditableProduct = {
  id: "clx8k2a1f0004df7qm1a6r9tt",
  source: "aliexpress",
  sourceId: "1005005519203846",
  sourceUrl: "https://www.aliexpress.com/item/1005005519203846.html",
  title: "Rolltop Laptop Backpack 20L",
  descriptionHtml:
    "<p>A water-resistant rolltop backpack made from recycled canvas, sized for daily commutes and weekend trips.</p>" +
    "<ul><li>Padded laptop sleeve fits up to 17\" notebooks</li><li>Expands from 20 L to 26 L with the rolltop</li>" +
    "<li>Hidden back pocket for passport and phone</li><li>Weight: 0.9 kg</li></ul>",
  vendor: "Northwind Goods",
  productType: "Backpacks",
  tags: ["travel", "commuter", "recycled"],
  currency: "USD",
  images: [img("backpack-sage"), img("backpack-sage-side"), img("backpack-sand"), img("backpack-charcoal")],
  options: [
    { name: "Color", values: colors.map((c) => c.name) },
    { name: "Size", values: sizes.map((s) => s.name) },
  ],
  variants: editorVariants(),
  status: "draft",
  shopifyProductId: null,
  lastSyncedAt: ago(DAY),
  createdAt: ago(DAY + 3 * HOUR),
  updatedAt: ago(DAY),
};

// ---------------------------------------------------------------------------
// Pushed products
// ---------------------------------------------------------------------------

const adminBase = "https://admin.shopify.com/store/northwind-goods/products";

export const mockPushedProducts: PushedProduct[] = [
  {
    id: "clx8k2a1f0005df7qv8e2p4ll",
    source: "aliexpress",
    sourceUrl: "https://www.aliexpress.com/item/1005007012284561.html",
    title: "Smart Fitness Watch 1.8\" AMOLED",
    image: img("watch"),
    variantCount: 5,
    currency: "USD",
    costMin: 21.4,
    priceMin: 52.99,
    priceMax: 58.99,
    shopifyProductId: "gid://shopify/Product/8841203957821",
    shopifyAdminUrl: `${adminBase}/8841203957821`,
    shopifyStatus: "ACTIVE",
    totalStock: 1284,
    lastSyncedAt: ago(3 * HOUR),
    costChanged: false,
    updatedAt: ago(2 * DAY),
  },
  {
    id: "clx8k2a1f0011df7qe2r8n5kk",
    source: "aliexpress",
    sourceUrl: "https://www.aliexpress.com/item/1005006120934817.html",
    title: "Minimalist Ceramic Pour-Over Mug, Speckled Sand",
    image: img("mug"),
    variantCount: 4,
    currency: "USD",
    costMin: 6.42,
    priceMin: 16.99,
    priceMax: 18.99,
    shopifyProductId: "gid://shopify/Product/8841203990589",
    shopifyAdminUrl: `${adminBase}/8841203990589`,
    shopifyStatus: "ACTIVE",
    totalStock: 3120,
    lastSyncedAt: ago(3 * HOUR),
    costChanged: true,
    updatedAt: ago(6 * DAY),
  },
  {
    id: "clx8k2a1f0012df7qh6w2v9jj",
    source: "temu",
    sourceUrl: "https://www.temu.com/magsafe-phone-case-g-601099412207731.html",
    title: "Soft-Touch MagSafe Phone Case, Sage",
    image: img("phonecase"),
    variantCount: 9,
    currency: "USD",
    costMin: 3.18,
    priceMin: 19.99,
    priceMax: 19.99,
    shopifyProductId: "gid://shopify/Product/8841204023357",
    shopifyAdminUrl: `${adminBase}/8841204023357`,
    shopifyStatus: "ACTIVE",
    totalStock: 742,
    lastSyncedAt: ago(DAY + 2 * HOUR),
    costChanged: false,
    updatedAt: ago(8 * DAY),
  },
  {
    id: "clx8k2a1f0013df7qp3d7b1hh",
    source: "alibaba",
    sourceUrl: "https://www.alibaba.com/product-detail/Insulated-Bottle_1601127745093.html",
    title: "Insulated Steel Bottle 750 ml",
    image: img("bottle"),
    variantCount: 6,
    currency: "USD",
    costMin: 4.85,
    priceMin: 14.99,
    priceMax: 15.99,
    shopifyProductId: "gid://shopify/Product/8841204056125",
    shopifyAdminUrl: `${adminBase}/8841204056125`,
    shopifyStatus: "DRAFT",
    totalStock: null,
    lastSyncedAt: null,
    costChanged: false,
    updatedAt: ago(12 * DAY),
  },
  {
    id: "clx8k2a1f0015df7qh3n8w5oo",
    source: "alibaba",
    sourceUrl: "https://www.alibaba.com/product-detail/Washed-Linen-Overshirt_1601284417052.html",
    title: "Washed Linen Overshirt, Oat",
    image: img("overshirt"),
    variantCount: 5,
    currency: "USD",
    costMin: 14.8,
    priceMin: 38.99,
    priceMax: 38.99,
    shopifyProductId: "gid://shopify/Product/8841204121661",
    shopifyAdminUrl: `${adminBase}/8841204121661`,
    shopifyStatus: "ACTIVE",
    totalStock: 260,
    lastSyncedAt: ago(4 * HOUR),
    costChanged: false,
    updatedAt: ago(4 * HOUR),
  },
  {
    id: "clx8k2a1f0016df7qb7r2y1pp",
    source: "aliexpress",
    sourceUrl: "https://www.aliexpress.com/item/1005006655210938.html",
    title: "Matte Stoneware Dinner Set, 12 Pieces, Slate",
    image: img("stoneware"),
    variantCount: 2,
    currency: "USD",
    costMin: 27.5,
    priceMin: 69.99,
    priceMax: 74.99,
    shopifyProductId: "gid://shopify/Product/8841204154429",
    shopifyAdminUrl: `${adminBase}/8841204154429`,
    shopifyStatus: "ACTIVE",
    totalStock: 84,
    lastSyncedAt: ago(2 * DAY),
    costChanged: false,
    updatedAt: ago(2 * DAY),
  },
  {
    id: "clx8k2a1f0014df7qs9k4m2gg",
    source: "aliexpress",
    sourceUrl: "https://www.aliexpress.com/item/1005004981127734.html",
    title: "Cloud Knit Everyday Sneaker",
    image: img("sneaker"),
    variantCount: 12,
    currency: "USD",
    costMin: 18.2,
    priceMin: 45.99,
    priceMax: 45.99,
    shopifyProductId: "gid://shopify/Product/8841204088893",
    shopifyAdminUrl: `${adminBase}/8841204088893`,
    shopifyStatus: "ARCHIVED",
    totalStock: 0,
    lastSyncedAt: ago(20 * DAY),
    costChanged: false,
    updatedAt: ago(20 * DAY),
  },
];

// ---------------------------------------------------------------------------
// Supplier orders (one or more in every status)
// ---------------------------------------------------------------------------

export const mockOrders: SupplierOrderView[] = [
  {
    id: "clx9o1b2c0001df7qk1v8z3aa",
    shopifyOrderId: "gid://shopify/Order/6012834521405",
    orderName: "#1048",
    customerName: "Maya Okafor",
    shipping: {
      name: "Maya Okafor",
      address1: "2178 Larkin Street",
      address2: "Apt 4",
      city: "San Francisco",
      province: "California",
      provinceCode: "CA",
      zip: "94109",
      country: "United States",
      countryCode: "US",
      phone: "+1 415 555 0142",
    },
    lines: [
      {
        shopifyLineItemId: "gid://shopify/LineItem/15234098120765",
        title: "Smart Fitness Watch 1.8\" AMOLED",
        variantTitle: "Midnight / 42 mm",
        quantity: 1,
        source: "aliexpress",
        sourceUrl: "https://www.aliexpress.com/item/1005007012284561.html",
        sourceId: "1005007012284561",
        sourceSkuId: "12000039917461021",
        sourceSkuAttr: "14:193#Midnight;5:361386",
        cost: 21.4,
      },
      {
        shopifyLineItemId: "gid://shopify/LineItem/15234098153533",
        title: "Minimalist Ceramic Pour-Over Mug",
        variantTitle: "Speckled Sand",
        quantity: 2,
        source: "aliexpress",
        sourceUrl: "https://www.aliexpress.com/item/1005006120934817.html",
        sourceId: "1005006120934817",
        sourceSkuId: "12000036102217784",
        cost: 6.42,
      },
    ],
    status: "pending",
    supplierOrderIds: [],
    trackingNumber: null,
    trackingCompany: null,
    error: null,
    totalCost: 34.24,
    totalRevenue: 86.97,
    currency: "USD",
    createdAt: ago(42),
    updatedAt: ago(42),
  },
  {
    id: "clx9o1b2c0002df7qr4n2y8bb",
    shopifyOrderId: "gid://shopify/Order/6012831047229",
    orderName: "#1047",
    customerName: "Lukas Brandt",
    shipping: {
      name: "Lukas Brandt",
      address1: "Schönhauser Allee 112",
      city: "Berlin",
      zip: "10439",
      country: "Germany",
      countryCode: "DE",
      phone: "+49 30 5557 1903",
    },
    lines: [
      {
        shopifyLineItemId: "gid://shopify/LineItem/15234081376317",
        title: "Soft-Touch MagSafe Phone Case",
        variantTitle: "Sage / iPhone 16 Pro",
        quantity: 1,
        source: "temu",
        sourceUrl: "https://www.temu.com/magsafe-phone-case-g-601099412207731.html",
        sourceId: "601099412207731",
        sourceSkuId: "17592186962311",
        cost: 3.18,
      },
    ],
    status: "pending",
    supplierOrderIds: [],
    trackingNumber: null,
    trackingCompany: null,
    error: null,
    totalCost: 3.18,
    totalRevenue: 19.99,
    currency: "USD",
    createdAt: ago(3 * HOUR + 10),
    updatedAt: ago(3 * HOUR + 10),
  },
  {
    id: "clx9o1b2c0003df7qw7m5t1cc",
    shopifyOrderId: "gid://shopify/Order/6012819939645",
    orderName: "#1045",
    customerName: "Priya Raman",
    shipping: {
      name: "Priya Raman",
      address1: "48 Wellington Street East",
      city: "Toronto",
      province: "Ontario",
      provinceCode: "ON",
      zip: "M5E 1C7",
      country: "Canada",
      countryCode: "CA",
    },
    lines: [
      {
        shopifyLineItemId: "gid://shopify/LineItem/15234052219197",
        title: "Rolltop Laptop Backpack 20L",
        variantTitle: "Sage / 15\"",
        quantity: 1,
        source: "aliexpress",
        sourceUrl: "https://www.aliexpress.com/item/1005005519203846.html",
        sourceId: "1005005519203846",
        sourceSkuId: "12000038441811",
        sourceSkuAttr: "14:1052#Sage;200000639:200003528",
        cost: 17.65,
      },
    ],
    status: "placed",
    supplierOrderIds: ["8191025567310442"],
    trackingNumber: null,
    trackingCompany: null,
    error: null,
    totalCost: 17.65,
    totalRevenue: 43.99,
    currency: "USD",
    createdAt: ago(DAY + 2 * HOUR),
    updatedAt: ago(DAY),
  },
  {
    id: "clx9o1b2c0004df7qy2j9u6dd",
    shopifyOrderId: "gid://shopify/Order/6012801228861",
    orderName: "#1042",
    customerName: "Sofia Marín",
    shipping: {
      name: "Sofia Marín",
      address1: "Calle de Fuencarral 77",
      city: "Madrid",
      zip: "28004",
      country: "Spain",
      countryCode: "ES",
    },
    lines: [
      {
        shopifyLineItemId: "gid://shopify/LineItem/15233998905405",
        title: "Insulated Steel Bottle 750 ml",
        variantTitle: "Glacier",
        quantity: 3,
        source: "alibaba",
        sourceUrl: "https://www.alibaba.com/product-detail/Insulated-Bottle_1601127745093.html",
        sourceId: "1601127745093",
        sourceSkuId: "105338221905",
        cost: 4.85,
      },
    ],
    status: "shipped",
    supplierOrderIds: ["AL-2026-11-883104"],
    trackingNumber: "LP00512783319042",
    trackingCompany: "Cainiao",
    error: null,
    totalCost: 14.55,
    totalRevenue: 44.97,
    currency: "USD",
    createdAt: ago(4 * DAY),
    updatedAt: ago(2 * DAY),
  },
  {
    id: "clx9o1b2c0005df7qb6f3i2ee",
    shopifyOrderId: "gid://shopify/Order/6012793790525",
    orderName: "#1040",
    customerName: "Daniel Whitaker",
    shipping: {
      name: "Daniel Whitaker",
      address1: "14 Ropemaker Street",
      city: "London",
      zip: "EC2Y 9AR",
      country: "United Kingdom",
      countryCode: "GB",
    },
    lines: [
      {
        shopifyLineItemId: "gid://shopify/LineItem/15233971380285",
        title: "Smart Fitness Watch 1.8\" AMOLED",
        variantTitle: "Rose / 42 mm",
        quantity: 1,
        source: "aliexpress",
        sourceUrl: "https://www.aliexpress.com/item/1005007012284561.html",
        sourceId: "1005007012284561",
        sourceSkuId: "12000039917461024",
        cost: 23.75,
      },
    ],
    status: "shipped",
    supplierOrderIds: ["8190877412059931"],
    trackingNumber: "UK482019337CN",
    trackingCompany: "Royal Mail",
    error: null,
    totalCost: 23.75,
    totalRevenue: 58.99,
    currency: "USD",
    createdAt: ago(7 * DAY),
    updatedAt: ago(3 * DAY),
  },
  {
    id: "clx9o1b2c0006df7qd1h7o4ff",
    shopifyOrderId: "gid://shopify/Order/6012811878461",
    orderName: "#1044",
    customerName: "Hannah Lindqvist",
    shipping: {
      name: "Hannah Lindqvist",
      address1: "Götgatan 41",
      city: "Stockholm",
      zip: "116 21",
      country: "Sweden",
      countryCode: "SE",
    },
    lines: [
      {
        shopifyLineItemId: "gid://shopify/LineItem/15234030166077",
        title: "Cloud Knit Everyday Sneaker",
        variantTitle: "Ivory / EU 39",
        quantity: 1,
        source: "aliexpress",
        sourceUrl: "https://www.aliexpress.com/item/1005004981127734.html",
        sourceId: "1005004981127734",
        sourceSkuId: "12000031448800913",
        cost: 18.2,
      },
    ],
    status: "failed",
    supplierOrderIds: [],
    trackingNumber: null,
    trackingCompany: null,
    error: "AliExpress rejected the order: this SKU is out of stock. Pick another variant or refund the line.",
    totalCost: 18.2,
    totalRevenue: 45.99,
    currency: "USD",
    createdAt: ago(2 * DAY + 5 * HOUR),
    updatedAt: ago(2 * DAY + 4 * HOUR),
  },
];

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const mockSettings: SettingsData = {
  shop: mockShop,
  pricing: mockPricingRules,
  defaultProductStatus: "DRAFT",
  defaultVendor: "Northwind Goods",
  shipToCountry: "US",
  targetCurrency: "USD",
  aliexpress: {
    connected: true,
    account: "northwind.sourcing@outlook.com",
    expiresAt: new Date(MOCK_NOW.getTime() + 21 * DAY * 60_000).toISOString(),
    connectUrl: "/app/aliexpress/connect",
  },
  extensionToken: "dfx_7Qm4rT9vKp2LxW8sNc3hYb6E",
  extensionEndpoint: "https://dropflow.app/api/extension/import",
  updatedAt: ago(3 * DAY),
};

export const mockSettingsDisconnected: SettingsData = {
  ...mockSettings,
  aliexpress: { connected: false, account: null, expiresAt: null, connectUrl: "/app/aliexpress/connect" },
};

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

const activity: ActivityItem[] = [
  {
    id: "act_01",
    kind: "order",
    title: "New order #1048 needs fulfilment",
    detail: "2 items from AliExpress, $34.24 supplier cost",
    at: ago(42),
    source: "aliexpress",
    href: "/app/orders",
  },
  {
    id: "act_02",
    kind: "import",
    title: "Imported Minimalist Ceramic Pour-Over Coffee Mug",
    detail: "6 variants priced with your 2.4x rule",
    at: ago(18),
    source: "aliexpress",
    href: "/app/import/clx8k2a1f0001df7q9w1m4z2a",
  },
  {
    id: "act_03",
    kind: "sync",
    title: "Supplier cost changed on Ceramic Pour-Over Mug",
    detail: "Cost went from $5.98 to $6.42. Review your price.",
    at: ago(3 * HOUR),
    source: "aliexpress",
    href: "/app/products",
  },
  {
    id: "act_04",
    kind: "shipped",
    title: "Order #1042 shipped",
    detail: "Cainiao LP00512783319042, tracking sent to customer",
    at: ago(2 * DAY),
    source: "alibaba",
    href: "/app/orders",
  },
  {
    id: "act_05",
    kind: "push",
    title: "Pushed Smart Fitness Watch to your store",
    detail: "5 variants, active on Online Store",
    at: ago(2 * DAY + 3 * HOUR),
    source: "aliexpress",
    href: "/app/products",
  },
  {
    id: "act_06",
    kind: "error",
    title: "Order #1044 could not be placed",
    detail: "The SKU is out of stock at the supplier",
    at: ago(2 * DAY + 4 * HOUR),
    source: "aliexpress",
    href: "/app/orders",
  },
].sort((a, b) => b.at.localeCompare(a.at)) as ActivityItem[];

const setup: SetupStep[] = [
  {
    id: "connect-aliexpress",
    title: "Connect AliExpress",
    body: "Link your AliExpress account so DropFlow can place orders for you.",
    done: true,
    href: "/app/settings",
    cta: "Connect",
  },
  {
    id: "pricing",
    title: "Set your pricing rules",
    body: "Choose a markup and price ending. New imports are priced automatically.",
    done: true,
    href: "/app/settings",
    cta: "Set pricing",
  },
  {
    id: "first-import",
    title: "Import your first product",
    body: "Paste a link from AliExpress, Alibaba or Temu.",
    done: true,
    href: "/app/import",
    cta: "Import product",
  },
  {
    id: "push",
    title: "Push a product to your store",
    body: "Review variants and prices, then publish to Shopify in one step.",
    done: true,
    href: "/app/import",
    cta: "Review import list",
  },
  {
    id: "extension",
    title: "Install the browser extension",
    body: "Import from any supplier page with one click while you browse.",
    done: false,
    href: "/app/settings#extension",
    cta: "Get extension",
  },
];

const series = [
  412, 388, 455, 501, 476, 530, 602, 588, 634, 610, 702, 688, 741, 812,
].map((revenue, i) => ({
  date: new Date(MOCK_NOW.getTime() - (13 - i) * DAY * 60_000).toISOString().slice(0, 10),
  revenue,
  orders: Math.round(revenue / 38),
}));

const revenue30d = 16842.4;
const profit30d = 9768.59;

export const mockDashboard: DashboardData = {
  shopName: "Northwind Goods",
  stats: {
    importedCount: mockImportList.length + 34,
    pushedCount: 27,
    pendingOrders: mockOrders.filter((o) => o.status === "pending").length,
    revenue30d,
    profit30d,
    margin: Math.round((profit30d / revenue30d) * 1000) / 1000,
    currency: "USD",
    deltas: { revenue30d: 0.184, profit30d: 0.212, margin: 0.013, pushedCount: 0.125 },
  },
  revenueSeries: series,
  recentActivity: activity,
  setup,
  recentImports: mockImportList.slice(0, 4),
  ordersByStatus: {
    pending: mockOrders.filter((o) => o.status === "pending").length,
    placed: mockOrders.filter((o) => o.status === "placed").length,
    shipped: 38,
    failed: mockOrders.filter((o) => o.status === "failed").length,
  },
};

/** A brand-new install: nothing imported, nothing pushed, no orders. */
export const mockDashboardEmpty: DashboardData = {
  shopName: "Northwind Goods",
  stats: {
    importedCount: 0,
    pushedCount: 0,
    pendingOrders: 0,
    revenue30d: 0,
    profit30d: 0,
    margin: 0,
    currency: "USD",
    deltas: { revenue30d: 0, profit30d: 0, margin: 0, pushedCount: 0 },
  },
  revenueSeries: [],
  recentActivity: [],
  setup: setup.map((s) => ({ ...s, done: false })),
  recentImports: [],
  ordersByStatus: { pending: 0, placed: 0, shipped: 0, failed: 0 },
};

// ---------------------------------------------------------------------------
// Default props for the preview gallery. A view module can override these by
// exporting its own `previewProps`. Several aliases are provided so a view can
// pick whichever name it uses.
// ---------------------------------------------------------------------------

const noop = () => {};

export const defaultPreviewProps: Record<string, Record<string, unknown>> = {
  Dashboard: {
    data: mockDashboard,
    ...mockDashboard,
  },
  Import: {
    items: mockImportList,
    products: mockImportList,
    rules: mockPricingRules,
    shop: mockShop,
    onImport: noop,
    onDelete: noop,
  },
  Editor: {
    product: mockEditorProduct,
    rules: mockPricingRules,
    shop: mockShop,
    onSave: noop,
    onPush: noop,
  },
  Products: {
    products: mockPushedProducts,
    items: mockPushedProducts,
    shop: mockShop,
    onSync: noop,
  },
  Orders: {
    orders: mockOrders,
    items: mockOrders,
    shop: mockShop,
    aliexpressConnected: true,
    onPlace: noop,
  },
  Settings: {
    settings: mockSettings,
    data: mockSettings,
    ...mockSettings,
    onSave: noop,
  },
  Landing: {
    showForm: true,
  },
};
