// JSON endpoint used by the DropFlow browser extension.
//
//   OPTIONS /api/extension/import   CORS preflight
//   GET     /api/extension/import   connection test -> { ok, shop }
//   POST    /api/extension/import   send a product  -> { ok, id, editUrl }
//
// The extension authenticates with the shop's extension token
// (`Authorization: Bearer dfx_...`, shown on the Settings page). CORS is only
// granted to browser-extension origins; the token is what actually
// authorises the request.

import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { ShopSettings } from "@prisma/client";
import db from "../db.server";
import { normalizeExtensionPayload } from "../lib/sources/page.server";
import { saveToImportList } from "../lib/importer.server";
import { canImport, getPlanForShop } from "../lib/plan.server";

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
// newExtensionToken(): "dfx_" + base64url(24 random bytes) = 4 + 32 chars.
const TOKEN_PATTERN = /^dfx_[A-Za-z0-9_-]{32}$/;
const EXTENSION_ORIGIN = /^(chrome-extension|moz-extension):\/\/[A-Za-z0-9-]{1,64}$/;

type JsonBody = Record<string, unknown>;

function corsHeaders(request: Request): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  });
  const origin = request.headers.get("Origin");
  if (origin && EXTENSION_ORIGIN.test(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function json(request: Request, body: JsonBody, status = 200, extra?: Record<string, string>) {
  const headers = corsHeaders(request);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  if (extra) for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(JSON.stringify(body), { status, headers });
}

function fail(request: Request, status: number, error: string, extra?: Record<string, string>) {
  return json(request, { ok: false, error }, status, extra);
}

// --- Rate limiting (in-memory, per token, fixed window) ---------------------

const buckets = new Map<string, { start: number; count: number }>();
let lastSweep = Date.now();

/** Returns seconds until the window resets when the limit is hit, else 0. */
function rateLimited(token: string, now = Date.now()): number {
  if (now - lastSweep > RATE_WINDOW_MS) {
    for (const [k, b] of buckets) if (now - b.start >= RATE_WINDOW_MS) buckets.delete(k);
    lastSweep = now;
  }
  const b = buckets.get(token);
  if (!b || now - b.start >= RATE_WINDOW_MS) {
    buckets.set(token, { start: now, count: 1 });
    return 0;
  }
  b.count += 1;
  if (b.count > RATE_LIMIT) return Math.max(1, Math.ceil((b.start + RATE_WINDOW_MS - now) / 1000));
  return 0;
}

// --- Auth -------------------------------------------------------------------

type AuthResult =
  | { ok: true; settings: ShopSettings }
  | { ok: false; response: Response };

async function authenticateToken(request: Request): Promise<AuthResult> {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  const token = match?.[1] ?? "";
  if (!TOKEN_PATTERN.test(token)) {
    return {
      ok: false,
      response: fail(request, 401, "Missing or malformed extension token. Copy it again from DropFlow Settings."),
    };
  }
  const retryAfter = rateLimited(token);
  if (retryAfter) {
    return {
      ok: false,
      response: fail(request, 429, "Too many requests. Wait a moment and try again.", {
        "Retry-After": String(retryAfter),
      }),
    };
  }
  const settings = await db.shopSettings.findUnique({ where: { extensionToken: token } });
  if (!settings) {
    return {
      ok: false,
      response: fail(request, 401, "This extension token is not valid. It may have been regenerated; copy the new one from DropFlow Settings."),
    };
  }
  return { ok: true, settings };
}

function editUrl(shop: string, id: string): string {
  const handle = shop.replace(/\.myshopify\.com$/i, "");
  const apiKey = process.env.SHOPIFY_API_KEY || "";
  return `https://admin.shopify.com/store/${encodeURIComponent(handle)}/apps/${encodeURIComponent(apiKey)}/app/import/${encodeURIComponent(id)}`;
}

function upgradeUrl(shop: string): string {
  const handle = shop.replace(/\.myshopify\.com$/i, "");
  const app = process.env.SHOPIFY_APP_HANDLE || process.env.SHOPIFY_API_KEY || "";
  return `https://admin.shopify.com/store/${encodeURIComponent(handle)}/apps/${encodeURIComponent(app)}/app/billing`;
}

// --- Handlers ---------------------------------------------------------------

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  const auth = await authenticateToken(request);
  if (!auth.ok) return auth.response;
  return json(request, { ok: true, shop: auth.settings.shop });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== "POST") {
    return fail(request, 405, "Method not allowed.", { Allow: "GET, POST, OPTIONS" });
  }

  const declared = request.headers.get("Content-Length");
  if (declared !== null) {
    const n = Number(declared);
    if (!Number.isFinite(n) || n < 0) return fail(request, 400, "Invalid Content-Length header.");
    if (n > MAX_BODY_BYTES) return fail(request, 413, "Product data is larger than 2 MB.");
  }

  const auth = await authenticateToken(request);
  if (!auth.ok) return auth.response;
  const { settings } = auth;

  let text: string;
  try {
    text = await readLimited(request, MAX_BODY_BYTES);
  } catch (e) {
    if (e instanceof BodyTooLarge) return fail(request, 413, "Product data is larger than 2 MB.");
    return fail(request, 400, "Could not read the request body.");
  }
  if (!text.trim()) return fail(request, 400, "Request body is empty.");

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(request, 400, "Request body is not valid JSON.");
  }

  let product;
  try {
    product = normalizeExtensionPayload(body);
  } catch (e) {
    const message = e instanceof Error && e.message ? e.message : "Product data is invalid.";
    return fail(request, 400, message);
  }

  // Plan quota: no merchant request here, so read the plan with the shop's offline session.
  const allowance = await canImport(settings.shop, await getPlanForShop(settings.shop));
  if (!allowance.ok) {
    return json(
      request,
      { ok: false, error: allowance.message ?? "You've reached this month's import limit.", upgradeUrl: upgradeUrl(settings.shop) },
      402,
    );
  }

  try {
    const saved = await saveToImportList(settings.shop, product, settings);
    return json(request, { ok: true, id: saved.id, editUrl: editUrl(settings.shop, saved.id) });
  } catch (e) {
    console.error(`Extension import failed for ${settings.shop}`, e);
    return fail(request, 500, "DropFlow could not save this product. Try again in a minute.");
  }
};

class BodyTooLarge extends Error {}

/** Read the body as text, aborting once it exceeds `limit` bytes. */
async function readLimited(request: Request, limit: number): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLarge();
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(buf);
}
