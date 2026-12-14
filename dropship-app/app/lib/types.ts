// Shared shapes used by every supplier adapter, the import list and the push
// to Shopify. Adapters turn supplier-specific data into NormalizedProduct.

export type SourceName = "aliexpress" | "alibaba" | "temu" | "other";

export interface ProductOption {
  name: string;
  values: string[];
}

export interface ImportVariant {
  /** Supplier SKU id (AliExpress sku_id, etc.). Used when placing orders. */
  sourceSkuId: string;
  /** Supplier SKU attribute string (AliExpress "14:200006152#Red;5:100014064"). */
  sourceSkuAttr?: string;
  /** Option values in the same order as product options. */
  optionValues: string[];
  /** What you pay the supplier, in the product currency. */
  cost: number;
  /** What the customer pays. Filled from pricing rules, editable. */
  price: number;
  compareAtPrice?: number | null;
  stock?: number | null;
  image?: string | null;
  sku?: string;
  /** Merchant can untick variants they don't want to sell. */
  enabled: boolean;
}

export interface NormalizedProduct {
  source: SourceName;
  sourceId: string;
  sourceUrl: string;
  title: string;
  descriptionHtml: string;
  currency: string;
  images: string[];
  options: ProductOption[];
  variants: ImportVariant[];
  vendor?: string;
}

/** One line of a Shopify order mapped back to its supplier product. */
export interface SupplierOrderLine {
  shopifyLineItemId: string;
  title: string;
  variantTitle: string;
  quantity: number;
  source: SourceName;
  sourceUrl: string;
  sourceId: string;
  sourceSkuId: string;
  sourceSkuAttr?: string;
  cost: number;
}

export interface ShippingAddress {
  name: string;
  address1: string;
  address2?: string;
  city: string;
  province?: string;
  provinceCode?: string;
  zip: string;
  country: string;
  countryCode: string;
  phone?: string;
}
