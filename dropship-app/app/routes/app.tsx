import { useContext, useRef, type ReactNode } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import {
  UNSAFE_DataRouterStateContext as DataRouterStateContext,
  UNSAFE_LocationContext as LocationContext,
  useLoaderData,
  useLocation,
  useOutlet,
  useRouteError,
} from "react-router";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { authenticate } from "../shopify.server";
import { AppShell } from "../components/ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

/**
 * One page in the transition. While it is the current page it renders the live
 * outlet. Once it starts leaving, the router has already moved on (its loader
 * data is gone), so it keeps rendering the last outlet it had, with the router
 * state and location frozen at that moment, until the exit animation ends.
 */
function TransitionPage({ live }: { live: ReactNode }) {
  const present = useIsPresent();
  const routerState = useContext(DataRouterStateContext);
  const location = useContext(LocationContext);

  const frozen = useRef({ outlet: live, routerState, location });
  if (present) frozen.current = { outlet: live, routerState, location };

  if (present) return <>{live}</>;

  const snapshot = frozen.current;
  let content: ReactNode = snapshot.outlet;
  if (snapshot.location) {
    content = <LocationContext.Provider value={snapshot.location}>{content}</LocationContext.Provider>;
  }
  if (snapshot.routerState) {
    content = (
      <DataRouterStateContext.Provider value={snapshot.routerState}>{content}</DataRouterStateContext.Provider>
    );
  }
  return <>{content}</>;
}

function AnimatedOutlet() {
  const location = useLocation();
  const outlet = useOutlet();
  const reduced = useReducedMotion() ?? false;

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        className="df-route"
        // Pages run their own enter animation (MotionPage); the wrapper only
        // handles a quick, quiet exit so the next page can rise into place.
        initial={{ opacity: 1 }}
        animate={{ opacity: 1 }}
        exit={
          reduced
            ? { opacity: 0, transition: { duration: 0.12 } }
            : { opacity: 0, y: -4, filter: "blur(2px)", transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }
        }
      >
        <TransitionPage live={outlet} />
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Home</s-link>
        <s-link href="/app/import">Import</s-link>
        <s-link href="/app/products">Products</s-link>
        <s-link href="/app/orders">Orders</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>
      <AppShell>
        <AnimatedOutlet />
      </AppShell>
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
