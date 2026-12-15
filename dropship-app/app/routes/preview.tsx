import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Link, Outlet, useLoaderData, useParams } from "react-router";
import { PREVIEW_VIEWS } from "../components/ui/dev/previewRegistry";

// Dev-only layout for the view gallery. 404s in production.
export const loader = async (_args: LoaderFunctionArgs) => {
  if (process.env.NODE_ENV === "production") {
    throw new Response("Not found", { status: 404 });
  }
  return { views: PREVIEW_VIEWS.map((v) => v.name) };
};

export const meta: MetaFunction = () => [{ title: "DropFlow previews" }];

export default function PreviewLayout() {
  const { views } = useLoaderData<typeof loader>();
  const params = useParams();
  return (
    <>
      <nav className="df-preview-nav" aria-label="Preview views">
        <Link to="/preview" className="df-preview-nav__brand df-brand">
          <span className="df-brand__mark" aria-hidden="true" />
          DropFlow previews
        </Link>
        {views.map((name) => (
          <Link
            key={name}
            to={`/preview/${name}`}
            aria-current={params.view?.toLowerCase() === name.toLowerCase() ? "page" : undefined}
          >
            {name}
          </Link>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
