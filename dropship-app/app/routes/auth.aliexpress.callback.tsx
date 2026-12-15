import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect, useLoaderData } from "react-router";
import db from "../db.server";
import { getSettings } from "../lib/settings.server";
import { aliexpressConfigured, exchangeCode } from "../lib/sources/aliexpress.server";
import { adminSettingsUrl, verifyOAuthState } from "../lib/aliexpress-oauth.server";
import { AppShell, EmptyState, GlassCard, MotionPage } from "../components/ui";

/**
 * AliExpress OAuth return. Public: AliExpress sends the merchant's browser
 * here outside Shopify admin, so there is no Shopify session. The signed
 * `state` (see lib/aliexpress-oauth.server.ts) identifies the shop.
 *
 * On success the tokens are stored on that shop's ShopSettings and the
 * merchant goes back to Settings inside Shopify admin. When the shop is known
 * but the exchange fails, they go back with `aliexpress_error`. Only when the
 * state itself can't be trusted does this route render its own page.
 */

const CODE = /^[A-Za-z0-9_\-.~]{1,512}$/;

type Failure = { title: string; body: string };

function fail(title: string, body: string, status: number) {
  return data<{ failure: Failure }>({ failure: { title, body } }, { status, headers: { "Cache-Control": "no-store" } });
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const providerError = url.searchParams.get("error") || url.searchParams.get("error_description");

  let check: ReturnType<typeof verifyOAuthState>;
  try {
    check = verifyOAuthState(state);
  } catch (e) {
    console.error("AliExpress callback: state could not be verified", e);
    return fail(
      "DropFlow isn't fully configured",
      "The server is missing SHOPIFY_API_SECRET, so this sign-in can't be verified. Set it, restart the app, and connect again from Settings.",
      500,
    );
  }

  if (!check.ok) {
    if (check.reason === "expired") {
      return fail(
        "This sign-in link expired",
        "AliExpress sign-in links last 15 minutes. Open DropFlow in Shopify admin and choose Connect AliExpress again.",
        400,
      );
    }
    return fail(
      "We couldn't verify this sign-in",
      "The request didn't come from a DropFlow connect attempt. Open DropFlow in Shopify admin and choose Connect AliExpress again.",
      400,
    );
  }

  const shop = check.shop;
  const back = (params: Record<string, string>) =>
    redirect(adminSettingsUrl(shop, params), { headers: { "Cache-Control": "no-store" } });

  // The merchant declined on AliExpress's consent page.
  if (providerError || !code) return back({ aliexpress_error: "denied" });
  if (!CODE.test(code)) return back({ aliexpress_error: "invalid" });
  if (!aliexpressConfigured()) return back({ aliexpress_error: "config" });

  try {
    const token = await exchangeCode(code);
    await getSettings(shop); // make sure the row exists
    await db.shopSettings.update({
      where: { shop },
      data: {
        aliexpressAccessToken: token.accessToken,
        aliexpressRefreshToken: token.refreshToken,
        aliexpressTokenExpiresAt: token.expiresAt,
        aliexpressAccount: token.account ? token.account.slice(0, 255) : null,
      },
    });
  } catch (e) {
    console.error(`AliExpress token exchange failed for ${shop}`, e);
    return back({ aliexpress_error: "exchange" });
  }

  return back({ connected: "1" });
};

export const meta: MetaFunction = () => [{ title: "Connect AliExpress · DropFlow" }];

export default function AliexpressCallbackRoute() {
  const { failure } = useLoaderData<typeof loader>();
  return (
    <AppShell backdrop="quiet">
      <MotionPage>
        <div style={{ maxWidth: 560, margin: "12vh auto 0", width: "100%" }}>
          <GlassCard padding="lg">
            <EmptyState art="import" title={failure.title} body={failure.body} />
          </GlassCard>
        </div>
      </MotionPage>
    </AppShell>
  );
}
