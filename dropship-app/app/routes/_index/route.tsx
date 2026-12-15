import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useLoaderData } from "react-router";

import { login } from "../../shopify.server";
import { LandingView } from "../../components/views/LandingView";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export const meta: MetaFunction = () => [
  { title: "DropFlow · Dropshipping for Shopify" },
  {
    name: "description",
    content:
      "Import products from AliExpress, Alibaba and Temu in one paste, price them with rules that protect your margin, and fulfil orders with tracking synced back to Shopify.",
  },
];

export default function Index() {
  const { showForm } = useLoaderData<typeof loader>();

  return <LandingView showForm={showForm} loginAction="/auth/login" />;
}
