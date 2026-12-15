import { useEffect, useMemo, useRef } from "react";
import type { ActionFunctionArgs, HeadersFunction, LinksFunction, LoaderFunctionArgs } from "react-router";
import { isRouteErrorResponse, useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import type { ImportedProduct } from "@prisma/client";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { getSettings, rulesFrom } from "../lib/settings.server";
import { parseImported } from "../lib/importer.server";
import { priceVariants } from "../lib/pricing";
import { pushToShopify } from "../lib/shopify-push.server";
import { sanitizeHtml } from "../lib/sources/page.server";
import { UPGRADE_HREF, getPlan } from "../lib/plan.server";
import type { ImportVariant, ProductOption, SourceName } from "../lib/types";
import { AppShell, Button, EmptyState, GlassCard, MotionPage, PageHeader } from "../components/ui";
import { EditorView, type EditorBusy, type EditorDraft } from "../components/views/EditorView";
import type { EditableProduct, PricingRulesView, ProductStatusDefault } from "../components/views/types";
import { aiRewritePanelLinks } from "../components/features/AiRewritePanel";
import { shippingEstimateLinks } from "../components/features/ShippingEstimate";

export const links: LinksFunction = () => [...aiRewritePanelLinks(), ...shippingEstimateLinks()];

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

const MAX_TEXT = 255;
const MAX_DESCRIPTION = 60000;
const MAX_TAGS = 250;
const MAX_PRICE = 1_000_000;
const SOURCES: SourceName[] = ["aliexpress", "alibaba", "temu", "other"];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** "gid://shopify/Product/123" -> "shopify://admin/products/123" (App Bridge admin link). */
function adminUrlFor(gid: string | null | undefined): string | null {
  const id = gid?.match(/(\d+)\s*$/)?.[1];
  return id ? `shopify://admin/products/${id}` : null;
}

function toEditable(row: ImportedProduct): EditableProduct {
  const p = parseImported(row);
  const source: SourceName = (SOURCES as string[]).includes(p.source) ? (p.source as SourceName) : "other";
  return {
    id: p.id,
    source,
    sourceId: p.sourceId,
    sourceUrl: p.sourceUrl,
    title: p.title,
    descriptionHtml: p.descriptionHtml,
    vendor: p.vendor,
    productType: p.productType,
    tags: p.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    currency: p.currency || "USD",
    images: Array.isArray(p.images) ? p.images.filter((s) => typeof s === "string") : [],
    options: Array.isArray(p.options) ? p.options : [],
    variants: Array.isArray(p.variants) ? p.variants : [],
    status: p.status === "pushed" ? "pushed" : "draft",
    shopifyProductId: p.shopifyProductId,
    lastSyncedAt: p.lastSyncedAt ? p.lastSyncedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

async function findOwned(shop: string, id: string | undefined) {
  if (!id || id.length > 64) return null;
  return db.importedProduct.findFirst({ where: { id, shop } });
}

function notFound(): never {
  throw new Response("This product isn't in your import list. It may have been removed.", {
    status: 404,
    statusText: "Not Found",
  });
}

function friendly(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return msg && msg.length < 400 ? msg : fallback;
}

class ValidationError extends Error {
  constructor(
    public field: string,
    message: string,
  ) {
    super(message);
  }
}

function text(form: FormData, key: string, max: number, field = key): string {
  const raw = form.get(key);
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length > max) throw new ValidationError(field, `Keep this under ${max.toLocaleString("en-US")} characters.`);
  return value;
}

function json<T>(form: FormData, key: string): T | undefined {
  const raw = form.get(key);
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ValidationError(key, "That change couldn't be read. Reload the page and try again.");
  }
}

function money(value: unknown, field: string, label: string, allowNull: boolean): number | null {
  if (value === null || value === undefined || value === "") {
    if (allowNull) return null;
    throw new ValidationError(field, `${label} needs a price.`);
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) throw new ValidationError(field, `${label} must be a number of 0 or more.`);
  if (n > MAX_PRICE) throw new ValidationError(field, `${label} is higher than ${MAX_PRICE.toLocaleString("en-US")}.`);
  return Math.round(n * 100) / 100;
}

/**
 * Validate the posted draft against the stored product and return the Prisma
 * update. Images may only be reordered or removed, variants are matched by
 * index + supplier SKU, and cost always comes from the stored copy.
 */
function buildUpdate(form: FormData, row: ImportedProduct) {
  const stored = parseImported(row);

  const title = text(form, "title", MAX_TEXT);
  if (!title) throw new ValidationError("title", "Give the product a title.");

  const rawDescription = form.get("descriptionHtml");
  const descriptionHtml = sanitizeHtml(typeof rawDescription === "string" ? rawDescription : "");
  if (descriptionHtml.length > MAX_DESCRIPTION) {
    throw new ValidationError("descriptionHtml", `The description is over ${MAX_DESCRIPTION.toLocaleString("en-US")} characters. Shorten it and save again.`);
  }

  const vendor = text(form, "vendor", MAX_TEXT);
  const productType = text(form, "productType", MAX_TEXT);

  const tagsIn = json<unknown>(form, "tags");
  const tagList = Array.isArray(tagsIn)
    ? tagsIn
    : text(form, "tags", 10000)
        .split(",")
        .map((t) => t.trim());
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const t of tagList) {
    if (typeof t !== "string") continue;
    const clean = t.replace(/,/g, " ").trim().slice(0, MAX_TEXT);
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    tags.push(clean);
  }
  if (tags.length > MAX_TAGS) throw new ValidationError("tags", `Use at most ${MAX_TAGS} tags.`);

  // Images: a reorder or subset of what the supplier gave us.
  let images = stored.images;
  const imagesIn = json<unknown>(form, "images");
  if (imagesIn !== undefined) {
    if (!Array.isArray(imagesIn) || imagesIn.some((s) => typeof s !== "string")) {
      throw new ValidationError("images", "The image list couldn't be read. Reload the page and try again.");
    }
    const allowed = new Set(stored.images);
    const unique = [...new Set(imagesIn as string[])];
    if (unique.some((s) => !allowed.has(s))) {
      throw new ValidationError("images", "Only the supplier's images can be used here. Reload the page and try again.");
    }
    images = unique;
  }

  // Options: rename names and values, same shape as stored.
  let options: ProductOption[] = stored.options;
  let variants: ImportVariant[] = stored.variants.map((v) => ({ ...v, optionValues: [...v.optionValues] }));
  const optionsIn = json<unknown>(form, "options");
  if (optionsIn !== undefined) {
    if (!Array.isArray(optionsIn) || optionsIn.length !== stored.options.length) {
      throw new ValidationError("options", "The options changed since this page loaded. Reload and try again.");
    }
    const names = new Set<string>();
    options = stored.options.map((orig, i) => {
      const o = optionsIn[i] as { name?: unknown; values?: unknown };
      const name = typeof o?.name === "string" ? o.name.trim() : "";
      if (!name) throw new ValidationError("options", "Every option needs a name.");
      if (name.length > MAX_TEXT) throw new ValidationError("options", `Keep option names under ${MAX_TEXT} characters.`);
      if (names.has(name.toLowerCase())) throw new ValidationError("options", "Two options have the same name.");
      names.add(name.toLowerCase());
      if (!Array.isArray(o.values) || o.values.length !== orig.values.length) {
        throw new ValidationError("options", "The option values changed since this page loaded. Reload and try again.");
      }
      const vals = o.values.map((v) => (typeof v === "string" ? v.trim() : ""));
      if (vals.some((v) => !v || v.length > MAX_TEXT)) {
        throw new ValidationError("options", `Every ${name} value needs a name under ${MAX_TEXT} characters.`);
      }
      if (new Set(vals.map((v) => v.toLowerCase())).size !== vals.length) {
        throw new ValidationError("options", `${name} has two values with the same name.`);
      }
      return { name, values: vals };
    });
    // Carry value renames onto the variants.
    variants = variants.map((v) => ({
      ...v,
      optionValues: v.optionValues.map((val, i) => {
        const k = stored.options[i]?.values.indexOf(val) ?? -1;
        return k >= 0 ? options[i].values[k] : val;
      }),
    }));
  }

  // Variants: enabled, price, compare-at. Cost stays the supplier's.
  const variantsIn = json<unknown>(form, "variants");
  if (variantsIn !== undefined) {
    if (!Array.isArray(variantsIn)) throw new ValidationError("variants", "The variants couldn't be read. Reload and try again.");
    const byIndex = new Map<number, Record<string, unknown>>();
    for (const item of variantsIn) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const index = Number(rec.index);
      if (!Number.isInteger(index) || index < 0 || index >= variants.length) {
        throw new ValidationError("variants", "A variant no longer exists. Reload the page and try again.");
      }
      if (String(rec.sourceSkuId ?? "") !== String(variants[index].sourceSkuId ?? "")) {
        throw new ValidationError("variants", "The variants changed since this page loaded. Reload and try again.");
      }
      byIndex.set(index, rec);
    }
    variants = variants.map((v, i) => {
      const rec = byIndex.get(i);
      if (!rec) return v;
      const label = v.optionValues.length ? v.optionValues.join(" / ") : "The variant";
      const price = money(rec.price, "variants", label, false) as number;
      const compareAtPrice = money(rec.compareAtPrice, "variants", `${label} compare-at`, true);
      return { ...v, enabled: rec.enabled === true, price, compareAtPrice: compareAtPrice && compareAtPrice > 0 ? compareAtPrice : null };
    });
  }

  return {
    title,
    descriptionHtml,
    vendor,
    productType,
    tags: tags.join(", "),
    imagesJson: JSON.stringify(images),
    optionsJson: JSON.stringify(options),
    variantsJson: JSON.stringify(variants),
  };
}

