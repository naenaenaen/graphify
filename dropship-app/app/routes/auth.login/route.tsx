import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { useActionData, useLoaderData, useNavigation } from "react-router";

import { login } from "../../shopify.server";
import { LoginScreen } from "../../components/views/LandingView";
import { loginErrorMessage } from "./error.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const errors = loginErrorMessage(await login(request));
  const shop = new URL(request.url).searchParams.get("shop") ?? "";

  // Only echo back something that looks like a shop domain, capped in length.
  const defaultShop = /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,254}$/.test(shop) ? shop : "";

  return { errors, defaultShop };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  // login() reads the form body itself, so read the submitted shop from a clone.
  const form = await request.clone().formData();
  const errors = loginErrorMessage(await login(request));
  const submitted = String(form.get("shop") ?? "").trim().slice(0, 255);

  return {
    errors,
    defaultShop: submitted,
  };
};

export const meta: MetaFunction = () => [{ title: "Log in · DropFlow" }];

export default function Auth() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const { errors, defaultShop } = actionData || loaderData;
  const submitting = navigation.state !== "idle" && navigation.formAction?.startsWith("/auth/login") === true;

  return (
    <LoginScreen
      key={defaultShop}
      showForm
      errors={errors}
      submitting={submitting}
      defaultShop={defaultShop}
    />
  );
}
