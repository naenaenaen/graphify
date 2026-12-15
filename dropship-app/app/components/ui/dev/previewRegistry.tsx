// Dev-only registry for the /preview gallery. Discovers every
// app/components/views/<Name>View.tsx with import.meta.glob, so views that
// do not exist yet (or fail to load) render a friendly placeholder instead
// of crashing the gallery.

import { Component, lazy, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { defaultPreviewProps } from "../../views/mocks";
import { EmptyState } from "../EmptyState";
import { GlassCard } from "../GlassCard";
import { Button } from "../Button";

/** Views the contract defines, in gallery order. Others found on disk are appended. */
export const CORE_VIEWS = ["Dashboard", "Import", "Editor", "Products", "Orders", "Settings", "Landing"] as const;

/** Views that draw their own page chrome and backdrop. */
export const SELF_FRAMED = new Set(["Landing"]);

type ViewModule = Record<string, unknown> & {
  default?: unknown;
  previewProps?: Record<string, unknown>;
};

const modules = import.meta.glob<ViewModule>("../../views/*View.tsx");

function nameFromPath(path: string): string | null {
  const m = /\/([A-Za-z0-9]+)View\.tsx$/.exec(path);
  return m ? m[1] : null;
}

const loaders = new Map<string, () => Promise<ViewModule>>();
for (const [path, load] of Object.entries(modules)) {
  const name = nameFromPath(path);
  if (name) loaders.set(name, load);
}

export interface PreviewEntry {
  name: string;
  available: boolean;
  Component: ComponentType;
}

function Placeholder({ name, reason }: { name: string; reason: string }) {
  return (
    <GlassCard padding="lg">
      <EmptyState
        art="products"
        title={`${name} view is not ready yet`}
        body={reason}
        action={
          <Button href="/preview" variant="secondary" icon="chevron-left">
            All previews
          </Button>
        }
      />
    </GlassCard>
  );
}

function pickComponent(mod: ViewModule, name: string): ComponentType<Record<string, unknown>> | null {
  const candidate = mod[`${name}View`] ?? mod.default ?? mod[`${name}Showcase`];
  return typeof candidate === "function" || (typeof candidate === "object" && candidate !== null)
    ? (candidate as ComponentType<Record<string, unknown>>)
    : null;
}

function makeLazy(name: string): ComponentType {
  const load = loaders.get(name);
  return lazy(async () => {
    if (!load) {
      return {
        default: () => (
          <Placeholder
            name={name}
            reason={`Create app/components/views/${name}View.tsx exporting ${name}View to see it here.`}
          />
        ),
      };
    }
    try {
      const mod = await load();
      const View = pickComponent(mod, name);
      if (!View) {
        return {
          default: () => (
            <Placeholder name={name} reason={`${name}View.tsx loaded but exports no ${name}View or default component.`} />
          ),
        };
      }
      const props = mod.previewProps ?? defaultPreviewProps[name] ?? {};
      return { default: () => <View {...props} /> };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        default: () => <Placeholder name={name} reason={`It failed to load: ${message}`} />,
      };
    }
  });
}

/** The kit showcase is built in and always available. */
const KIT = "Kit";
loaders.set(KIT, () => import("./KitShowcase") as unknown as Promise<ViewModule>);

const allNames = [KIT, ...CORE_VIEWS, ...[...loaders.keys()].filter((n) => n !== KIT && !(CORE_VIEWS as readonly string[]).includes(n)).sort()];

export const PREVIEW_VIEWS: PreviewEntry[] = allNames.map((name) => ({
  name,
  available: loaders.has(name),
  Component: makeLazy(name),
}));

export function findPreview(name: string | undefined): PreviewEntry | undefined {
  if (!name) return undefined;
  const key = name.toLowerCase().replace(/view$/, "");
  return PREVIEW_VIEWS.find((v) => v.name.toLowerCase() === key);
}

/** Catches render errors in a single preview so the gallery stays usable. */
export class PreviewBoundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[preview] ${this.props.name}View crashed`, error, info.componentStack);
  }

  componentDidUpdate(prev: { name: string }) {
    if (prev.name !== this.props.name && this.state.error) this.setState({ error: null });
  }

  render() {
    if (this.state.error) {
      return <Placeholder name={this.props.name} reason={`It threw while rendering: ${this.state.error.message}`} />;
    }
    return this.props.children;
  }
}
