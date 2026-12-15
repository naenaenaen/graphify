# DropFlow

DropFlow is an embedded Shopify app for dropshipping. Merchants import products
from AliExpress, Alibaba and Temu, edit them, price them with rules, push them to
their store, and fulfil the orders that come in.

It runs inside the Shopify admin, is built on React Router v7 with
`@shopify/shopify-app-react-router`, and talks to the Shopify Admin GraphQL API
(version `2026-10`). The interface is DropFlow's own design system (see
[`docs/DESIGN.md`](docs/DESIGN.md)), not Polaris page components.

---

## Features

- **Import from a link.** Paste an AliExpress, Alibaba or Temu product URL. The
  supplier and product id are detected from the URL (`app/lib/sources/detect.ts`).
- **Browser extension.** One click on the product page you are viewing sends it
  to your import list, including options, variants, prices and images.
- **Bulk import.** Paste a list of links or upload a CSV of up to 500 rows.
- **Product discovery.** Search the AliExpress dropshipping catalogue and its
  bestseller feeds without leaving the app.
- **Product editor.** Title, description, images, tags, options and variants.
  Untick the variants you don't want to sell. Optional AI copywriting (Claude)
  rewrites or translates supplier listings.
- **Pricing rules.** Multiplier, fixed add-on, compare-at multiplier and a price
  ending such as `.99`. Profit per variant is shown before you push.
- **Push to Shopify.** One `productSet` call creates or updates the product, its
  options, variants, images and cost per item. The supplier source is stored in
  `dropflow.*` metafields.
- **Orders.** The `orders/create` webhook maps each line item back to its
  supplier SKU. AliExpress orders can be placed through the official API. Tracking
  numbers are sent back to Shopify as fulfillments, and the customer is notified.
- **Supplier sync.** A scheduled job re-checks supplier prices and stock. It
  reprices variants whose cost moved and stops overselling of sold-out variants.
- **Shipping estimates.** AliExpress freight options for a product and a
  destination country.
- **Analytics.** Revenue, profit and supplier price changes.
- **Plans.** Starter (free), Pro and Scale through Shopify Billing.
- **Theme app extension.** Delivery estimate and trust badge blocks for product
  pages (`extensions/dropflow-trust`).

---

## Architecture

```mermaid
flowchart LR
  subgraph Merchant
    Admin["Shopify admin<br/>(embedded DropFlow UI)"]
    Ext["DropFlow browser extension<br/>(extension-browser/)"]
  end

  subgraph App["DropFlow app (React Router v7, Node)"]
    Routes["Routes<br/>app/routes/*"]
    Views["Presentational views<br/>app/components/views/*View.tsx"]
    Lib["Backend library<br/>app/lib/*"]
    DB[("Prisma<br/>PostgreSQL")]
    Jobs["POST /jobs/sync<br/>(cron, CRON_SECRET)"]
  end

  subgraph Suppliers
    AE["AliExpress Open Platform<br/>DS API"]
    Pages["Alibaba / Temu / other<br/>product pages"]
  end

  Shopify["Shopify Admin GraphQL API 2026-10<br/>+ webhooks"]
  Claude["Claude API<br/>(optional AI copy)"]

  Admin --> Routes
  Routes --> Views
  Routes --> Lib
  Ext -- "Bearer dfx_ token<br/>/api/extension/import" --> Routes
  Ext -. reads open page .-> Pages
  Lib --> DB
  Lib -- "signed requests<br/>(product, order, freight, search)" --> AE
  Lib -. "best-effort JSON-LD fetch" .-> Pages
  Lib -- "productSet, fulfillmentCreate" --> Shopify
  Shopify -- "orders/create, app/uninstalled,<br/>compliance webhooks" --> Routes
  Jobs --> Lib
  Lib --> Claude
```

**Where things are**

