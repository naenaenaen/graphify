# DropFlow Importer (Chrome and Edge extension)

Send the AliExpress, Alibaba or Temu product you are viewing to your DropFlow
import list in one click. The extension reads the product page you already
have open (title, description, images, options, variants with prices and
stock, currency) and posts it to your DropFlow app, where you price it and
push it to Shopify.

This folder is the browser extension. It is separate from Shopify's
`extensions/` folder, which holds Shopify app extensions.

## Install (developer mode)

1. Open `chrome://extensions` (or `edge://extensions` in Microsoft Edge).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this `extension-browser/` folder.
4. Pin **DropFlow Importer** to the toolbar from the puzzle-piece menu.

The extension needs Chrome or Edge 111 or later.

## Connect your store

1. In Shopify admin, open **DropFlow > Settings > Browser extension**.
2. Copy the **App URL** and the **Access token** (it starts with `dfx_`).
3. Click the DropFlow icon in the toolbar, open **Connect store**, paste both
   values and click **Save**. The extension checks the connection and shows the
   connected shop (for example `example-shop.myshopify.com`).

**Test connection** checks the values in the form without saving them. If you
regenerate the token in DropFlow, the old one stops working at once: paste the
new one here.

## Import a product

- On an AliExpress, Alibaba or Temu product page, click the floating
  **Import to DropFlow** button in the bottom-right corner. When it finishes,
  the card shows the product with an **Edit in DropFlow** link.
- Or click the toolbar icon and choose **Import this page**. This also works on
  other stores that publish schema.org product data (JSON-LD); check those
  details before you push.
- Hover the floating button and click the small close button to tuck it into
  a compact icon. Click the icon to bring it back.

## How it works

| File | Role |
|---|---|
| `manifest.json` | Manifest V3. Permissions: `storage`, `activeTab`, `scripting`. Host access only for `*.aliexpress.com`, `*.aliexpress.us`, `*.alibaba.com`, `*.temu.com`. |
| `content/content.js` | The floating button, in a closed Shadow DOM so site CSS can't affect it. Honours `prefers-reduced-motion` and dark mode. |
| `background.js` | Service worker. Injects the extractors when you click import, posts the product to `<appUrl>/api/extension/import` with `Authorization: Bearer <token>`, and reports progress. |
| `extractors/*.js` | Page readers, injected into the page on demand: `common.js` (helpers, image upgrading, limits), `generic.js` (JSON-LD and Open Graph), `aliexpress.js` (`runParams`, SKU modules, DCData), `alibaba.js` (`detailData`, `skuAttrs`/`skuInfoMap`, price tiers), `temu.js` (`rawData`, SKU specs), `run.js` (entry point). |
| `popup/` | Toolbar popup and options page: connection settings, import button, recent imports. |
| `icons/` | `icon.svg` and the PNGs generated from it. |
| `scripts/make-icons.mjs` | Renders `icons/icon.svg` to 16, 32, 48 and 128 px PNGs with Node built-ins only. Run `node extension-browser/scripts/make-icons.mjs` after changing the SVG. |

The payload matches `normalizeExtensionPayload` in
`app/lib/sources/page.server.ts`, which validates and sanitises everything
again on the server.

### Privacy and security

- The token is kept in `chrome.storage.sync` and is only sent to your DropFlow
  app URL, from the extension's service worker. Pages never see it.
- Nothing runs in the background. The extension reads a page only when you
  click **Import to DropFlow** or **Import this page**, and only the tab you
  are on.
- The DropFlow server only answers cross-origin requests from browser-extension
  origins, and every request must carry a valid token.

## Marketplace terms

You are responsible for complying with the terms of service of each
marketplace you import from (AliExpress, Alibaba, Temu and any other site),
including their rules on copying product content and images. The extension
does not crawl or scrape in bulk: it only reads the single page you opened,
on demand, when you ask it to.

## Troubleshooting

| Message | What to do |
|---|---|
| Connect your store | Add the app URL and token in the popup. |
| Your token needs updating | The token was regenerated. Copy the current one from DropFlow Settings. |
| Check your app URL | The URL answered, but not as DropFlow. Use the exact URL from Settings. |
| Couldn't reach DropFlow | The app is offline or the URL is wrong. For local development, `http://localhost` is allowed. |
| No product found here | Open a single product page (not search results), wait for it to load, and try again. |
| The extension was updated | Reload the supplier page so it picks up the new version. |
