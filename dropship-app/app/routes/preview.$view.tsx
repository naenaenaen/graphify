import { Suspense } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData } from "react-router";
import { AppShell, MotionPage, PageHeader, Skeleton, GlassCard } from "../components/ui";
import { PreviewBoundary, SELF_FRAMED, findPreview } from "../components/ui/dev/previewRegistry";

// Dev-only: renders one presentational view with mock data so designs can be
// reviewed and screenshot without a Shopify store.
export const loader = async ({ params }: LoaderFunctionArgs) => {
  if (process.env.NODE_ENV === "production") {
    throw new Response("Not found", { status: 404 });
  }
  const entry = findPreview(params.view);
  if (!entry) throw new Response("Unknown view", { status: 404 });
  return { name: entry.name };
};

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: data ? `${data.name} preview · DropFlow` : "Preview · DropFlow" },
];

function PreviewFallback() {
  return (
    <div className="df-page" aria-busy="true" aria-label="Loading preview">
      <div className="df-stack" style={{ ["--df-gap" as string]: "10px" }}>
        <Skeleton width={90} height={12} />
        <Skeleton width="42%" height={36} radius={10} />
        <Skeleton width="58%" height={16} />
      </div>
      <div className="df-grid df-grid--4">
        {Array.from({ length: 4 }, (_, i) => (
          <GlassCard key={i} padding="md">
            <div className="df-stack" style={{ ["--df-gap" as string]: "10px" }}>
              <Skeleton width="50%" height={12} />
              <Skeleton width="70%" height={26} radius={8} />
            </div>
          </GlassCard>
        ))}
      </div>
      <GlassCard padding="md">
        <div className="df-stack">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} height={44} radius={10} />
          ))}
        </div>
      </GlassCard>
    </div>
  );
}

export default function PreviewView() {
  const { name } = useLoaderData<typeof loader>();
  const entry = findPreview(name);

  if (!entry) {
    return (
      <AppShell>
        <MotionPage>
          <PageHeader title="Unknown view" subtitle="Pick a view from the bar above." />
        </MotionPage>
      </AppShell>
    );
  }

  const View = entry.Component;
  const body = (
    <PreviewBoundary name={entry.name}>
      <Suspense fallback={<PreviewFallback />}>
        <View />
      </Suspense>
    </PreviewBoundary>
  );

  if (SELF_FRAMED.has(entry.name)) return <div key={entry.name}>{body}</div>;
  return <AppShell key={entry.name}>{body}</AppShell>;
}
