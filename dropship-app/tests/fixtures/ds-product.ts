// Realistic `result` of aliexpress.ds.product.get (shapes and quirks as the
// DS API returns them: list wrappers, numbers as strings, protocol-relative
// image URLs, custom value labels).

export const DS_PRODUCT_ID = "1005006123456789";
export const DS_PRODUCT_URL = `https://www.aliexpress.com/item/${DS_PRODUCT_ID}.html`;

const sku = (
  skuId: string,
  attr: string,
  color: { id: string; value: string; label?: string; image?: string },
  size: { id: string; value: string },
  price: string,
  sale: string,
  stock: string,
) => ({
  sku_id: skuId,
  id: attr,
  sku_attr: attr,
  sku_price: price,
  offer_sale_price: sale,
  offer_bulk_sale_price: sale,
  sku_available_stock: stock,
  currency_code: "USD",
  ae_sku_property_dtos: {
    ae_sku_property_d_t_o: [
      {
        sku_property_id: 14,
        sku_property_name: "Color",
        property_value_id: Number(color.id),
        sku_property_value: color.value,
        property_value_definition_name: color.label,
        sku_image: color.image,
      },
      {
        sku_property_id: 5,
        sku_property_name: "Size",
        property_value_id: Number(size.id),
        sku_property_value: size.value,
      },
    ],
  },
});

export const dsProductResult = {
  ae_item_base_info_dto: {
    product_id: Number(DS_PRODUCT_ID),
    subject: "Men's Lightweight Windbreaker Jacket Hooded Waterproof Outdoor Coat",
    detail: "<div><p>Breathable shell with a packable hood.</p></div>",
    mobile_detail: "<p>mobile</p>",
    currency_code: "USD",
    product_status_type: "onSelling",
  },
  ae_multimedia_info_dto: {
    image_urls:
      "//ae01.alicdn.com/kf/S1a2b3c4d5e6f.jpg; https://ae01.alicdn.com/kf/S7a8b9c0d1e2f.jpg;;//ae01.alicdn.com/kf/S3c4d5e6f7a8b.jpg",
  },
  ae_store_info: {
    store_id: 1102345678,
    store_name: "Northpeak Outdoor Official Store",
    store_country_code: "CN",
  },
  ae_item_sku_info_dtos: {
    ae_item_sku_info_d_t_o: [
      sku(
        "12000037145872311",
        "14:193#Navy;5:100014064",
        { id: "193", value: "blue", label: "Navy", image: "https://ae01.alicdn.com/kf/Snavy.jpg" },
        { id: "100014064", value: "M" },
        "38.00",
        "24.70",
        "412",
      ),
      sku(
        "12000037145872312",
        "14:193#Navy;5:361386",
        { id: "193", value: "blue", label: "Navy", image: "https://ae01.alicdn.com/kf/Snavy.jpg" },
        { id: "361386", value: "L" },
        "38.00",
        "24.70",
        "0",
      ),
      sku(
        "12000037145872313",
        "14:173;5:100014064",
        { id: "173", value: "Black", image: "https://ae01.alicdn.com/kf/Sblack.jpg" },
        { id: "100014064", value: "M" },
        "39.50",
        "",
        "88",
      ),
    ],
  },
};
