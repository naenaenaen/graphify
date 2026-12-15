import { useState } from "react";
import { AnimatePresence } from "motion/react";
import {
  AnimatedNumber,
  Badge,
  Button,
  EmptyState,
  GlassCard,
  ICON_NAMES,
  Icon,
  MotionPage,
  PageHeader,
  ProductThumb,
  Select,
  Skeleton,
  SkeletonText,
  SourceBadge,
  Stagger,
  StaggerItem,
  Stat,
  Tabs,
  TextField,
  Toggle,
} from "..";

const ITEMS = [
  { id: "a", title: "Minimalist Ceramic Pour-Over Mug", src: "/art/mock/mug.svg", source: "aliexpress" },
  { id: "b", title: "Adjustable LED Desk Lamp", src: "/art/mock/lamp.svg", source: "alibaba" },
  { id: "c", title: "Wireless Earbuds, 32h Playtime", src: "/art/mock/earbuds.svg", source: "temu" },
  { id: "d", title: "Cloud Knit Everyday Sneaker", src: "https://invalid.example/missing.jpg", source: "other" },
];

/** Living reference of every kit component (rendered at /preview/Kit). */
export function KitShowcase() {
  const [tab, setTab] = useState("all");
  const [items, setItems] = useState(ITEMS);
  const [revenue, setRevenue] = useState(16842.4);

  return (
    <MotionPage>
      <PageHeader
        eyebrow="Design system"
        title="DropFlow kit"
        subtitle="Every component, token and motion pattern in one place."
        back={{ href: "/preview", label: "All previews" }}
        actions={
          <>
            <Button variant="ghost" icon="refresh" onClick={() => setRevenue((r) => Math.round(r * 1.07 * 100) / 100)}>
              Bump numbers
            </Button>
            <Button variant="primary" icon="import">
              Import product
            </Button>
          </>
        }
      />

      <Stagger className="df-grid df-grid--4">
        <StaggerItem>
          <GlassCard>
            <Stat label="Revenue, 30 days" value={revenue} format="currency" delta={0.184} />
          </GlassCard>
        </StaggerItem>
        <StaggerItem>
          <GlassCard>
            <Stat label="Profit margin" value={0.58} format="percent" delta={-0.013} />
          </GlassCard>
        </StaggerItem>
        <StaggerItem>
          <GlassCard>
            <Stat label="Products pushed" value={27} delta={0.125} />
          </GlassCard>
        </StaggerItem>
        <StaggerItem>
          <GlassCard>
            <Stat label="Failed orders" value={1} delta={-0.5} invertDelta />
          </GlassCard>
        </StaggerItem>
      </Stagger>

      <GlassCard padding="md">
        <div className="df-section-title">
          <h2>Buttons</h2>
        </div>
        <div className="df-row">
          <Button variant="primary" size="lg" iconEnd="arrow-right">
            Push to Shopify
          </Button>
          <Button variant="primary">Save</Button>
          <Button variant="primary" loading>
            Saving
          </Button>
          <Button variant="secondary" icon="link">
            Paste link
          </Button>
          <Button variant="ghost" icon="external">
            Open in Shopify
          </Button>
          <Button variant="danger" icon="trash">
            Delete
          </Button>
          <Button variant="secondary" size="sm" icon="plus">
            Add
          </Button>
          <Button variant="secondary" icon="more" aria-label="More actions" />
          <Button variant="primary" disabled>
            Disabled
          </Button>
        </div>
      </GlassCard>

      <div className="df-grid df-grid--2">
        <GlassCard padding="md">
          <div className="df-section-title">
            <h2>Fields</h2>
          </div>
          <div className="df-stack">
            <TextField label="Product link" name="url" placeholder="https://www.aliexpress.com/item/..." prefix={<Icon name="link" />} hint="AliExpress, Alibaba and Temu links work." />
            <div className="df-grid df-grid--2">
              <TextField label="Markup" name="mult" type="number" defaultValue="2.4" suffix="x" />
              <TextField label="Fixed add" name="add" type="number" defaultValue="1.50" prefix="$" error="Use a positive amount." />
            </div>
            <Select
              label="Default status"
              name="status"
              defaultValue="DRAFT"
              options={[
                { label: "Draft", value: "DRAFT" },
                { label: "Active", value: "ACTIVE" },
              ]}
            />
            <TextField label="Description" name="desc" multiline defaultValue="A water-resistant rolltop backpack made from recycled canvas." />
            <Toggle label="Round prices" name="round" defaultChecked hint="Prices end in .99" />
            <Toggle label="Set compare-at price" name="cap" />
          </div>
        </GlassCard>

        <GlassCard padding="md">
          <div className="df-section-title">
            <h2>Lists, tabs and badges</h2>
          </div>
          <div className="df-stack">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "all", label: "All", count: items.length },
                { id: "pending", label: "Pending", count: 2 },
                { id: "placed", label: "Placed", count: 1 },
                { id: "shipped", label: "Shipped", count: 38 },
              ]}
            />
            <ul className="df-list">
              <AnimatePresence initial={false}>
                {items.map((it) => (
                  <StaggerItem as="li" key={it.id} className="df-list__item">
                    <ProductThumb src={it.src} alt={it.title} size={44} />
                    <div className="df-stack" style={{ ["--df-gap" as string]: "4px", flex: 1, minWidth: 0 }}>
                      <span className="df-truncate" style={{ fontWeight: 560 }}>
                        {it.title}
                      </span>
                      <SourceBadge source={it.source} />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="trash"
                      aria-label={`Remove ${it.title}`}
                      onClick={() => setItems((xs) => xs.filter((x) => x.id !== it.id))}
                    />
                  </StaggerItem>
                ))}
              </AnimatePresence>
            </ul>
            {items.length < ITEMS.length ? (
              <Button variant="secondary" size="sm" icon="refresh" onClick={() => setItems(ITEMS)}>
                Restore list
              </Button>
            ) : null}
            <div className="df-row">
              <Badge>Draft</Badge>
              <Badge tone="accent">New</Badge>
              <Badge tone="success" dot>
                Shipped
              </Badge>
              <Badge tone="warning" dot>
                Cost changed
              </Badge>
              <Badge tone="critical" dot>
                Failed
              </Badge>
            </div>
            <div className="df-row">
              <span className="df-muted df-small">Inline number:</span>
              <strong>
                <AnimatedNumber value={revenue} format="currency" />
              </strong>
            </div>
          </div>
        </GlassCard>
      </div>

      <div className="df-grid df-grid--3">
        <GlassCard padding="md">
          <div className="df-section-title">
            <h2>Loading</h2>
          </div>
          <div className="df-row df-row--nowrap" style={{ alignItems: "flex-start" }}>
            <Skeleton width={56} height={56} radius={12} />
            <SkeletonText lines={3} className="df-spacer" />
          </div>
        </GlassCard>
        <GlassCard padding="md" className="" style={{ gridColumn: "span 2" }}>
          <div className="df-section-title">
            <h2>Icons</h2>
          </div>
          <div className="df-row" style={{ ["--df-gap" as string]: "18px" }}>
            {ICON_NAMES.map((n) => (
              <span key={n} title={n} className="df-muted">
                <Icon name={n} size={20} />
              </span>
            ))}
          </div>
        </GlassCard>
      </div>

      <div className="df-grid df-grid--3">
        <GlassCard padding="none">
          <EmptyState art="import" title="Import your first product" body="Paste a link from AliExpress, Alibaba or Temu." action={<Button variant="primary" icon="import">Import product</Button>} />
        </GlassCard>
        <GlassCard padding="none">
          <EmptyState art="orders" title="No orders to fulfil" body="Orders with supplier products show up here as soon as customers check out." />
        </GlassCard>
        <GlassCard padding="none">
          <EmptyState art="products" title="Nothing pushed yet" body="Review a product in your import list and push it to your store." />
        </GlassCard>
      </div>

      <div className="df-grid df-grid--3">
        <GlassCard interactive onClick={() => setTab("shipped")}>
          <div className="df-stack" style={{ ["--df-gap" as string]: "6px" }}>
            <span className="df-h4">Interactive card</span>
            <span className="df-small df-muted">Hover to lift, click to jump to the Shipped tab.</span>
          </div>
        </GlassCard>
      </div>
    </MotionPage>
  );
}

export default KitShowcase;
