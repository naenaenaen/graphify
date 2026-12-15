# DropFlow trust & delivery (theme app extension)

Two app blocks that merchants can add to product pages in any Online Store 2.0
theme. They need no app proxy, no API scopes and no network calls: everything
renders from block settings and product metafields.

| Block | What it shows |
|---|---|
| **Delivery estimate** | "Arrives Dec 18 – Dec 29" with a truck icon. Range = processing days + shipping days from the block settings, optionally counted in business days (weekends skipped). |
| **Trust badges** | Up to three badges: Secure checkout, Free returns, Tracked shipping. Each can be hidden and has editable title and text. Icons are inline SVG. |

## Files

```
extensions/dropflow-trust/
  shopify.extension.toml        type = "theme"
  blocks/delivery-estimate.liquid
  blocks/trust-badges.liquid
  assets/dropflow-trust.css     shared by both blocks, scoped under .dft
  assets/dropflow-trust.js      delivery estimate only, under 3 KB, loaded deferred once per page
  locales/en.default.json       storefront strings
```

## How the delivery estimate is calculated

1. `min = processing_min + shipping_min`, `max = processing_max + shipping_max`
   (a maximum below its minimum is raised to the minimum).
2. If the product has the metafield `dropflow.delivery_min_days` and/or
   `dropflow.delivery_max_days` (whole number, 0 to 180, total days with
   processing included), that value replaces the computed one. Use type
   "Integer" (`number_integer`); numeric single-line text also works.
   Invalid values are ignored and the block settings are used.
3. Liquid renders the range with the shop's clock and timezone, so the
   block is correct without JavaScript.
4. `dropflow-trust.js` (deferred) recomputes from the shopper's local date,
   because product pages are cached, and formats the dates with
   `Intl.DateTimeFormat` in the storefront language (`<html lang>`). With
   "Count business days only" on, Saturdays and Sundays are skipped.
   It also re-runs on `shopify:section:load` in the theme editor.

Public holidays are not excluded.

### Setting the metafields

In Shopify admin: Settings > Custom data > Products > Add definition.

- Namespace and key: `dropflow.delivery_min_days`, type Integer, minimum 0.
- Namespace and key: `dropflow.delivery_max_days`, type Integer, minimum 0.

Values can then be edited per product at the bottom of the product page, or
written by the app (for example from the AliExpress freight quote) with
`metafieldsSet`, which needs only the `write_products` scope the app already has.

## Deploy

From the app root (`dropship-app/`):

```sh
npm run dev       # local preview: the CLI serves the extension to your dev store
npm run deploy    # same as: shopify app deploy
```

`shopify app deploy` bundles every folder under `extensions/` (the CLI's
default `extension_directories`), creates a new app version and releases it.
The first deploy registers the extension and gives it a UID in
`shopify.extension.toml`; commit that change.

Checks before deploying:

- `shopify app deploy` validates block schemas and fails on invalid Liquid.
  Optional: run `shopify theme check --path extensions/dropflow-trust`.
- Theme app extension limits: total size under 10 MB, Liquid under 100 KB,
  each block's schema settings valid for its type. This extension is well
  inside them.

## Adding the blocks (merchant steps)

1. Online Store > Themes > **Customize** on the live theme.
2. Open a product template (top selector > Products > Default product).
3. In the **Product information** section click **Add block**, open the
   **Apps** tab and pick **Delivery estimate** or **Trust badges**
   (listed under DropFlow trust & delivery).
4. Drag the block below the price or the Buy buttons.
5. Adjust the settings in the right panel and **Save**.

Both blocks are limited to product templates. Themes that are not Online
Store 2.0 (no app block support in the product section) cannot show them;
the merchant would need to update to a 2.0 theme.

## Styling

The CSS inherits the theme's font and text colour and derives borders and
tints from `currentColor` with `color-mix`, so the blocks follow the colour
scheme of whatever section they sit in, light or dark. Optional "Icon accent
color" settings tint the icons. A "Plain" style removes the card surface.
Motion is limited to an opacity settle and is turned off under
`prefers-reduced-motion`.
