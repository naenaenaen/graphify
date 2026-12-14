# DropFlow: design and build contract

DropFlow is a Shopify embedded app for dropshipping: import products from
AliExpress, Alibaba and Temu, edit them, push them to Shopify, and fulfil
orders through the supplier. Every agent building a part of it follows this
contract, so the whole app reads as one product.

## Product voice

Calm, confident, precise. Short sentence-case labels ("Import product", not
"IMPORT PRODUCT!"). No exclamation marks or emoji in UI copy. Numbers are
tabular. Errors say what happened and what to do next.

## Visual language: Apple-grade, warm, layered

The look sits between macOS Sonoma / visionOS and Claude's warm editorial
style: layered **designed backgrounds** (never a flat fill), frosted glass
surfaces, generous whitespace, precise type, and soft physical motion.

### Tokens (CSS custom properties in `app/styles/dropflow.css`, prefix `--df-`)

- Canvas: warm ivory `#F7F4EE` (light). Ink `#1F1E1B`, secondary ink `#6B6860`,
  tertiary `#9A968C`. Hairline borders `rgba(31,30,27,0.08)`.
- Accent: Claude clay/coral `#D97757` (hover `#C4673F`), with a secondary
  deep indigo `#3B3F8F` used sparingly in background art and charts.
  Success `#2F8F6B`, warning `#C98A1B`, critical `#C2463D`.
- Supplier hues (badges, small dots only): AliExpress `#E8562A`,
  Alibaba `#F2A33A`, Temu `#F26B1D` (with a distinct darker tint `#B84A12` so it differs from AliExpress), Other `#6B6860`.
- Type: `"Inter var", Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`
  (Inter is already loaded from cdn.shopify.com). Display headings use
  `letter-spacing: -0.022em`, weight 600. Scale: 12 / 13 / 15 / 17 / 22 / 28 / 40 / 56.
  `font-variant-numeric: tabular-nums` on all prices and counts.
- Radii: 10 (controls), 16 (cards), 24 (hero panels), 999 (pills).
- Elevation: soft, layered shadows, e.g.
  `0 1px 1px rgba(31,30,27,.04), 0 8px 24px -8px rgba(31,30,27,.12)`.
- Glass: `background: rgba(255,255,255,.62); backdrop-filter: saturate(180%) blur(24px);`
  plus a 1px inner highlight `inset 0 1px 0 rgba(255,255,255,.7)`.
- Spacing: 4-pt grid; page gutters 32px desktop, 16px under 640px.
- Dark mode: support `prefers-color-scheme: dark` via the same tokens
  (canvas `#161513`, glass `rgba(38,36,33,.6)`, ink `#F2EFE8`).

### Background art (required, never a plain colour)

Ship real designed backgrounds as SVG files in `public/art/`:

- `aurora.svg`: large soft blurred blobs (clay, peach, indigo, sand) as a mesh-gradient aurora.
- `grain.svg`: an `feTurbulence` noise tile, overlaid at ~5-7% opacity for texture.
- `contours.svg`: fine topographic contour lines at low opacity, as editorial detail.
- `hero.svg`: a composed hero illustration for the landing page and the dashboard
  header (layered arcs/orbits suggesting products flowing from suppliers to a store).

`<Backdrop variant="app" | "hero" | "quiet" />` composes these layers:
aurora + contours + grain, with a slow 40-60 s drift animation on the aurora
(transform only, disabled under reduced motion).

### Motion ("Claude motion")

Use the `motion` package (`import { motion, AnimatePresence } from "motion/react"`).

- Springs, not linear tweens: default `{ type: "spring", stiffness: 380, damping: 32, mass: 0.8 }`;
  gentle `{ stiffness: 220, damping: 28 }` for large panels.
- Page enter: fade + 8px rise + 2% blur-to-sharp, children staggered 40 ms.
- Lists: items animate in with stagger; removed items collapse height and fade (`AnimatePresence`, `layout`).
- Hover: cards lift 2px with a shadow deepening; buttons scale 0.98 on press.
- Numbers: counting-up animation for stats (`<AnimatedNumber>`).
- Loading: shimmer skeletons, never bare spinners for content areas.
- Always honour `prefers-reduced-motion` (use `useReducedMotion()` and CSS media query): drop transforms, keep opacity.

## Component kit (owned by the design-system agent)

All in `app/components/ui/`, exported from `app/components/ui/index.ts`.
Use these; don't restyle ad hoc in pages. Styling uses plain CSS classes from
`app/styles/dropflow.css` (prefix `df-`), no Tailwind, no CSS-in-JS lib.