| Path | What it holds |
|---|---|
| `app/routes/` | Loaders, actions and webhooks. Each page route renders a view. |
| `app/components/views/` | Pure presentational page components (props in, JSX out). |
| `app/components/ui/` | The design system (AppShell, GlassCard, Button, Stat, ...). |
| `app/lib/pricing.ts` | Pricing rules: `sellingPrice`, `compareAtPrice`, `applyEnding`. |
| `app/lib/sources/` | Supplier adapters: URL detection, AliExpress DS client, page parser. |
| `app/lib/importer.server.ts` | Fetch a URL with the best available source and save it to the import list. |
| `app/lib/shopify-push.server.ts` | Build the `productSet` input and push to Shopify. |
| `app/lib/orders.server.ts` | Map orders to supplier SKUs, record them, fulfil with tracking. |
| `app/lib/sync.server.ts` | Supplier price and stock sync. |
| `prisma/schema.prisma` | `Session`, `ShopSettings`, `ImportedProduct`, `SupplierOrder`, `AiUsage` (monthly AI rewrite count). |
| `extension-browser/` | Chrome / Edge / Firefox (MV3) extension. |
| `extensions/dropflow-trust/` | Theme app extension. |
| `tests/` | Vitest unit tests for the backend library. |

Every database query is scoped by `shop`.

---

## Supplier support

| | AliExpress | Alibaba.com | Temu |
|---|---|---|---|
| Import from a pasted link | Yes, through the official DS API (`aliexpress.ds.product.get`). Without API keys it falls back to reading the public page. | Best effort. The server reads schema.org / Open Graph data, which Alibaba often blocks. | Best effort, often blocked. |
| Import with the browser extension | Yes | Yes (recommended) | Yes (recommended) |
| Options, variants and SKU images | Yes | Yes with the extension | Yes with the extension |
| Place supplier orders | **Automatic**, through `aliexpress.ds.order.create` from the merchant's connected AliExpress account. Payment is completed by the merchant on AliExpress. | **Manual.** DropFlow shows the supplier link, SKU and shipping address to copy. | **Manual**, as for Alibaba. |
| Tracking back to Shopify | Read from the AliExpress order, or entered by hand | Entered by hand | Entered by hand |
| Price and stock sync | Yes (DS API) | Re-import with the extension | Re-import with the extension |
| Product search / discovery | Yes (DS API search and feeds) | No | No |

**Please note:**

- Only AliExpress offers a public dropshipping API. Alibaba.com and Temu do not.
  For them, DropFlow only reads the page the merchant has open in their own
  browser. It does not run crawlers, rotate proxies, or get around bot
  protection.
- Orders with Alibaba and Temu suppliers are placed by the merchant. DropFlow
  never logs in to those accounts or checks out on the merchant's behalf.
- Merchants are responsible for following each marketplace's terms of use and
  their suppliers' terms, including rules on product images and descriptions.
  They also need the rights to resell and to use the content they import.
- Supplier prices come in the supplier's currency. Pricing rules do not convert
  currencies, so set the AliExpress target currency to your store currency.

---

## Setup

### Prerequisites

