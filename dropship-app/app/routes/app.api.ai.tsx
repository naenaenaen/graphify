// AI copywriter resource route (action only).
//
// POST /app/api/ai  (form data or JSON)
//   intent:     "rewrite" | "translate"
//   productId:  ImportedProduct id (scoped to the authenticated shop)
//   tone:       premium | playful | minimal | technical   (rewrite)
//   audience:   free text, optional                       (rewrite)
//   language:   one of AI_LANGUAGES
//   title, descriptionHtml: optional; the editor's current (unsaved) copy.
//                           Falls back to the stored product.
//
// Returns a suggestion only. Nothing is saved: the editor applies it.
// Each successful rewrite or translation counts against the plan's monthly
// AI allowance (PLANS[tier].aiRewritesPerMonth); over it the route returns 402
// with code "ai_quota".

import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data } from "react-router";

import db from "../db.server";
import { authenticate } from "../shopify.server";
import {
  AiError,
  isAiLanguage,
  isAiTone,
  rewriteProduct,
  translateProduct,
  type ProductCopySuggestion,
} from "../lib/ai.server";
import type { ProductOption } from "../lib/types";
import { UPGRADE_HREF, canUseAi, featureLockedMessage, getPlan, recordAiUsage } from "../lib/plan.server";

export type AiIntent = "rewrite" | "translate";

export type AiActionResult =
  | { ok: true; intent: AiIntent; productId: string; suggestion: ProductCopySuggestion }
  | { ok: false; error: string; code?: string; retryAfter?: number; upgradeHref?: string };

// ---------------------------------------------------------------------------
// Per-shop rate limit: 20 requests per rolling minute, in memory.
// Good enough for a single instance; for multiple instances use a shared store.

const RATE_LIMIT = 20;
const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

function rateLimit(shop: string): { allowed: true } | { allowed: false; retryAfter: number } {
  const now = Date.now();
  const recent = (hits.get(shop) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    hits.set(shop, recent);
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((WINDOW_MS - (now - recent[0])) / 1000)) };
  }
  recent.push(now);
  hits.set(shop, recent);
  // Keep the map from growing without bound.
  if (hits.size > 5_000) {
    for (const [key, times] of hits) {
      if (!times.some((t) => now - t < WINDOW_MS)) hits.delete(key);
    }
  }
  return { allowed: true };
}

// ---------------------------------------------------------------------------

const MAX_TITLE_CHARS = 1_000;
const MAX_DESCRIPTION_CHARS = 200_000;

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    try {
      const body = await request.json();
      return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    } catch {
      throw new AiError("The request body isn't valid JSON.", 400, "invalid_input");
    }
  }
  const form = await request.formData();
  const out: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

function optionalString(value: unknown, max: number, label: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new AiError(`${label} must be text.`, 400, "invalid_input");
  }
  if (value.length > max) {
    throw new AiError(`${label} is too long to process.`, 400, "invalid_input");
  }
  return value;
}

function parseOptions(json: string): ProductOption[] {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((o) => o && typeof o.name === "string")
      .map((o) => ({
        name: String(o.name),
        values: Array.isArray(o.values) ? o.values.map(String) : [],
      }));
  } catch {
    return [];
  }
}

function fail(error: string, status: number, extra: Partial<Extract<AiActionResult, { ok: false }>> = {}) {
  return data<AiActionResult>({ ok: false, error, ...extra }, { status });
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return fail("Use POST to request a suggestion.", 405);
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const shop = session.shop;

  if (request.method !== "POST") {
    return fail("Use POST to request a suggestion.", 405);
  }

  // AI copy is a paid feature (Pro and up).
  const plan = await getPlan(billing);
  if (!plan.features.aiCopy) {
    return fail(featureLockedMessage("aiCopy"), 402, { code: "plan_required", upgradeHref: UPGRADE_HREF });
  }

  // Monthly AI allowance (rewrites and translations count the same).
  // If the usage count can't be read, let the request through (as when recording
  // fails below) rather than throwing an unhandled 500 at the AI panel.
  const allowance = await canUseAi(shop, plan).catch((e) => {
    console.error("[app.api.ai] could not read AI usage", e instanceof Error ? e.message : e);
    return null;
  });
  if (allowance && !allowance.ok) {
    return fail(allowance.message ?? "You've used this month's AI rewrites.", 402, {
      code: "ai_quota",
      upgradeHref: allowance.upgradeHref,
    });
  }

  try {
    const body = await readBody(request);
    const intent = body.intent;
    if (intent !== "rewrite" && intent !== "translate") {
      return fail('Unknown action. Use "rewrite" or "translate".', 400, { code: "invalid_input" });
    }

    const productId = typeof body.productId === "string" ? body.productId.trim() : "";
    if (!productId) return fail("Missing product id.", 400, { code: "invalid_input" });

    const language = body.language ?? "English";
    if (!isAiLanguage(language)) {
      return fail("Choose a supported language.", 400, { code: "invalid_input" });
    }

    const product = await db.importedProduct.findFirst({
      where: { id: productId, shop },
      select: { id: true, title: true, descriptionHtml: true, optionsJson: true },
    });
    if (!product) {
      return fail("That product isn't in your import list any more.", 404, { code: "not_found" });
    }

    // Prefer the editor's current, unsaved copy when provided.
    const title = optionalString(body.title, MAX_TITLE_CHARS, "Title") ?? product.title;
    const descriptionHtml =
      optionalString(body.descriptionHtml, MAX_DESCRIPTION_CHARS, "Description") ??
      product.descriptionHtml;
    const options = parseOptions(product.optionsJson);

    const limit = rateLimit(shop);
    if (!limit.allowed) {
      return data<AiActionResult>(
        {
          ok: false,
          error: `You've reached ${RATE_LIMIT} AI requests this minute. Try again in ${limit.retryAfter}s.`,
          code: "rate_limited",
          retryAfter: limit.retryAfter,
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }

    let suggestion: ProductCopySuggestion;
    if (intent === "rewrite") {
      const tone = body.tone ?? "premium";
      if (!isAiTone(tone)) return fail("Choose a supported tone.", 400, { code: "invalid_input" });
      const audience = optionalString(body.audience, 500, "Audience");
      suggestion = await rewriteProduct({ title, descriptionHtml, options, tone, language, audience });
    } else {
      suggestion = await translateProduct({ title, descriptionHtml, options, language });
    }

    // Count only successful generations against the monthly allowance.
    try {
      await recordAiUsage(shop, intent);
    } catch (e) {
      console.error("[app.api.ai] could not record AI usage", e instanceof Error ? e.message : e);
    }

    return data<AiActionResult>({ ok: true, intent, productId: product.id, suggestion });
  } catch (error) {
    if (error instanceof AiError) {
      return fail(error.message, error.status, { code: error.code });
    }
    console.error("[app.api.ai] failed", error);
    return fail("Something went wrong while generating copy. Try again.", 500);
  }
};
