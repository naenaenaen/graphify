import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData } from "react-router";
import { AppShell, Badge, GlassCard, Icon, MotionPage, PageHeader, Stagger, StaggerItem } from "../components/ui";
import type { IconName } from "../components/ui";
import { PREVIEW_VIEWS } from "../components/ui/dev/previewRegistry";

export const loader = async (_args: LoaderFunctionArgs) => {
  if (process.env.NODE_ENV === "production") {
    throw new Response("Not found", { status: 404 });
  }
  return { views: PREVIEW_VIEWS.map((v) => ({ name: v.name, available: v.available })) };
};

export const meta: MetaFunction = () => [{ title: "Previews · DropFlow" }];

const DESCRIPTIONS: Record<string, { body: string; icon: IconName }> = {
  Kit: { body: "Design system reference: every component, state and motion pattern.", icon: "sparkle" },
  Dashboard: { body: "Stats, quick import, recent activity and the setup checklist.", icon: "home" },
  Import: { body: "Paste a supplier link and manage the import list.", icon: "import" },
  Editor: { body: "Details, images, variants and pricing before pushing.", icon: "sparkle" },
  Products: { body: "Pushed products, supplier sync and Shopify links.", icon: "box" },
  Orders: { body: "Place supplier orders and add tracking.", icon: "truck" },
  Settings: { body: "Pricing rules, AliExpress connection and extension token.", icon: "settings" },
  Landing: { body: "Public marketing page with hero art and shop login.", icon: "store" },
};

export default function PreviewIndex() {
  const { views } = useLoaderData<typeof loader>();
  return (
    <AppShell backdrop="hero">
      <MotionPage>
        <PageHeader
          eyebrow="Development"
          title="View gallery"
          subtitle="Every DropFlow screen rendered with mock data, no Shopify store needed."
        />
        <Stagger className="df-grid df-grid--3">
          {views.map((v) => {
            const d = DESCRIPTIONS[v.name] ?? { body: "Additional view.", icon: "sparkle" as IconName };
            return (
              <StaggerItem key={v.name} style={{ height: "100%" }}>
                <GlassCard as="a" href={`/preview/${v.name}`} interactive padding="md" style={{ height: "100%" }}>
                  <div className="df-stack" style={{ ["--df-gap" as string]: "10px" }}>
                    <div className="df-row df-row--between">
                      <span className="df-row" style={{ ["--df-gap" as string]: "8px" }}>
                        <Icon name={d.icon} size={18} />
                        <span className="df-h4">{v.name}</span>
                      </span>
                      {v.available ? <Badge tone="success" dot>Ready</Badge> : <Badge>Not built</Badge>}
                    </div>
                    <p className="df-small df-muted">{d.body}</p>
                  </div>
                </GlassCard>
              </StaggerItem>
            );
          })}
        </Stagger>
      </MotionPage>
    </AppShell>
  );
}
