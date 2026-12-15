import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { aliexpressConfigured, authorizeUrl } from "../lib/sources/aliexpress.server";
import { aliexpressRedirectUri, appBaseUrl, createOAuthState } from "../lib/aliexpress-oauth.server";
import { Button, EmptyState, GlassCard, MotionPage, PageHeader } from "../components/ui";

type ConnectProblem = { title: string; body: string };

/**
 * Starts the AliExpress OAuth flow. AliExpress refuses to render its consent
 * page inside Shopify admin's iframe, so this leaves the iframe with the
 * App Bridge-aware `redirect(url, { target: "_top" })` helper: document loads
 * get a page that breaks out to the top window, client-side navigations get
 * App Bridge redirect headers.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, redirect } = await authenticate.admin(request);

  if (!aliexpressConfigured()) {
    return {
      problem: {
        title: "AliExpress API keys are missing",
        body: "Set ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET on the server, restart the app, then connect again.",
      } satisfies ConnectProblem,
    };
  }
  if (!appBaseUrl() || !process.env.SHOPIFY_API_SECRET) {
    return {
      problem: {
        title: "The app URL isn't configured",
        body: "Set SHOPIFY_APP_URL and SHOPIFY_API_SECRET on the server so AliExpress can send you back to DropFlow.",
      } satisfies ConnectProblem,
    };
  }

  const state = createOAuthState(session.shop);
  const url = authorizeUrl(aliexpressRedirectUri(), state);
  throw redirect(url, { target: "_top" });
};

export default function AliexpressConnectRoute() {
  const { problem } = useLoaderData<typeof loader>();
  return (
    <MotionPage>
      <PageHeader
        eyebrow="AliExpress"
        title="Connect your account"
        back={{ href: "/app/settings", label: "Settings" }}
      />
      <GlassCard padding="lg">
        <EmptyState
          art="import"
          title={problem.title}
          body={problem.body}
          action={
            <Button href="/app/settings" variant="secondary" icon="chevron-left">
              Back to settings
            </Button>
          }
        />
      </GlassCard>
    </MotionPage>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