| Component | Props (summary) |
|---|---|
| `Backdrop` | `variant?: "app" \| "hero" \| "quiet"` |
| `AppShell` | `children`, wraps pages in backdrop + centred content column (max 1200px) |
| `PageHeader` | `eyebrow?`, `title`, `subtitle?`, `actions?: ReactNode`, `back?: {href,label}` |
| `MotionPage` | `children`: page-enter animation + stagger container |
| `Stagger` / `StaggerItem` | list stagger helpers |
| `GlassCard` | `children`, `padding?: "sm"\|"md"\|"lg"`, `interactive?`, `as?`, `className?` |
| `Button` | `variant?: "primary"\|"secondary"\|"ghost"\|"danger"`, `size?: "sm"\|"md"\|"lg"`, `loading?`, `icon?`, `href?` (renders react-router `Link`), plus button attrs |
| `TextField` | `label`, `name`, `hint?`, `error?`, `prefix?`, `suffix?`, `multiline?`, input attrs |
| `Select` | `label`, `name`, `options: {label,value}[]`, select attrs |
| `Toggle` | `label`, `name`, `checked`/`defaultChecked`, `onChange?` |
| `Badge` | `tone?: "neutral"\|"accent"\|"success"\|"warning"\|"critical"`, `children` |
| `SourceBadge` | `source: "aliexpress"\|"alibaba"\|"temu"\|"other"` |
| `Stat` | `label`, `value: number`, `format?: "number"\|"currency"\|"percent"`, `currency?`, `delta?` |
| `AnimatedNumber` | `value`, `format?`, `currency?` |
| `EmptyState` | `title`, `body`, `action?`, `art?: "import"\|"orders"\|"products"` (illustrated SVG, not an icon) |
| `Skeleton` | `width?`, `height?`, `radius?` |
| `Tabs` | `tabs: {id,label,count?}[]`, `value`, `onChange` (animated pill indicator with `layoutId`) |
| `Icon` | `name`: small hand-drawn 1.5px-stroke icon set (import, box, cart, settings, sparkle, link, arrow-right, check, x, refresh, external, truck, trash, search, plus, chevron-left) |
| `Toast` usage | pages call `useAppBridge().toast.show(...)` from `@shopify/app-bridge-react` |
| `ProductThumb` | `src`, `alt`, `size?` with graceful fallback art |

## App structure

React Router v7 + `@shopify/shopify-app-react-router` (see `app/routes/app.tsx`).
Shopify's admin nav stays as `<s-app-nav>` with `<s-link>` items; everything
inside our page is our own design system (no Polaris `s-*` components in page bodies).

Routes (files under `app/routes/`):

| Route | Purpose |
|---|---|
| `_index/route.tsx` | public landing + shop login (marketing page, hero art) |
| `app.tsx` | layout: AppProvider, nav, `AppShell`, global CSS link |
| `app._index.tsx` | dashboard: stats, quick import, recent activity, setup checklist |
| `app.import._index.tsx` | import: paste link, import list grid |
| `app.import.$id.tsx` | product editor: details, images, variants & pricing, push |
| `app.products.tsx` | pushed products, sync from supplier, open in Shopify |
| `app.orders.tsx` | supplier orders: place with AliExpress, add tracking |
| `app.settings.tsx` | pricing rules, AliExpress connection, extension token |
| `auth.aliexpress.callback.tsx` | AliExpress OAuth return |
| `api.extension.import.tsx` | CORS JSON endpoint for the browser extension |
| `webhooks.*.tsx` | orders/create, app/uninstalled, compliance topics |

**Presentational split (required for previews and tests):** each page's UI
lives in `app/components/views/<Name>View.tsx` as a pure component taking
plain props (the loader data plus callbacks/fetchers passed in). The route
file holds loader/action and renders the view. A dev-only
`app/routes/preview.$view.tsx` renders every view with mock data from
`app/components/views/mocks.ts`, so designs can be screenshot without a
Shopify store.

## Backend library (already written, use, don't rewrite)

- `app/lib/types.ts`: `NormalizedProduct`, `ImportVariant`, `SupplierOrderLine`, `ShippingAddress`
- `app/lib/pricing.ts`: `sellingPrice`, `compareAtPrice`, `priceVariants`, `profit`, `applyEnding`
- `app/lib/sources/detect.ts`: `detectSource(url)`, `SOURCE_LABEL`
- `app/lib/sources/aliexpress.server.ts`: DS API client (`signParams`, `authorizeUrl`, `exchangeCode`, `fetchAliexpressProduct`, `placeAliexpressOrder`, `getAliexpressOrder`, `normalizeDsProduct`)
- `app/lib/sources/page.server.ts`: `parseProductHtml`, `fetchProductPage`, `normalizeExtensionPayload`, `sanitizeHtml`
- `app/lib/settings.server.ts`: `getSettings(shop)`, `rulesFrom`, `aliexpressToken`, `newExtensionToken`
- `app/lib/importer.server.ts`: `fetchFromUrl`, `saveToImportList`, `parseImported`
- `app/lib/shopify-push.server.ts`: `buildProductSetInput`, `pushToShopify`
- `app/lib/orders.server.ts`: `recordOrder`, `matchLines`, `fulfillWithTracking`, `addressFromPayload`
- Prisma models: `ShopSettings`, `ImportedProduct`, `SupplierOrder` (see `prisma/schema.prisma`)

Fixing a real bug in these is fine; keep their exported names.
