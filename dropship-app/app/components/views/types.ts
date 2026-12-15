// Plain, serialisable shapes the presentational views take as props.
// They mirror the Prisma models (ShopSettings, ImportedProduct, SupplierOrder)
// after JSON columns are parsed and dates are turned into ISO strings, which is
// what a React Router loader hands to the client.

import type {
  ImportVariant,
  ProductOption,
  ShippingAddress,
  SourceName,
  SupplierOrderLine,
} from "../../lib/types";

export type { ImportVariant, ProductOption, ShippingAddress, SourceName, SupplierOrderLine };

/** ISO-8601 timestamp string. */
export type ISODate = string;

export type ImportStatus = "draft" | "pushed";
export type OrderStatus = "pending" | "placed" | "shipped" | "failed";
export type ProductStatusDefault = "DRAFT" | "ACTIVE";

/** One card in the import list (summary of an ImportedProduct). */
export interface ImportListItem {
  id: string;
  source: SourceName;
  sourceId: string;
  sourceUrl: string;
  title: string;
  /** First product image, or null. */
  image: string | null;
  imageCount: number;
  variantCount: number;
  currency: string;
  costMin: number;
  costMax: number;
  priceMin: number;
  priceMax: number;
  status: ImportStatus;
  shopifyProductId: string | null;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/** Full ImportedProduct with parsed JSON columns, for the editor. */
export interface EditableProduct {
  id: string;
  source: SourceName;
  sourceId: string;
  sourceUrl: string;
  title: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  /** Parsed from the comma-separated `tags` column. */
  tags: string[];
  currency: string;
  images: string[];
  options: ProductOption[];
  variants: ImportVariant[];
  status: ImportStatus;
  shopifyProductId: string | null;
  lastSyncedAt: ISODate | null;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/** A product that has been pushed to Shopify. */
export interface PushedProduct {
  id: string;
  source: SourceName;
  sourceUrl: string;
  title: string;
  image: string | null;
  variantCount: number;
  currency: string;
  costMin: number;
  priceMin: number;
  priceMax: number;
  /** gid://shopify/Product/... */
  shopifyProductId: string;
  /** Admin URL to open the product in Shopify. */
  shopifyAdminUrl: string;
  shopifyStatus: "ACTIVE" | "DRAFT" | "ARCHIVED";
  totalStock: number | null;
  lastSyncedAt: ISODate | null;
  /** True when the supplier cost changed since the last push. */
  costChanged: boolean;
  updatedAt: ISODate;
}

/** SupplierOrder with parsed JSON columns. */
export interface SupplierOrderView {
  id: string;
  shopifyOrderId: string;
  orderName: string;
  customerName: string;
  shipping: ShippingAddress;
  lines: SupplierOrderLine[];
  status: OrderStatus;
  /** Parsed from the comma-separated column. */
  supplierOrderIds: string[];
  trackingNumber: string | null;
  trackingCompany: string | null;
  error: string | null;
  /** Sum of line cost * quantity, in `currency`. */
  totalCost: number;
  /** What the customer paid for these lines. */
  totalRevenue: number;
  currency: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface PricingRulesView {
  priceMultiplier: number;
  priceFixedAdd: number;
  /** 0 disables compare-at prices. */
  compareAtMultiplier: number;
  /** -1 disables rounding; otherwise the cents every price ends in. */
  roundToCents: number;
}

/** ShopSettings as shown on the settings page (tokens never sent to the client). */
export interface SettingsData {
  shop: string;
  pricing: PricingRulesView;
  defaultProductStatus: ProductStatusDefault;
  defaultVendor: string;
  shipToCountry: string;
  targetCurrency: string;
  aliexpress: {
    connected: boolean;
    account: string | null;
    expiresAt: ISODate | null;
    /** Where the "Connect AliExpress" button goes. */
    connectUrl: string;
  };
  /** Token the browser extension uses to post products to this shop. */
  extensionToken: string;
  /** Endpoint the browser extension posts to. */
  extensionEndpoint: string;
  updatedAt: ISODate;
}

export type ActivityKind = "import" | "push" | "order" | "placed" | "shipped" | "sync" | "error";

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  at: ISODate;
  source?: SourceName;
  href?: string;
}

export interface SetupStep {
  id: string;
  title: string;
  body: string;
  done: boolean;
  href: string;
  cta: string;
}

export interface DashboardStats {
  importedCount: number;
  pushedCount: number;
  pendingOrders: number;
  /** Revenue from supplier-fulfilled orders, last 30 days. */
  revenue30d: number;
  /** Revenue minus supplier cost, last 30 days. */
  profit30d: number;
  /** Ratio, e.g. 0.58. */
  margin: number;
  currency: string;
  /** Change vs. previous 30 days, as ratios. */
  deltas: {
    revenue30d: number;
    profit30d: number;
    margin: number;
    pushedCount: number;
  };
}

export interface DashboardData {
  shopName: string;
  stats: DashboardStats;
  /** Daily revenue, oldest first, last 14 days. */
  revenueSeries: Array<{ date: ISODate; revenue: number; orders: number }>;
  recentActivity: ActivityItem[];
  setup: SetupStep[];
  recentImports: ImportListItem[];
  ordersByStatus: Record<OrderStatus, number>;
}
