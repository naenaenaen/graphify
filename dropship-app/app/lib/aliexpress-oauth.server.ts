// Signed OAuth `state` for the AliExpress connect flow, plus the helpers both
// ends of the flow share (routes/app.aliexpress.connect.tsx and
// routes/auth.aliexpress.callback.tsx).
//
// state = base64url(shop + "." + expiryMs) + "." + base64url(HMAC-SHA256(payload))
// signed with SHOPIFY_API_SECRET. The callback is public (AliExpress redirects
// the merchant's browser there without a Shopify session), so the signed state
// is the only thing that tells us which shop the tokens belong to.

import crypto from "node:crypto";

/** How long a connect attempt stays valid. */
export const STATE_TTL_MS = 15 * 60 * 1000;

const SHOP_DOMAIN = /^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/;

export function isShopDomain(shop: string): boolean {
  return SHOP_DOMAIN.test(shop);
}

function secret(): string {
  const s = process.env.SHOPIFY_API_SECRET;
  if (!s) throw new Error("SHOPIFY_API_SECRET is not set, so the AliExpress connect state cannot be signed.");
  return s;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload, "utf8").digest("base64url");
}

export function createOAuthState(shop: string, now = Date.now()): string {
  if (!isShopDomain(shop)) throw new Error(`Refusing to sign state for an invalid shop domain: ${shop}`);
  const payload = Buffer.from(`${shop}.${now + STATE_TTL_MS}`, "utf8").toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export type StateCheck =
  | { ok: true; shop: string }
  | { ok: false; reason: "malformed" | "signature" | "expired" };

export function verifyOAuthState(state: string | null | undefined, now = Date.now()): StateCheck {
  if (!state || state.length > 512) return { ok: false, reason: "malformed" };
  const parts = state.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  const [payload, mac] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]+$/.test(mac)) {
    return { ok: false, reason: "malformed" };
  }

  const expected = Buffer.from(sign(payload), "base64url");
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return { ok: false, reason: "signature" };
  }

  const decoded = Buffer.from(payload, "base64url").toString("utf8");
  const dot = decoded.lastIndexOf(".");
  if (dot <= 0) return { ok: false, reason: "malformed" };
  const shop = decoded.slice(0, dot);
  const expiry = Number(decoded.slice(dot + 1));
  if (!isShopDomain(shop) || !Number.isFinite(expiry)) return { ok: false, reason: "malformed" };
  if (expiry < now) return { ok: false, reason: "expired" };
  return { ok: true, shop };
}

/** Public base URL of the app, without a trailing slash. */
export function appBaseUrl(): string {
  return (process.env.SHOPIFY_APP_URL || "").replace(/\/+$/, "");
}

export function aliexpressRedirectUri(): string {
  return `${appBaseUrl()}/auth/aliexpress/callback`;
}

/** "northwind-goods.myshopify.com" -> "northwind-goods". */
export function storeHandle(shop: string): string {
  return shop.replace(/\.myshopify\.com$/i, "");
}

/**
 * The app's settings page inside Shopify admin. Uses the client id
 * (SHOPIFY_API_KEY), which admin resolves to the app.
 */
export function adminSettingsUrl(shop: string, params: Record<string, string> = {}): string {
  const app = process.env.SHOPIFY_API_KEY || "";
  const u = new URL(
    `https://admin.shopify.com/store/${encodeURIComponent(storeHandle(shop))}/apps/${encodeURIComponent(app)}/app/settings`,
  );
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}