// ---------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session, billing } = await authenticate.admin(request);
  const shop = session.shop;
  // Plan read the same way as every other route (lib/plan.server.ts); failures fall back to Starter.
  const [row, settings, plan] = await Promise.all([findOwned(shop, params.id), getSettings(shop), getPlan(billing)]);
  if (!row) notFound();

  let product: EditableProduct;
  try {
    product = toEditable(row);
  } catch (e) {
    console.error(`Editor: unreadable product ${row.id}`, e);
    throw new Response("This product's saved data couldn't be read. Re-import it from the supplier link.", { status: 422 });
  }

  const rules: PricingRulesView = rulesFrom(settings);
  const defaultStatus: ProductStatusDefault = settings.defaultProductStatus === "ACTIVE" ? "ACTIVE" : "DRAFT";
  return {
    product,
    rules,
    defaultStatus,
    adminUrl: adminUrlFor(row.shopifyProductId),
    aiLocked: !plan.features.aiCopy,
    upgradeHref: UPGRADE_HREF,
    shipToCountry: settings.shipToCountry || "US",
  };
};

// ---------------------------------------------------------------------------
// Action
// ---------------------------------------------------------------------------

type Intent = "save" | "reprice" | "push" | "delete";

export type EditorActionData =
  | { intent: Intent; ok: true; message: string; adminUrl?: string | null }
  | { intent: Intent | "unknown"; ok: false; error: string; field?: string };

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session, redirect } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "") as Intent;

  const row = await findOwned(shop, params.id);
  if (!row) notFound();

  const fail = (e: unknown, fallback: string): EditorActionData => {
    if (e instanceof ValidationError) return { intent, ok: false, error: e.message, field: e.field };
    console.error(`Editor ${intent} failed for ${row.id}`, e);
    return { intent, ok: false, error: friendly(e, fallback) };
  };

  const save = async () => {
    const data = buildUpdate(form, row);
    const res = await db.importedProduct.updateMany({ where: { id: row.id, shop }, data });
    if (res.count === 0) notFound();
    return db.importedProduct.findFirstOrThrow({ where: { id: row.id, shop } });
  };

  switch (intent) {
    case "save": {
      try {
        await save();
        return { intent, ok: true, message: "Changes saved" } satisfies EditorActionData;
      } catch (e) {
        if (e instanceof Response) throw e;
        return fail(e, "Your changes couldn't be saved. Try again.");
      }
    }

    case "reprice": {
      try {
        const saved = await save();
        const settings = await getSettings(shop);
        const current = parseImported(saved);
        // Re-price every variant from its cost, keeping which ones are enabled.
        const repriced = priceVariants(current.variants, rulesFrom(settings));
        await db.importedProduct.updateMany({
          where: { id: row.id, shop },
          data: { variantsJson: JSON.stringify(repriced) },
        });
        return { intent, ok: true, message: "Pricing rules applied" } satisfies EditorActionData;
      } catch (e) {
        if (e instanceof Response) throw e;
        return fail(e, "Pricing rules couldn't be applied. Try again.");
      }
    }

    case "push": {
      const statusIn = String(form.get("status") ?? "");
      const status: "DRAFT" | "ACTIVE" = statusIn === "ACTIVE" ? "ACTIVE" : "DRAFT";
      try {
        const saved = await save();
        const result = await pushToShopify(admin.graphql, parseImported(saved), status);
        await db.importedProduct.updateMany({
          where: { id: row.id, shop },
          data: { status: "pushed", shopifyProductId: result.id, lastSyncedAt: new Date() },
        });
        return {
          intent,
          ok: true,
          message: row.shopifyProductId ? "Updated in Shopify" : status === "ACTIVE" ? "Live in your store" : "Pushed to Shopify as a draft",
          adminUrl: adminUrlFor(result.id),
        } satisfies EditorActionData;
      } catch (e) {
        if (e instanceof Response) throw e;
        return fail(e, "Shopify didn't accept the product. Check the variants and try again.");
      }
    }

    case "delete": {
      await db.importedProduct.deleteMany({ where: { id: row.id, shop } });
      return redirect("/app/import");
    }

    default:
      return { intent: "unknown", ok: false, error: "Unknown action." } satisfies EditorActionData;
  }
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function draftForm(intent: Intent, draft?: EditorDraft, status?: ProductStatusDefault): FormData {
  const fd = new FormData();
  fd.set("intent", intent);
  if (draft) {
    fd.set("title", draft.title);
    fd.set("descriptionHtml", draft.descriptionHtml);
    fd.set("vendor", draft.vendor);
    fd.set("productType", draft.productType);
    fd.set("tags", JSON.stringify(draft.tags));
    fd.set("images", JSON.stringify(draft.images));
    fd.set("options", JSON.stringify(draft.options));
    fd.set("variants", JSON.stringify(draft.variants));
  }
  if (status) fd.set("status", status);
  return fd;
}