- Node.js 22.12 or later
- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli) and a
  [Shopify Partner account](https://partners.shopify.com) with a development store
- Optional: an [AliExpress Open Platform](https://openservice.aliexpress.com)
  developer account, for the API import and automatic orders
- Optional: an Anthropic API key, for AI copywriting

### 1. Create the Shopify app

1. In the Partner Dashboard, go to **Apps > Create app > Create app manually**
   and name it DropFlow. You can also let the CLI create it in step 3.
2. Install the dependencies:

   ```sh
   npm install
   ```

3. Link the local config to your app. This fills `client_id` in `shopify.app.toml`:

   ```sh
   npm run config:link
   ```

4. Create the database. DropFlow uses PostgreSQL everywhere, so local dev
   needs one too. The quickest option is Docker:

   ```sh
   docker run -d --name dropflow-pg -p 5432:5432 \
     -e POSTGRES_PASSWORD=dropflow -e POSTGRES_DB=dropflow postgres:16
   ```

   (Or use a local Postgres install, or a free hosted database such as Neon or
   Supabase.) Put the URL in `.env`, then apply the migrations:

   ```sh
   echo 'DATABASE_URL=postgresql://postgres:dropflow@localhost:5432/dropflow' >> .env
   npm run setup        # prisma generate && prisma migrate deploy
   ```

   After changing `prisma/schema.prisma`, run `npx prisma migrate dev --name <change>`.

5. Start the app. The CLI opens a tunnel, sets the app URL and redirect URLs,
   registers the webhooks in `shopify.app.toml`, and lets you install the app on
   your development store:

   ```sh
   npm run dev          # shopify app dev
   ```

The scopes are in `shopify.app.toml` (`write_products`, `read_orders`,
`read_merchant_managed_fulfillment_orders`,
`write_merchant_managed_fulfillment_orders`). Run `shopify app deploy` after
you change them.

### 2. Environment variables

Copy `.env.example` to `.env`. `shopify app dev` sets the Shopify values for
you. When you deploy, set them yourself.

| Variable | Required | Purpose |
|---|---|---|
| `SHOPIFY_API_KEY` | yes | Client ID from the Partner Dashboard |
| `SHOPIFY_API_SECRET` | yes | Client secret. Also signs the AliExpress OAuth `state`. |
| `SHOPIFY_APP_URL` | yes | Public HTTPS URL of the app, with no trailing slash |
| `SCOPES` | yes | Must match `[access_scopes]` in `shopify.app.toml` |
| `DATABASE_URL` | yes | PostgreSQL connection string, e.g. `postgresql://user:password@host:5432/dropflow` |
| `SHOPIFY_APP_HANDLE` | no | App handle for admin links (defaults to the API key) |
| `SHOP_CUSTOM_DOMAIN` | no | Extra shop domain to accept besides `*.myshopify.com` |
| `ALIEXPRESS_APP_KEY` | for AliExpress API | App key of your AliExpress Open Platform app |
| `ALIEXPRESS_APP_SECRET` | for AliExpress API | App secret of that app |
| `ALIEXPRESS_GATEWAY` | no | API gateway. Default `https://api-sg.aliexpress.com` |
| `ANTHROPIC_API_KEY` | for AI copy | Enables AI rewriting and translation in the editor |
| `ANTHROPIC_MODEL` | no | Model id for AI copy |
| `CRON_SECRET` | for sync job | Bearer secret for `POST /jobs/sync`. The endpoint returns 404 when this is unset. |
| `DROPFLOW_SYNC_UNPUBLISH_SOLD_OUT` | no | `true` moves fully sold-out products to draft during sync |
| `NODE_ENV` | in production | `production` makes plan charges real. Anything else creates Shopify test charges, which are never billed. |

Plans and billing need no extra variables. The paid plans (Pro and Scale,
monthly and annual) are defined in `app/lib/billing.ts` and passed to
`shopifyApp({ billing })` in `app/shopify.server.ts`; Shopify Billing only
charges public (App Store) apps, so use a development store while testing.
`app/lib/plan.server.ts` reads the shop's plan and enforces it: the Starter
import allowance (import page, dashboard quick import, onboarding, Discover,
Bulk and the browser extension, which gets HTTP 402), AI copy (Pro) and its
monthly AI rewrite allowance (counted in the `AiUsage` table; HTTP 402 with
`code: "ai_quota"` when used up), AliExpress
auto-ordering (Pro) and the scheduled `/jobs/sync` run (Scale only). If the plan
can't be read, the shop is treated as Starter.

### 3. AliExpress Open Platform (optional, recommended)

1. Register at <https://openservice.aliexpress.com> as a developer and create an
   app of the **Dropshipping** category.
2. Request the **AliExpress-dropship** API permission group for the app (the
   `aliexpress.ds.*` methods: product get, order create, order get, freight
   query, text search, recommend feed). Approval is manual and can take a few
   business days.
3. Set the app's **callback URL** to:

   ```
   https://<your SHOPIFY_APP_URL host>/auth/aliexpress/callback
   ```

   It has to match `SHOPIFY_APP_URL` exactly. With `shopify app dev` the tunnel
   URL changes between runs unless you use a fixed tunnel, so update the
   callback or set a stable `--tunnel-url`.
4. Put the app key and secret in `ALIEXPRESS_APP_KEY` / `ALIEXPRESS_APP_SECRET`.
5. Each merchant then opens **Settings > AliExpress > Connect AliExpress** in DropFlow and
   signs in with their own AliExpress buyer account. Tokens are stored per shop
   and refreshed automatically.

Requests use the IOP signature: parameters sorted by name, joined as
`name+value`, prefixed with the API path for system APIs (`/auth/token/create`),
then HMAC-SHA256 with the app secret (`signParams` in
`app/lib/sources/aliexpress.server.ts`, covered by `tests/aliexpress.test.ts`).

Without AliExpress keys, DropFlow still works. AliExpress links import from the
public page or the extension, and AliExpress orders are placed by hand like
Alibaba and Temu orders.

### 4. Browser extension

The extension lives in `extension-browser/` (Manifest V3, Chrome 111+, Edge,
and other Chromium browsers).

1. Open `chrome://extensions`, turn on **Developer mode** and click
   **Load unpacked**. Then select the `extension-browser/` folder.
2. In DropFlow, open **Settings > Browser extension** and copy the extension
   token. It starts with `dfx_`, and you can rotate it at any time.
3. Click the DropFlow icon in the browser toolbar, open its settings, and enter
   your app URL (`SHOPIFY_APP_URL`) and the token. **Test connection** should
   show your shop's domain.
4. Open an AliExpress, Alibaba or Temu product page, click the DropFlow icon
   and choose **Import this page**. The product appears in the import list.

The extension sends products to `POST /api/extension/import` with
`Authorization: Bearer <token>`. The endpoint only grants CORS to extension
origins and is rate limited. It validates every payload with
`normalizeExtensionPayload`, which checks URLs, drops non-HTTPS and
`javascript:` images, keeps at most 3 options, and sanitizes the description
HTML.

To publish the extension, zip the folder and submit it to the Chrome Web Store.
The store listing must state which sites it reads and why.

### 5. Theme app extension

`extensions/dropflow-trust` ships with the app. `shopify app dev` previews it,
and `npm run deploy` releases it. Merchants add the blocks in the theme editor.

---

## Development

```sh
npm run dev          # Shopify CLI dev server with tunnel
npm test             # vitest unit tests (tests/**/*.test.ts)
npm run typecheck    # react-router typegen && tsc --noEmit
npm run lint
```

**Design previews.** In development, `/preview` lists every
`app/components/views/*View.tsx` rendered with mock data from
`app/components/views/mocks.ts`, and `/preview/Kit` shows the component kit.
These need no Shopify store. All preview routes return 404 in production.

**Tests.** `tests/` covers the backend library: pricing and price endings,
supplier URL detection, the AliExpress signature (checked against an independent
`node:crypto` implementation), DS product normalisation, JSON-LD and Open Graph
parsing, extension payload validation, HTML sanitizing, the Shopify
`productSet` input, and order line matching (with Prisma mocked).

---

## Deploying

1. **Database.** PostgreSQL. The schema (`prisma/schema.prisma`) reads
   `DATABASE_URL`, and `prisma/migrations` holds a single Postgres baseline
   migration. `npx prisma migrate deploy` applies it (on Render this runs
   automatically before every deploy).
2. **Hosting.** Any Node 22 host works. The repo ships a Render Blueprint
   (`render.yaml`, below). The `Dockerfile` is for container hosts (Fly.io,
   Railway, Cloud Run); it builds the app and runs `prisma migrate deploy` on
   start, so set `DATABASE_URL`. Set every variable from the table above, with
   `NODE_ENV=production`.
3. **App config.** Set `application_url` and the redirect URLs in
   `shopify.app.toml` to your production URL, then run `npm run deploy`. This
   releases the app config, webhooks, scopes and the theme extension.
4. **AliExpress.** Update the callback URL in the AliExpress Open Platform app to
   `https://<production host>/auth/aliexpress/callback`.
5. **Supplier sync.** Call `POST /jobs/sync` with
   `Authorization: Bearer $CRON_SECRET` every 15 to 60 minutes from a scheduler
   (the Render Blueprint includes an hourly cron job; GitHub Actions or Cloud
   Scheduler also work). `app/routes/jobs.sync.tsx` has examples.
6. **Scaling.** The extension endpoint rate limiter is in-memory, per instance.
   If you run several instances, put a shared limiter (Redis) or your platform's
   rate limiting in front.

### Deploy to Render

`dropship-app/render.yaml` creates three things in the Oregon region: the web
service `dropflow` (Node 22, plan `0.5c-512mb`), the Postgres database
`dropflow-db` (plan `0.1c-256mb`, private network only) and the hourly cron job
`dropflow-sync` that calls `POST /jobs/sync`. At the time of writing that is
about $7 + $6 per month, plus $0.30/GB-month of database storage and a few
cents of cron minutes. Check https://render.com/pricing for current prices.

1. Push the repo to GitHub, including `package-lock.json` (the build runs `npm ci`).
2. In the Render dashboard choose **New > Blueprint**, connect the GitHub repo,
   and set the Blueprint file path to `dropship-app/render.yaml`.
3. Render asks for the secrets marked `sync: false`: `SHOPIFY_API_KEY`,
   `SHOPIFY_API_SECRET` (Partner Dashboard > your app > Settings),
   `ALIEXPRESS_APP_KEY`, `ALIEXPRESS_APP_SECRET` and `ANTHROPIC_API_KEY` (leave
   the optional ones empty if you don't use them). For `SHOPIFY_APP_URL`, enter
   the web service URL, `https://dropflow.onrender.com` (or whatever
   `https://<service-name>.onrender.com` Render assigns; fix it under the
   service's **Environment** tab after the first deploy if it differs).
   `DATABASE_URL`, `SCOPES`, `NODE_ENV` and `CRON_SECRET` are filled in by the
   Blueprint; the cron job reads `SHOPIFY_APP_URL` and `CRON_SECRET` from the
   web service.
4. Apply. Each deploy runs `npm ci --include=dev && npx prisma generate && npm run build`,
   then `npx prisma migrate deploy`, then `npm run start`. Render checks
   `GET /healthz`.
5. In `shopify.app.toml` set the production URLs, then run `shopify app deploy`
   (`npm run deploy`):

   ```toml
   application_url = "https://dropflow.onrender.com"

   [auth]
   redirect_urls = [ "https://dropflow.onrender.com/auth/callback" ]
   ```
6. Set the AliExpress callback URL as in step 4 of the list above.

---

## Shopify App Store checklist

- [x] **Mandatory compliance webhooks.** `customers/data_request`,
      `customers/redact` and `shop/redact` are declared in `shopify.app.toml`
      and handled in `app/routes/webhooks.*.tsx`. HMAC is verified by
      `authenticate.webhook`. `customers/redact` deletes that customer's
      supplier orders, and `shop/redact` deletes all of the shop's data.
- [x] **`app/uninstalled`** removes the shop's sessions.
- [x] **Embedded app with session tokens.** It uses App Bridge and the
      `@shopify/shopify-app-react-router` auth, with no third-party cookies.
- [ ] **Billing through the Shopify Billing API** (Starter free, Pro, Scale;
      plans in `app/lib/billing.ts`). Pass `billing: BILLING_CONFIG` to
      `shopifyApp()` in `app/shopify.server.ts` before submitting. No
      off-platform payments.
- [x] **Minimal scopes**, each with a reason:

  | Scope | Why DropFlow needs it |
  |---|---|
  | `write_products` | Create and update imported products, variants, images, cost per item and `dropflow` metafields (`productSet`). Sync updates prices and stock. |
  | `read_orders` | Receive `orders/create`, and read line items and the shipping address to build the supplier order. |
  | `read_merchant_managed_fulfillment_orders` | Find the open fulfillment orders that a tracking number fulfils. |
  | `write_merchant_managed_fulfillment_orders` | Create the fulfillment with the supplier's tracking number (`fulfillmentCreate`). |

  DropFlow does not ask for `read_all_orders`, customer scopes or the
  protected customer data fields beyond the order shipping address it needs to
  ship. Request **Level 2 protected customer data** access (name, address,
  phone) in the Partner Dashboard and explain that it is used only to fulfil
  the order with the supplier.
- [x] **Data minimisation.** Only the shipping address and customer name of
      supplier orders are stored, and they are deleted on redact.
- [x] **Untrusted input.** Supplier HTML is sanitized, URLs are validated, and
      every query is scoped by shop.
- [ ] Listing copy, screenshots and feature images: see
      [`docs/listing/LISTING.md`](docs/listing/LISTING.md).
- [ ] A privacy policy URL and a support contact in the listing.
- [ ] A screencast of the install, import, push and order flow for the review
      team, plus a test AliExpress account or a note that the API keys are
      optional.
- [ ] Production database is Postgres, `NODE_ENV=production`, and preview
      routes are off (they 404 automatically in production).

---

## License

See [LICENSE.md](LICENSE.md).
