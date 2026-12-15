# DropFlow: Shopify App Store listing kit

Everything needed to fill in the Shopify Partner Dashboard listing form, plus
the brand files. Copy is written in the product voice from `docs/DESIGN.md`:
calm, precise, sentence case, no exclamation marks.

Character limits below are the ones the listing form enforced when this kit
was written. Check them against the live form before submitting; counts in
brackets are for the text as written here.

---

## Assets

| Asset | File | Notes |
|---|---|---|
| App icon (upload this) | `public/brand/icon-square-1200.png` | 1200 x 1200, full-bleed square. Shopify rounds the corners itself, so the upload must not be pre-rounded. |
| App icon (rounded) | `public/brand/icon-1200.png`, `public/brand/icon.svg` | Transparent corners. For the landing page, decks, docs and social. |
| Mark | `public/brand/mark.svg` | Glyph only, in the brand gradient (#3634D1 to #8B3DFF to #FF7A5C), for light surfaces. |
| Wordmark | `public/brand/wordmark.svg` | "DropFlow" outlined from Inter Display SemiBold (SIL OFL 1.1), ink `#1D1D1F`. Swap the fill to `#F5F5F7` on dark surfaces. |
| Lockup | `public/brand/lockup.svg` | Mark + wordmark, horizontal. |
| Feature image 1 | `docs/listing/feature-1600x900-1-import.png` | Import from AliExpress, Alibaba and Temu. |
| Feature image 2 | `docs/listing/feature-1600x900-2-pricing.png` | Pricing rules and per-variant profit. |
| Feature image 3 | `docs/listing/feature-1600x900-3-orders.png` | Supplier orders and tracking. |
| Feature image 4 | `docs/listing/feature-1600x900-4-sync.png` | Supplier sync and analytics. |

The feature images are HTML pages in `docs/listing/src/` (shared styles in
`listing.css`, window chrome and icons in `shared.js`) using the `--df-`
tokens and the background art in `public/art/`. To re-render after a copy or
design change:

```sh
node docs/listing/src/render.cjs            # icons + all feature images
node docs/listing/src/render.cjs feature-2  # one image
```

**The icon.** A geometric drop (that also reads as a "D") carried by three
layered streams: three supplier sources flowing into one store. The brand
gradient (indigo #3634D1 to violet #8B3DFF to coral #FF7A5C, 120 degrees) with
a soft white highlight, white glyph layers with a deep indigo shadow. Matches
the in-app brand mark (`.df-brand__mark`). The feature images use the app's
neutral canvas (#FFFFFF / #F5F5F7, ink #1D1D1F) with blue #0071E3 as the only
action colour. Keep clear space
around the mark of at least one stream band (about 7% of its width); don't
recolour the bands, rotate the glyph or add effects.

**Suggested screenshot alt text** (the form asks for it):

1. "DropFlow import list with a pasted AliExpress link and imported products from AliExpress, Alibaba and Temu."
2. "DropFlow product editor showing a pricing rule and the price, compare-at price and profit of each variant."
3. "DropFlow supplier orders with an AliExpress order placed and tracking sent back to Shopify."
4. "DropFlow analytics with revenue and profit for 30 days and recent supplier price and stock changes."

---

## App name

**DropFlow** [8 / 30]

Alternative if the name is taken in the App Store: **DropFlow: Dropship Importer** [27 / 30].
Don't add keywords such as "AliExpress" to the name itself; Shopify rejects
names that use another brand's trademark as a keyword.

## App card subtitle (tagline, 62 max)

**Import from AliExpress, Alibaba and Temu. Fulfil in a click.** [60 / 62]

Shorter alternatives:

- "Import supplier products, price them right, fulfil orders." [58]
- "Dropship from AliExpress, Alibaba and Temu, calmly." [51]

## App introduction (100 max)

> Import products from AliExpress, Alibaba and Temu, price them with your rules, fulfil orders fast. [98 / 100]

## App details (500 max)

> DropFlow turns a supplier link into a Shopify product in seconds: title, images, every variant and its real cost. Your pricing rules set each price, with clean endings and compare-at prices, and show the profit before you push.
>
> When an order comes in, DropFlow matches it to the right supplier variant. Place it on AliExpress in one click and tracking goes back to your customer. On Scale, supplier prices and stock are checked for you, so a cost change never eats your margin. [490 / 500]

## Feature list (up to 80 characters each)

1. Import from AliExpress, Alibaba and Temu with one link, or in bulk from a CSV [77]
2. Pricing rules with multipliers, price endings and compare-at prices [67]
3. Place AliExpress orders in one click and send tracking back to Shopify [70]
4. Automatic supplier price and stock sync keeps your margin and stock right [73]
5. AI product titles and descriptions, written for your store [58]

## Detailed description (for the landing page and long-form listing copy)

**Dropshipping without the busywork.**
DropFlow is a calm, fast workspace for dropshipping inside Shopify admin. It
brings products in from AliExpress, Alibaba and Temu, helps you price them
with confidence, and takes care of the order paperwork once customers buy.

**Import in one paste.** Paste a product link and DropFlow fetches the title,
description, images, options, every variant and its supplier cost. Products
land in your import list, where you edit them before anything reaches your
store. Have a list of links or a spreadsheet? Bulk import takes a CSV or
pasted links and works through them for you. The free DropFlow browser
extension imports from the product page you're looking at.

**Prices you can trust.** Set a pricing rule once: a multiplier, a fixed
amount on top, the cents every price ends in and an optional compare-at
multiplier. DropFlow prices each variant from its own cost and shows the
profit per variant, so you know your margin before you push. Any price can
still be edited by hand.

**Better product pages.** On Pro and Scale, DropFlow can rewrite noisy
supplier titles and descriptions into clean, readable copy with SEO fields
and tags. You review every change before it's saved.

**Push to Shopify.** One click creates the product in your store with its
images, options, variants, prices and SKUs. DropFlow remembers which supplier
variant each Shopify variant came from.

**Orders, handled.** When a customer orders a DropFlow product, the order
appears in DropFlow with each line matched to its supplier variant. On Pro and
Scale, connect your AliExpress account and place the supplier order in one
click with your customer's shipping address filled in. When tracking arrives,
DropFlow adds it to the Shopify order as a fulfilment, so Shopify sends your
customer the shipping update. Alibaba and Temu orders are prepared for you to
place on the supplier's site.

**Margins that hold.** On Scale, DropFlow checks supplier prices and stock for
the products you've pushed. When a cost moves, it reprices the affected
variants with your rules. When a variant sells out at the supplier, it stops
selling in your store, and comes back when stock returns.

**See what you earn.** Analytics shows revenue, supplier cost, profit and
margin by day for orders that contain DropFlow products.

**Find what to sell next.** Discover lets you search AliExpress, compare
estimated margin with your own pricing rules, and add products to your import
list in one click.

---

## Pricing

Matches `app/lib/billing.ts` (Shopify Billing, USD). Paid plans can be billed
monthly or yearly; yearly costs ten monthly payments (two months free).

| Plan | Price | Imports | AI rewrites | Includes |
|---|---|---|---|---|
| **Starter** | Free | 100 a month | None | AliExpress, Alibaba and Temu import; pricing rules; push to Shopify; manual order fulfilment with tracking |
| **Pro** (recommended) | $9.99 / month, or $99.90 / year | 500 a month | 50 a month | Everything in Starter, plus auto-order on AliExpress and AI product titles and descriptions |
| **Scale** | $18.99 / month, or $189.90 / year | Unlimited | 100 a month | Everything in Pro, plus automatic price and stock sync and priority support |

An AI rewrite is one generated rewrite or translation in the product editor;
the allowance resets on the first of each month (UTC).

Listing form entries:

- **Starter**: Free. "100 imports a month. Import from AliExpress, Alibaba and Temu, pricing rules, push to Shopify, manual order fulfilment."
- **Pro**: $9.99 / month (yearly: $99.90). "500 imports a month. Auto-order on AliExpress. AI product titles and descriptions, 50 AI rewrites a month. Everything in Starter."
- **Scale**: $18.99 / month (yearly: $189.90). "Unlimited imports. Automatic price and stock sync. Priority support. 100 AI rewrites a month. Everything in Pro."

No free trial is configured in `billing.ts` today. If one is added, state
the number of days on each paid plan in the form; don't mention a trial
until it exists. All charges are billed through Shopify, in USD.

---

## FAQ

**Which suppliers does DropFlow support?**
AliExpress, Alibaba and Temu. Paste a product link from any of them, or use
the browser extension on the product page. AliExpress connects through its
official dropshipping API, which gives the most complete variant, cost and
stock data and allows placing orders from DropFlow.

**Do I need an AliExpress account?**
Not to import. To place AliExpress orders from DropFlow (Pro and Scale), you
connect your own AliExpress account in Settings. Orders are placed and paid
in that account, at the supplier's prices.

**How are my prices calculated?**
Price = supplier cost x your multiplier + your fixed amount, then rounded up
to your chosen ending (for example .99). The compare-at price, if you turn it
on, is the price x your compare-at multiplier, with the same ending. You can
override any price by hand.

**What happens when a supplier changes a price or runs out of stock?**
On Scale, DropFlow checks your pushed products regularly. A cost change
reprices the affected variants with your rules; a sold-out variant stops
selling in your store until it's back in stock. On Starter and Pro, prices
and stock change only when you edit them.

**Does DropFlow pay the supplier for me?**
No. Orders are placed in your own AliExpress account and paid with your
payment method there. DropFlow never stores card details.

**How does my customer get tracking?**
When the supplier ships, DropFlow adds the tracking number and carrier to the
Shopify order as a fulfilment. Shopify then sends your customer its standard
shipping confirmation.

**What counts as an import?**
Each product added to your import list, whether by link, bulk import, the
extension or Discover. Editing, pushing or syncing a product doesn't use
another import. The allowance resets on the first day of each calendar month (UTC).

**Can I change or cancel my plan?**
Yes, at any time from the Plans page in DropFlow. Changes are handled by
Shopify Billing and appear on your Shopify invoice. Uninstalling DropFlow
cancels any paid plan.

**What happens to my products if I uninstall?**
Products you pushed stay in your Shopify store; they're ordinary Shopify
products. DropFlow's own data (import list, settings, supplier orders) is
deleted as described in the privacy policy.

**Does the AI copywriter change my products automatically?**
No. It suggests a title, description, SEO fields and tags; nothing is saved
until you apply it. Only the product's text is sent for rewriting, never
customer data.

---

## Privacy policy

Published at **`<APP_URL>/privacy`** (source: `app/routes/privacy.tsx`;
`<APP_URL>` is the app's public URL, `SHOPIFY_APP_URL`). Effective
December 15, 2026. It covers, from what the code actually stores:

- Merchant data: shop domain and Shopify access token (Session table),
  settings and pricing rules, imported product data, AliExpress OAuth tokens,
  the extension token, AI usage counts. Plan status comes from Shopify
  Billing; no card data is ever seen.
- Customer data (protected customer data, orders with DropFlow products only):
  order name, customer name, shipping address and phone, line items, tracking.
  Used only to place the supplier order and fulfil it.
- Sharing: Shopify, Render (hosting and database, United States), AliExpress
  (orders the merchant places), Anthropic (product title, options and
  description text, only when the merchant asks for an AI rewrite).
- Deletion: `app/uninstalled` deletes sessions and AliExpress tokens and
  revokes the extension token at once; `shop/redact` (48 hours after
  uninstall) deletes everything else; `customers/redact` deletes that
  customer's supplier orders; `customers/data_request` is acknowledged and
  logged.
- No selling of data, no advertising or analytics tracking.
- Rights requests (GDPR, CCPA) by email to supportdropflow@proton.me or
  through Shopify's customer data request flow.

Terms of service are published at **`<APP_URL>/terms`**
(`app/routes/terms.tsx`). Plan prices and limits on both pages are read from
`PLANS` in `app/lib/billing.ts`.

---

## Support

| Field | Value |
|---|---|
| Support email | supportdropflow@proton.me |
| Support URL (help centre and FAQ) | `<APP_URL>/support` |
| Response time | Within 2 business days |
| Privacy policy URL | `<APP_URL>/privacy` |
| Terms of service URL | `<APP_URL>/terms` |
| Developer name shown on listing | DropFlow (United States) |
| Developer website | `<APP_URL>` |
| Demo store URL | [owner: a development store with DropFlow installed, and its password] |
| Screencast URL (for review) | [owner: unlisted video walking through install, import, push, order, uninstall] |
| Test credentials for reviewers | [owner: AliExpress test account, or note that import by link works without one] |

The support email, response time and legal links are defined once in
`app/config/legal.ts` and shown on the landing page footer, the Settings page
footer and the three public pages.

---

## Access scopes and justification

Shopify reviewers ask why each scope is needed. Request only these.

| Scope | Why DropFlow needs it |
|---|---|
| `read_products`, `write_products` | Create and update the products merchants import (`productSet`), save supplier mapping as metafields (`metafieldsSet`), read product state for sync, and set sold-out variants to stop selling. |
| `read_inventory`, `write_inventory` | Set inventory tracking and the out-of-stock policy on variants (`inventoryItem`, `inventoryPolicy`) so sold-out supplier variants can't be oversold. |
| `read_orders` | Receive the `orders/create` webhook and read orders that contain DropFlow products, so lines can be matched to supplier variants and shown in Orders and Analytics. |
| `read_merchant_managed_fulfillment_orders`, `write_merchant_managed_fulfillment_orders` | Read the fulfilment orders of an order and create a fulfilment with the supplier's tracking number (`fulfillmentOrders`, `fulfillmentCreate`), which triggers Shopify's shipping notification to the customer. |

**Protected customer data.** DropFlow reads the customer's name, shipping
address and phone number on orders containing its products, only to place the
supplier order and add tracking. Request protected customer data access
(Level 2: name, address, phone) in the Partner Dashboard and describe this
use. Email is not needed.

**Not requested:** customer read/write, themes, script tags, analytics,
marketing scopes, or `read_all_orders` (orders older than 60 days are never
needed).