export default function ProductEditorRoute() {
  const { product, rules, defaultStatus, adminUrl, aiLocked, upgradeHref, shipToCountry } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<EditorActionData>({ key: `editor-${product.id}` });
  const shopify = useAppBridge();

  const pendingIntent = fetcher.state !== "idle" ? (String(fetcher.formData?.get("intent") ?? "") as Intent) : null;
  const busy: EditorBusy =
    pendingIntent === "save" || pendingIntent === "reprice" || pendingIntent === "push" || pendingIntent === "delete" ? pendingIntent : null;

  // Toast each finished action once.
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const d = fetcher.data;
    if (fetcher.state !== "idle" || !d || handled.current === d) return;
    handled.current = d;
    if (d.ok) shopify.toast.show(d.message);
    else shopify.toast.show(d.error, { isError: true });
  }, [fetcher.state, fetcher.data, shopify]);

  const result = fetcher.state === "idle" ? fetcher.data : undefined;
  const error = result && !result.ok ? result.error : null;
  const field = result && !result.ok ? result.field : undefined;
  const fieldErrors = useMemo(() => (field && error ? { [field]: error } : {}), [field, error]);
  const pushedUrl = (result && result.ok && result.adminUrl) || adminUrl;

  return (
    <EditorView
      product={product}
      rules={rules}
      defaultStatus={defaultStatus}
      busy={busy}
      error={error}
      fieldErrors={fieldErrors}
      adminUrl={pushedUrl}
      backHref="/app/import"
      aiLocked={aiLocked}
      upgradeHref={upgradeHref}
      shipToCountry={shipToCountry}
      onSave={(draft) => fetcher.submit(draftForm("save", draft), { method: "post" })}
      onReprice={(draft) => fetcher.submit(draftForm("reprice", draft), { method: "post" })}
      onPush={(draft, status) => fetcher.submit(draftForm("push", draft, status), { method: "post" })}
      onDelete={() => {
        fetcher.submit(draftForm("delete"), { method: "post" });
      }}
    />
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

export function ErrorBoundary() {
  const error = useRouteError();
  // Our own 404/422 get a designed page; Shopify auth responses go to the boundary helper.
  if (isRouteErrorResponse(error) && (error.status === 404 || error.status === 422)) {
    const missing = error.status === 404;
    return (
      <AppShell backdrop="quiet">
        <MotionPage>
          <PageHeader eyebrow="Product editor" title={missing ? "Product not found" : "Product can't be opened"} back={{ href: "/app/import", label: "Import list" }} />
          <GlassCard padding="lg">
            <EmptyState
              art="import"
              title={missing ? "This product isn't in your import list" : "This product's data couldn't be read"}
              body={
                missing
                  ? "It may have been removed, or the link points to another store. Open your import list to pick a product to edit."
                  : "Re-import it from the supplier link to refresh its details, variants and prices."
              }
              action={
                <Button href="/app/import" variant="primary" icon="arrow-right">
                  Go to import list
                </Button>
              }
            />
          </GlassCard>
        </MotionPage>
      </AppShell>
    );
  }
  return boundary.error(error);
}
