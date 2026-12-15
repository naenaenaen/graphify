# DropFlow: design and build contract

DropFlow is a Shopify embedded app for dropshipping: import products from
AliExpress, Alibaba and Temu, edit them, push them to Shopify, and fulfil
orders through the supplier. Every agent building a part of it follows this
contract, so the whole app reads as one product.

## Product voice

Calm, confident, precise. Short sentence-case labels ("Import product", not
"IMPORT PRODUCT!"). No exclamation marks or emoji in UI copy. Numbers are
tabular. Errors say what happened and what to do next.

## Visual language: Apple-grade neutral, one action colour

The owner's verdict on the previous warm/clay look was "the colors throw it
off": peach was on everything, so nothing stood out. The system is now modelled
on apple.com and the best-converting product sites (Apple, Stripe, Linear,
Shopify): a **neutral canvas**, **one saturated action colour** (blue) used only
on things you can click, and colour otherwise confined to **product imagery and
one brand gradient in art**. Because the CTA is the only coloured thing on
screen, it is the thing people press.

### Tokens (CSS custom properties in `app/styles/dropflow.css`, prefix `--df-`)

Contrast ratios are WCAG 2.x, computed. Every text pairing is at least 4.5:1.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--df-canvas` | `#FFFFFF` | `#000000` | page background, landing default band |
| `--df-canvas-alt` | `#F5F5F7` | `#1D1D1F` | alternate landing bands, bento tiles |
| `--df-app-bg` | `#F5F5F7` | `#000000` | in-app background (AppShell); white cards sit on it |
| `--df-canvas-raised` | `#FFFFFF` | `#1C1C1E` | cards, popovers, inputs |
| `--df-canvas-sunken` | `#F5F5F7` | `#161617` | wells, thumbnails |
| `--df-dark` / `--df-dark-alt` | `#000` / `#0B0B0F` | same | the one full-bleed showcase band |
| `--df-ink` | `#1D1D1F` (16.8:1 on white, 15.5:1 on #F5F5F7) | `#F5F5F7` | headings, body |
| `--df-ink-2` | `#6E6E73` (5.07:1 white, 4.66:1 #F5F5F7) | `#A1A1A6` (8.2:1 on #000) | secondary copy, labels, subtitles |
| `--df-ink-strong-2` | `#424245` | `#D2D2D7` | badge text, text on grey fills |
| `--df-ink-3` | `#6E6E73` (same as ink-2 on purpose) | `#98989D` | meta, timestamps. Hierarchy comes from size, never from a fainter grey |
| `--df-ink-4` | `#86868B` (3.6:1) | `#6E6E73` | decorative glyphs, disabled, icons. **Never text under 17px** |
| `--df-hairline` | `rgba(0,0,0,.08)` | `rgba(255,255,255,.1)` | dividers |
| `--df-hairline-strong` | `#D2D2D7` | `#424245` | button and card edges, dividers (not text-field edges: 1.5:1) |
| `--df-fill` / `-hover` / `-active` | black at 3 / 5 / 8% | white at 4 / 7 / 11% | neutral fills |
| `--df-fill-quaternary` | `#E8E8ED` | `#333336` | tracks (progress, toggle off) |
| `--df-accent` | `#0071E3` (white text 4.70:1) | `#0071E3` | **filled primary CTA, toggles on, focus ring. Interactive only** |
| `--df-accent-hover` / `-pressed` | `#0066CC` / `#0058B0` | `#0068D6` / `#0066CC` | CTA states (white stays >= 4.5:1 in every state; `#0077ED` was 4.32:1) |
| `--df-link` (= `--df-accent-ink`) | `#0066CC` (5.57:1 white) | `#2997FF` (6.96:1 on #000) | text links, outline/link buttons |
| `--df-focus-halo` | `rgba(0,113,227,.22)` | `rgba(41,151,255,.3)` | field focus halo |
| `--df-success` | `#1D7552` (5.65:1; 4.66:1 as badge text on its 8% fill over `#F5F5F7`) | `#30D158` | status only. Glyphs on a solid success fill use `--df-on-success` (white light, black dark) |
| `--df-warning` / `-ink` | `#B64400` (5.5:1) | `#FF9F0A` | status only |
| `--df-critical` | `#D70015` (5.38:1, white on it 5.38:1) | `#FF6961` | status, destructive button |
| `--df-*-soft` | status hue at 7-9% | 14% | badge fills behind status text |
| `--df-src-aliexpress / alibaba / temu / other` | `#E8562A` / `#F2A33A` / `#B84A12` / `#86868B` | Temu `#D8682A` | **7px dots only**, inside neutral grey pills |
| `--df-brand-gradient` | `linear-gradient(120deg, #3634D1, #8B3DFF 58%, #FF7A5C)` | same | art only (see Colour rules) |
| `--df-brand-glow` | three soft radial blooms of the same hues | same | dark showcase glow, hero art glow |
| `--df-bar` | `rgba(250,250,252,.8)` + `saturate(180%) blur(20px)` | `rgba(22,22,23,.8)` | sticky nav, mobile CTA bar |

Legacy names are kept so older feature CSS still compiles, but they now
resolve to neutrals: `--df-accent-soft` is a neutral 4% fill, `--df-accent-top`
equals the accent (old gradients render solid), `--df-indigo*`, `--df-peach`,
`--df-sand` are greys, `--df-shadow-accent` is a plain shadow. **Do not use them
in new code**; use the semantic names above.

- **Type**: `"Inter var", Inter, -apple-system, ...`. Weights 400 (body), 500
  (controls), 600 (headings). Never 700+.
  Scale: 12 / 13 / 15 / 17 / 21 / 24 / 28 / 32 / 40 / 48 / 56 / 64 / 80.
  Tracking for Inter: `-0.03em` at 64-80 (`--df-tracking-hero`), `-0.022em` to
  `-0.025em` at 28-56, `-0.011em` to `-0.016em` at 17-24, 0 at 14 and below.
  Body is **17px on marketing** (`.df-body-lg`), **15px in app**; subheads
  21px/400 in ink-2 (`.df-lead`); hero `.df-hero-title` (48-80px, clamp).
  Nothing below 12px anywhere, including inside illustrations at display size.
  `font-variant-numeric: tabular-nums` on prices and counts.
- **Radii**: 10 (small controls), 12 (fields), 18 (cards), 28 (hero panels,
  pricing cards), 980 (`--df-radius-pill`: every button, badge, chip, tab).
- **Elevation**: Apple store cards. `--df-shadow-2: 0 0 0 .5px rgba(0,0,0,.04), 2px 4px 12px rgba(0,0,0,.07)`;
  hover `--df-shadow-3: ..., 2px 8px 24px 2px rgba(0,0,0,.09)` over 300ms. No
  coloured shadows, no inner highlights, no glass sheen.
- **Surfaces**: cards are white on `#F5F5F7` (app) or white with shadow on
  white (landing). `--df-glass` is now near-opaque white; real translucency is
  reserved for sticky bars (`.df-bar`).
- **Buttons** (`Button` variants): `primary` solid blue pill; `secondary`
  white pill with `#D2D2D7` hairline and ink text; `outline` blue-outline pill
  (marketing secondary CTA); `link` blue text action; `ghost`; `danger` solid
  red. Sizes: sm 30px/13px, md 36px/14px, lg 48px/17px. Disabled opacity .42.
- **Stats**: white card, ink number (32px/600), ink-2 label. Colour only on
  the delta text and arrow (green up, red down). No icon tiles in colour.
- **Badges**: neutral grey pill with `#424245` text; `tone="accent"` is a
  neutral outline (for "Pro", "Recommended"), not blue. Status tones use the
  status soft fill. `SourceBadge` = grey pill + supplier dot.
- **Progress / meters**: `#E8E8ED` track, ink bar. `.df-progress--warning`
  (70-99% of a limit), `--critical` (at the limit), `--accent` (only when the
  bar itself is a control).
- **Marketing helpers**: `.df-section` (white band, 128/96/72px vertical
  padding by breakpoint), `.df-section--alt` (#F5F5F7), `.df-section--dark`
  (#000 band with brand glow; remaps tokens so kit components render on dark),
  `.df-on-dark` (token remap only), `.df-section__inner` (1200px column),
  `.df-glow` (absolute brand glow behind art), `.df-card--featured` (2px
  brand-gradient border for the highlighted plan), `.df-reassure` (14px ink-2
  line under CTAs), `.df-link`, `.df-text-brand` (gradient text, one headline
  word per page at most, 40px+).
- **Eyebrows** (`.df-eyebrow`): 13px/600 ink-2, sentence case, no tracking,
  as on apple.com. No uppercase tracked labels anywhere (they read as an admin
  template).
- **Spacing**: 4-pt grid; page gutters 32px desktop, 16px under 640px.
- **Dark mode**: `prefers-color-scheme: dark` mirrors apple.com dark tokens
  (table above). Cards `#1C1C1E` on `#000`.

### Colour rules (follow these exactly)

Accent blue **is allowed** on:
1. The single primary CTA of a view or section (filled), and its hover/pressed.
2. Text links, `outline` and `link` buttons.
3. Toggles in the on state, focus rings, field focus halo, text selection.
4. A progress bar only when it is itself interactive.

Accent blue **is not allowed** on: stat cards, icon tiles, eyebrows, headings,
badges/chips, section or card backgrounds, decorative blooms, charts (use ink
and greys; one data series may use ink, comparisons use `#86868B`/`#D2D2D7`).

The **brand gradient** (indigo -> violet -> coral) appears **only** in: hero
art, the app icon/brand mark, the highlighted pricing plan border
(`.df-card--featured`), and the dark showcase glow. Never as a page fill, a
button, a stat card, or text body. At most one gradient text word per page.

**Clay/peach is retired.** Do not reintroduce `#D97757`, `#F2C4A8`, warm ivory
or any tinted card. Supplier hues are 7px dots only. Status colours are for
status only (success/warning/critical meaning), never decoration.

Accessibility floor (verified with axe-core and a contrast script, light and dark):
- Text-field, checkbox, radio and switch-off edges use `--df-ink-4` (#86868B light, 3.62:1; #6E6E73 dark, 3.36:1), as Apple's store forms do. `--df-hairline-strong` is too faint (1.5:1) for anything a user has to find and type into.
- Grey text on a grey fill (chips, segmented controls, tags) uses `--df-ink-strong-2`, never `--df-ink-2` (it drops to about 4.1:1).
- `--df-critical-soft` is 5% so critical badge text keeps 4.5:1 on `#F5F5F7`. Solid red fills under white text use `--df-critical-solid` (#D70015) in both modes.
- `.df-section--dark` remaps the status colours to their dark values; light status colours fall to about 2.9:1 on black.
- On touch screens (`pointer: coarse`) every control gets a 44x44 hit area through a centred `::after`, or grows to 40px where it cannot host one.
- Motion variants always animate back to the resting values (`y: 0`, `filter: blur(0px)`), even for reduced motion: the server renders the full-motion start state, so a skipped reset leaves content offset or blurred. `MotionConfig reducedMotion="user"` in root.tsx is the global backstop.

Text: nothing readable below `--df-ink-2`/`--df-ink-3` (`#6E6E73`); no grey
text on tinted backgrounds; reassurance text under CTAs is 14px ink-2, not
tertiary; nothing under 12px.

### Conversion rules (from the research; every page agent follows these)

1. One primary (filled blue) CTA per section plus at most one secondary
   (`outline` or `link`). Everything around them stays neutral.
2. One primary label everywhere: **"Add to Shopify, it's free"** (acceptable:
   "Install free", "Start free"). Verb first. Never "Get DropFlow", "Submit",
   or "Learn more" as a primary.
3. Friction line directly under hero and final CTAs, 14px ink-2 with check
   icons: "Free plan · No credit card · Billed through Shopify". Every claim
   must be true; get owner sign-off before any time claim ("2 minutes").
4. Honesty: no invented testimonials, customer counts, ratings, revenue,
   press or "trusted by" logos. Social proof = product facts, built on
   Shopify's official APIs, billing through Shopify, GDPR webhooks, free plan.
   A testimonials component renders nothing until real quotes are configured.
   Example numbers in art or copy (e.g. "3.2 s") must be labelled as examples.
5. Landing order: sticky translucent nav with the primary CTA -> hero
   (headline of 10 words or fewer, product visual above the fold, no
   overlapping chips) -> honest trust strip -> ONE full-bleed dark showcase
   (`.df-section--dark`) -> features (two big rows + a bento of compact tiles on
   `#F5F5F7`, "Pro" tags as neutral outline badges) -> how it works -> pricing
   from `PLANS` in `app/lib/billing.ts` with a Monthly/Annual toggle, the
   middle plan marked "Recommended" with `.df-card--featured` and the only
   filled CTA -> FAQ -> final CTA band with the login form. Mobile (<640px):
   sticky bottom CTA bar (`.df-bar`, 48px button, safe-area padding) shown once
   the hero CTA leaves view and hidden when the final band is visible.
6. In-app upsell: show value at the moment of need, never block finished
   work. Usage meter (neutral < 70%, warning 70-99% with a "Get 500 a month
   with Pro" link, full + "Upgrade to Pro" button at 100%); a limit modal only
   on the attempt that exceeds the limit; locked Pro features stay visible with
   a lock, a neutral "Pro" badge, a one-line benefit and "Unlock with Pro"
   (not greyed-out "broken"). At most one nudge per session, dismissible for 7
   days. Never countdowns, fake scarcity, popups on open or hidden free plans.
7. Motion: reveal on scroll only. No drifting backgrounds, no floating
   decorative loops.

### Background art (`public/art/`)

Neutral first; colour comes from product renders and one restrained glow.

- `aurora.svg`: a white-to-transparent light field with soft cool-grey
  shading and a faint brand glow (indigo/violet/coral at 7-10% opacity) top
  right.
- `contours.svg`: hairline cool-grey (`#8E8E96`) topographic rings, shown at
  10-22% opacity, masked to the top-right corner.
- `grain.svg`: neutral `feTurbulence` tile at 2.5% (4% dark).
- `hero.svg` (1200x720 drawing, viewBox cropped to `0 72 1200 612` so the empty panel padding doesn't push the product visual below the fold): three strict columns, nothing overlapping:
  Suppliers (AliExpress / Alibaba / Temu cards) -> Your listing (rendered
  lamp, title, price, "Ready" status) -> Your Shopify store (2x2 rendered
  products). Minimum label 17-18 units, so labels stay at least 12px when the
  art is shown 720px wide or more. Includes its own `#FBFBFD -> #F0F0F3`
  rounded panel, so it does not need a tinted frame around it. HTML chips
  placed over it must sit outside the three columns (or be removed).
  Never show it smaller than 720px wide: in the dashboard hero (about 460px
  wide) its labels would drop to 7px, so the dashboard shows the shop's own
  latest product images on a grey well instead (no text inside the art).
- `empty-import.svg`, `empty-orders.svg`, `empty-products.svg` (320x220):
  white cards, `#D2D2D7`/`#E8E8ED` line work, one small brand-gradient accent.
  Inverted for dark mode by CSS.
- `public/mock/*.svg` (800x800): studio-lit product renders on a seamless
  white-to-grey sweep (mug, lamp, earbuds, bottle, backpack-sage/-sand/
  -charcoal/-sage-side, phone case, planter, sneaker, watch, overshirt,
  stoneware). Use these, not flat placeholder tiles, in mocks, previews and
  marketing. The older `public/art/mock/` set is superseded; nothing in the
  app references it any more.
- Generator: the art is produced by a Python script (kept outside the repo);
  edit the SVGs directly or regenerate with the same palette.

`<Backdrop variant="app" | "hero" | "quiet" />` renders aurora + contours +
grain as a block **absolutely positioned at the top of its container** (the
container must be `position: relative`), 640-1100px tall, faded to transparent
by a long `mask-image` gradient. Below it the page is the container's flat
canvas (`AppShell` paints `--df-app-bg`, `backdrop="hero"` paints white), so
there is never a hard seam at any page length or in full-page screenshots.
The backdrop is static (no drift). `hero` = full glow (landing, onboarding),
`app` = quiet light from above behind data, `quiet` = light field only.

### Motion ("Claude motion")

Use the `motion` package (`import { motion, AnimatePresence } from "motion/react"`).

- Springs, not linear tweens: default `{ type: "spring", stiffness: 380, damping: 32, mass: 0.8 }`;
  gentle `{ stiffness: 220, damping: 28 }` for large panels.
- Page enter: fade + 8px rise + 2% blur-to-sharp, children staggered 40 ms.
- Lists: items animate in with stagger; removed items collapse height and fade (`AnimatePresence`, `layout`).
- Hover: cards lift 2px with a shadow deepening; buttons scale 0.98 on press.
- No ambient/decorative loops (drifting backgrounds, floating chips). Reveal on scroll only.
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
| `AppShell` | `children`, `backdrop?`: wraps pages in backdrop + centred content column (max 1200px) on `--df-app-bg` (#F5F5F7) |
| `PageHeader` | `eyebrow?`, `title`, `subtitle?`, `actions?: ReactNode`, `back?: {href,label}` |
| `MotionPage` | `children`: page-enter animation + stagger container |
| `Stagger` / `StaggerItem` | list stagger helpers |
| `GlassCard` | `children`, `padding?: "sm"\|"md"\|"lg"`, `interactive?`, `as?`, `className?` |
| `Button` | `variant?: "primary"\|"secondary"\|"outline"\|"link"\|"ghost"\|"danger"`, `size?: "sm"\|"md"\|"lg"`, `loading?`, `icon?`, `href?` (renders react-router `Link`), plus button attrs |
| `TextField` | `label`, `name`, `hint?`, `error?`, `prefix?`, `suffix?`, `multiline?`, input attrs |
| `Select` | `label`, `name`, `options: {label,value}[]`, select attrs |
| `Toggle` | `label`, `name`, `checked`/`defaultChecked`, `onChange?` |
| `Badge` | `tone?: "neutral"\|"accent"\|"success"\|"warning"\|"critical"`, `children` (`accent` = neutral outline, for "Pro"/"Recommended") |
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
