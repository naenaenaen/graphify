import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AnimatedNumber,
  Badge,
  Button,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  Stagger,
  StaggerItem,
  Tabs,
  cx,
  formatDate,
  formatMoney,
  formatNumber,
  gentleSpring,
  spring,
  staggerItemVariants,
} from "../ui";
import {
  ANNUAL_MONTHS_CHARGED,
  CURRENCY,
  PLANS,
  PLAN_ORDER,
  annualSaving,
  chargeAmount,
  effectiveMonthlyPrice,
  planKeyFor,
  tierRank,
  type BillingCycle,
  type BillingPlanKey,
  type CurrentPlan,
  type PlanTier,
} from "../../lib/billing";
import "../../styles/features/billing.css";

// ---------------------------------------------------------------------------
// Data contract (plain, serialisable: produced by routes/app.billing.tsx)
// ---------------------------------------------------------------------------

export interface BillingUsage {
  importsThisMonth: number;
  /** null when the plan is unlimited. */
  limit: number | null;
  /** ISO date when the monthly import count resets. */
  resetsOn: string;
}

export interface BillingData {
  current: CurrentPlan;
  usage: BillingUsage;
  /** Charges are created as test charges (non-production). */
  testMode: boolean;
}

export type BillingPending =
  | { intent: "subscribe"; planKey: BillingPlanKey }
  | { intent: "cancel" }
  | null;

export interface BillingViewProps {
  data: BillingData;
  pending?: BillingPending;
  error?: string | null;
  onSubscribe: (planKey: BillingPlanKey) => void;
  onCancel: () => void;
}

// ---------------------------------------------------------------------------
// Comparison table rows
// ---------------------------------------------------------------------------

type CellValue = boolean | string;

interface ComparisonRow {
  label: string;
  hint?: string;
  values: Record<PlanTier, CellValue>;
}

interface ComparisonGroup {
  title: string;
  rows: ComparisonRow[];
}

function importsCell(tier: PlanTier): string {
  const n = PLANS[tier].importsPerMonth;
  return n === null ? "Unlimited" : formatNumber(n);
}

function aiRewritesCell(tier: PlanTier): CellValue {
  const n = PLANS[tier].aiRewritesPerMonth;
  return n > 0 ? formatNumber(n) : false;
}

const COMPARISON: ComparisonGroup[] = [
  {
    title: "Import",
    rows: [
      {
        label: "Product imports per month",
        values: { starter: importsCell("starter"), pro: importsCell("pro"), scale: importsCell("scale") },
      },
      { label: "AliExpress, Alibaba and Temu", values: { starter: true, pro: true, scale: true } },
      { label: "Browser extension import", values: { starter: true, pro: true, scale: true } },
      { label: "Pricing rules and push to Shopify", values: { starter: true, pro: true, scale: true } },
      {
        label: "AI product copy",
        hint: "Rewrite titles and descriptions in your store's voice.",
        values: {
          starter: PLANS.starter.features.aiCopy,
          pro: PLANS.pro.features.aiCopy,
          scale: PLANS.scale.features.aiCopy,
        },
      },
      {
        label: "AI rewrites per month",
        hint: "Each rewrite or translation counts as one. Resets on the first of the month.",
        values: { starter: aiRewritesCell("starter"), pro: aiRewritesCell("pro"), scale: aiRewritesCell("scale") },
      },
    ],
  },
  {
    title: "Fulfil",
    rows: [
      { label: "Supplier order tracking", values: { starter: true, pro: true, scale: true } },
      {
        label: "Auto-order on AliExpress",
        hint: "Place supplier orders as soon as a customer pays.",
        values: {
          starter: PLANS.starter.features.autoOrderAliexpress,
          pro: PLANS.pro.features.autoOrderAliexpress,
          scale: PLANS.scale.features.autoOrderAliexpress,
        },
      },
      {
        label: "Automatic price and stock sync",
        hint: "Keep cost, price and inventory in step with the supplier.",
        values: {
          starter: PLANS.starter.features.autoSync,
          pro: PLANS.pro.features.autoSync,
          scale: PLANS.scale.features.autoSync,
        },
      },
    ],
  },
  {
    title: "Support",
    rows: [
      { label: "Help centre and email", values: { starter: true, pro: true, scale: true } },
      {
        label: "Priority support",
        values: {
          starter: PLANS.starter.features.prioritySupport,
          pro: PLANS.pro.features.prioritySupport,
          scale: PLANS.scale.features.prioritySupport,
        },
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function BillingView({ data, pending = null, error, onSubscribe, onCancel }: BillingViewProps) {
  const { current, usage, testMode } = data;
  const [cycle, setCycle] = useState<BillingCycle>(current.cycle ?? "monthly");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const busy = pending !== null;

  // Close the confirmation once the plan actually changes.
  useEffect(() => {
    setConfirmCancel(false);
  }, [current.planKey]);

  const currentName = PLANS[current.tier].name;
  const subtitle =
    current.tier === "starter"
      ? "You're on the free Starter plan. Upgrade when you need more imports or automation."
      : `You're on ${currentName}, billed ${current.cycle === "annual" ? "yearly" : "monthly"} through Shopify.`;

  return (
    <MotionPage className="df-billing">
      <PageHeader
        eyebrow="Plan and billing"
        title="Choose how DropFlow grows with you"
        subtitle={subtitle}
        actions={
          testMode ? (
            <Badge tone="warning" dot title="Charges are created as Shopify test charges and are never billed.">
              Test charges
            </Badge>
          ) : undefined
        }
      />

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="error"
            className="df-billing-alert"
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={spring}
          >
            <div className="df-billing-alert__inner">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <StaggerItem>
        <CurrentPlanPanel
          current={current}
          usage={usage}
          busy={busy}
          cancelling={pending?.intent === "cancel"}
          confirmCancel={confirmCancel}
          onAskCancel={() => setConfirmCancel(true)}
          onDismissCancel={() => setConfirmCancel(false)}
          onCancel={onCancel}
          cycle={cycle}
          pending={pending}
          onSubscribe={onSubscribe}
        />
      </StaggerItem>

      <StaggerItem className="df-billing-cycle">
        <Tabs
          label="Billing cycle"
          value={cycle}
          onChange={(id) => setCycle(id === "annual" ? "annual" : "monthly")}
          tabs={[
            { id: "monthly", label: "Monthly" },
            {
              id: "annual",
              label: (
                <span className="df-billing-cycle__annual">
                  Annual
                  <span className="df-billing-cycle__save">Save {12 - ANNUAL_MONTHS_CHARGED} months</span>
                </span>
              ),
            },
          ]}
        />
      </StaggerItem>

      <Stagger className="df-billing-plans" stagger={0.06}>
        {PLAN_ORDER.map((tier) => (
          <StaggerItem key={tier} className="df-billing-plans__slot">
            <PlanCard
              tier={tier}
              cycle={cycle}
              current={current}
              pending={pending}
              busy={busy}
              onSubscribe={onSubscribe}
              onDowngradeToStarter={() => setConfirmCancel(true)}
            />
          </StaggerItem>
        ))}
      </Stagger>

      <StaggerItem>
        <p className="df-billing-cycle__note" aria-live="polite">
          {cycle === "annual"
            ? `Annual plans are billed once a year: you pay for ${ANNUAL_MONTHS_CHARGED} months and get 12.`
            : `Switch to annual to pay for ${ANNUAL_MONTHS_CHARGED} months and get 12.`}
        </p>
      </StaggerItem>

      <StaggerItem>
        <ComparisonTable current={current.tier} />
      </StaggerItem>

      <StaggerItem>
        <BillingFaq />
      </StaggerItem>

      <StaggerItem>
        <p className="df-billing-footnote">
          Prices are in {CURRENCY}. Charges appear on your Shopify invoice, and Shopify asks you to approve every
          change. Switching plans takes effect right away; when you move to Starter, Shopify credits the unused part of
          your current period. Import allowances reset on the first day of each month (UTC).
        </p>
      </StaggerItem>
    </MotionPage>
  );
}

/** The quota resets at 00:00 UTC; show that calendar day, not the local one. */
function formatUtcDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(d);
}

// ---------------------------------------------------------------------------
// Current plan and usage
// ---------------------------------------------------------------------------

function CurrentPlanPanel({
  current,
  usage,
  busy,
  cancelling,
  confirmCancel,
  onAskCancel,
  onDismissCancel,
  onCancel,
  cycle,
  pending,
  onSubscribe,
}: {
  current: CurrentPlan;
  usage: BillingUsage;
  busy: boolean;
  cancelling: boolean;
  confirmCancel: boolean;
  onAskCancel: () => void;
  onDismissCancel: () => void;
  onCancel: () => void;
  cycle: BillingCycle;
  pending: BillingPending;
  onSubscribe: (k: BillingPlanKey) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const plan = PLANS[current.tier];
  const sub = current.subscription;
  const limit = usage.limit;
  const ratio = limit === null ? 0 : limit === 0 ? 1 : Math.min(1, usage.importsThisMonth / limit);
  // Meter tones (DESIGN.md conversion rule 6): neutral < 70%, warning 70-99%, critical at the limit.
  const tone = limit === null ? "ok" : ratio >= 1 ? "full" : ratio >= 0.7 ? "near" : "ok";
  const remaining = limit === null ? null : Math.max(0, limit - usage.importsThisMonth);
  const next = nextPaidTier(current.tier);
  const nextKey = next ? planKeyFor(next, cycle) : null;
  const nextImports = next ? PLANS[next].importsPerMonth : null;
  const nextAllowance = nextImports === null ? "unlimited imports" : `${formatNumber(nextImports)} imports a month`;
  const upgrading = !!nextKey && pending?.intent === "subscribe" && pending.planKey === nextKey;

  return (
    <GlassCard padding="lg" className="df-billing-current">
      <div className="df-billing-current__plan">
        <span className="df-eyebrow">Current plan</span>
        <div className="df-billing-current__name">
          <span>{plan.name}</span>
          {sub?.test ? <Badge tone="warning">Test</Badge> : null}
          {sub && sub.trialDays > 0 ? <Badge tone="accent">{sub.trialDays}-day trial</Badge> : null}
        </div>
        <p className="df-billing-current__meta">
          {sub ? (
            <>
              {formatMoney(chargeAmount(current.tier, current.cycle ?? "monthly"), CURRENCY)}
              {current.cycle === "annual" ? " a year" : " every 30 days"}
              {sub.currentPeriodEnd ? <> · renews {formatDate(sub.currentPeriodEnd)}</> : null}
            </>
          ) : (
            "Free, no card needed"
          )}
        </p>
        {sub ? (
          <div className="df-billing-current__actions">
            <AnimatePresence mode="wait" initial={false}>
              {confirmCancel ? (
                <motion.div
                  key="confirm"
                  className="df-billing-confirm"
                  initial={{ opacity: 0, y: reduced ? 0 : 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: reduced ? 0 : -4 }}
                  transition={spring}
                >
                  <span className="df-billing-confirm__text">
                    Move to Starter? Auto-order, AI copy and sync stop, and imports drop to{" "}
                    {formatNumber(PLANS.starter.importsPerMonth ?? 0)} a month.
                  </span>
                  <div className="df-billing-confirm__buttons">
                    <Button size="sm" variant="ghost" onClick={onDismissCancel} disabled={cancelling}>
                      Keep {plan.name}
                    </Button>
                    <Button size="sm" variant="danger" onClick={onCancel} loading={cancelling} disabled={busy && !cancelling}>
                      Cancel subscription
                    </Button>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="ask"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  <Button size="sm" variant="ghost" onClick={onAskCancel} disabled={busy}>
                    Cancel subscription
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ) : null}
        {next ? (
          // Fills the card's quiet half with the one thing worth knowing here:
          // what the next plan adds. Read from PLANS, so it never drifts.
          <div className="df-billing-current__next">
            <p className="df-billing-current__next-title">What {PLANS[next].name} adds</p>
            <ul className="df-billing-current__next-list">
              {splitHighlights(PLANS[next].highlights).items.slice(0, 3).map((h) => (
                <li key={h}>
                  <Icon name="check" size={14} />
                  {h}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="df-billing-usage" data-tone={tone}>
        <div className="df-billing-usage__head">
          <span className="df-billing-usage__label">Imports this month</span>
          <span className="df-billing-usage__value">
            <AnimatedNumber value={usage.importsThisMonth} />
            <span className="df-billing-usage__of">{limit === null ? " · unlimited" : ` of ${formatNumber(limit)}`}</span>
          </span>
        </div>
        <div
          className="df-billing-meter"
          role="meter"
          aria-label="Imports used this month"
          aria-valuemin={0}
          aria-valuemax={limit ?? undefined}
          aria-valuenow={usage.importsThisMonth}
          aria-valuetext={
            limit === null
              ? `${usage.importsThisMonth} imports, unlimited plan`
              : `${usage.importsThisMonth} of ${limit} imports used`
          }
        >
          <motion.span
            className="df-billing-meter__fill"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: limit === null ? 1 : ratio }}
            transition={reduced ? { duration: 0 } : gentleSpring}
          />
        </div>
        <p className="df-billing-usage__note">
          {limit === null
            ? "Your plan has no import limit."
            : remaining === 0
              ? `You've used this month's imports. Upgrade to keep importing, or wait until ${formatUtcDay(usage.resetsOn)}.`
              : `${formatNumber(remaining ?? 0)} left · resets ${formatUtcDay(usage.resetsOn)}`}
        </p>
        {next && nextKey && tone !== "ok" ? (
          <div className="df-billing-usage__upsell">
            {tone === "full" ? (
              <Button
                size="md"
                variant="primary"
                onClick={() => onSubscribe(nextKey)}
                loading={upgrading}
                disabled={busy && !upgrading}
                iconEnd="arrow-right"
              >
                Upgrade to {PLANS[next].name}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="link"
                onClick={() => onSubscribe(nextKey)}
                loading={upgrading}
                disabled={busy && !upgrading}
                iconEnd="arrow-right"
              >
                Get {nextAllowance} with {PLANS[next].name}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Plan card
// ---------------------------------------------------------------------------

interface CardAction {
  label: string;
  variant: "primary" | "secondary" | "outline" | "ghost";
  disabled: boolean;
  run?: () => void;
  planKey?: BillingPlanKey;
}

function cardAction(
  tier: PlanTier,
  cycle: BillingCycle,
  current: CurrentPlan,
  onSubscribe: (k: BillingPlanKey) => void,
  onDowngradeToStarter: () => void,
): CardAction {
  const name = PLANS[tier].name;
  if (tier === "starter") {
    if (current.tier === "starter") return { label: "Current plan", variant: "secondary", disabled: true };
    return { label: "Move to Starter", variant: "ghost", disabled: false, run: onDowngradeToStarter };
  }
  const key = planKeyFor(tier, cycle);
  if (current.planKey === key) return { label: "Current plan", variant: "secondary", disabled: true };
  if (current.tier === tier) {
    return {
      label: cycle === "annual" ? "Switch to annual" : "Switch to monthly",
      variant: "secondary",
      disabled: false,
      run: () => onSubscribe(key),
      planKey: key,
    };
  }
  const up = tierRank(tier) > tierRank(current.tier);
  // One filled blue CTA per row of cards: the next step up from the current plan.
  const primary = up && tier === nextPaidTier(current.tier);
  return {
    label: up ? `Upgrade to ${name}` : `Move to ${name}`,
    variant: primary ? "primary" : up ? "outline" : "secondary",
    disabled: false,
    run: () => onSubscribe(key),
    planKey: key,
  };
}

/** The paid tier one step above the given tier, if any. */
function nextPaidTier(tier: PlanTier): Exclude<PlanTier, "starter"> | null {
  const next = PLAN_ORDER[tierRank(tier) + 1];
  return next && next !== "starter" ? next : null;
}

/** Split "Everything in X" out of the highlights so it can lead the list. */
function splitHighlights(highlights: string[]): { inherits: string | null; items: string[] } {
  const inherits = highlights.find((h) => /^everything in /i.test(h)) ?? null;
  return { inherits, items: highlights.filter((h) => h !== inherits) };
}

function PlanCard({
  tier,
  cycle,
  current,
  pending,
  busy,
  onSubscribe,
  onDowngradeToStarter,
}: {
  tier: PlanTier;
  cycle: BillingCycle;
  current: CurrentPlan;
  pending: BillingPending;
  busy: boolean;
  onSubscribe: (k: BillingPlanKey) => void;
  onDowngradeToStarter: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const plan = PLANS[tier];
  const isCurrent = current.tier === tier;
  const free = plan.monthlyPrice === 0;
  const action = cardAction(tier, cycle, current, onSubscribe, onDowngradeToStarter);
  const loading =
    !!action.planKey && pending?.intent === "subscribe" && pending.planKey === action.planKey;
  const perMonth = effectiveMonthlyPrice(tier, cycle);
  const saving = annualSaving(tier);
  const { inherits, items } = splitHighlights(plan.highlights);

  return (
    <GlassCard
      as="article"
      padding="lg"
      interactive={!reduced}
      className={cx(
        "df-billing-plan",
        plan.recommended && "df-billing-plan--recommended df-card--featured",
        isCurrent && "df-billing-plan--current",
      )}
      aria-label={`${plan.name} plan${isCurrent ? ", current plan" : ""}`}
    >
      <header className="df-billing-plan__head">
        <h2 className="df-billing-plan__name">{plan.name}</h2>
        <div className="df-billing-plan__badges">
          {/* "Recommended" is our recommendation (PLANS[].recommended), not a popularity claim. */}
          {plan.recommended && !isCurrent ? <Badge tone="accent">Recommended</Badge> : null}
          {isCurrent ? (
            <Badge tone="success" dot>
              Current
            </Badge>
          ) : null}
        </div>
      </header>
      <p className="df-billing-plan__tagline">{plan.tagline}</p>

      <div className="df-billing-price">
        {free ? (
          <span className="df-billing-price__amount">Free</span>
        ) : (
          <>
            <span className="df-billing-price__amount">
              <AnimatedNumber value={perMonth} format="currency" currency={CURRENCY} decimals={2} />
            </span>
            <span className="df-billing-price__unit">/ month</span>
          </>
        )}
      </div>
      <div className="df-billing-price__sub">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={free ? "free" : cycle}
            initial={{ opacity: 0, y: reduced ? 0 : 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : -4 }}
            transition={spring}
          >
            {free ? (
              "Forever, no card needed"
            ) : cycle === "annual" ? (
              <>
                {formatMoney(chargeAmount(tier, "annual"), CURRENCY)} billed yearly ·{" "}
                <span className="df-billing-price__save">save {formatMoney(saving, CURRENCY)}</span>
              </>
            ) : (
              "Billed every 30 days"
            )}
          </motion.span>
        </AnimatePresence>
      </div>

      <Button
        block
        size="lg"
        variant={action.variant}
        disabled={action.disabled || (busy && !loading)}
        loading={loading}
        onClick={action.run}
        iconEnd={action.disabled ? undefined : "arrow-right"}
        icon={action.disabled && isCurrent ? "check" : undefined}
      >
        {action.label}
      </Button>

      <div className="df-billing-plan__features">
        <p className="df-billing-plan__inherits">{inherits ? `${inherits}, and:` : "Includes:"}</p>
        <ul className="df-billing-plan__list">
          {items.map((h) => (
            <li key={h}>
              <span className="df-billing-plan__check" aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
              {h}
            </li>
          ))}
        </ul>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Comparison table
// ---------------------------------------------------------------------------

function Cell({ value }: { value: CellValue }): ReactNode {
  if (typeof value === "string") return <span className="df-billing-table__text">{value}</span>;
  return value ? (
    <span className="df-billing-table__yes">
      <Icon name="check" size={14} title="Included" />
    </span>
  ) : (
    <span className="df-billing-table__no" aria-label="Not included" role="img">
      –
    </span>
  );
}

function ComparisonTable({ current }: { current: PlanTier }) {
  const reduced = useReducedMotion() ?? false;
  const item = useMemo(() => staggerItemVariants(reduced), [reduced]);
  return (
    <GlassCard padding="none" className="df-billing-compare">
      <div className="df-billing-compare__head">
        <h2 className="df-billing-compare__title">Compare plans</h2>
        <p className="df-billing-compare__sub">Every plan includes all three suppliers and one-click push to Shopify.</p>
      </div>
      {/* Focusable so keyboard users can scroll the table sideways on narrow screens. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="df-billing-table__scroll" tabIndex={0} role="region" aria-label="Plan comparison table">
        <table className="df-billing-table">
          <caption className="df-visually-hidden">Features included in each DropFlow plan</caption>
          <thead>
            <tr>
              <th scope="col" className="df-billing-table__feature">
                <span className="df-visually-hidden">Feature</span>
              </th>
              {PLAN_ORDER.map((tier) => (
                <th
                  key={tier}
                  scope="col"
                  className={cx(
                    PLANS[tier].recommended && "df-billing-table__col--recommended",
                    tier === current && "df-billing-table__col--current",
                  )}
                >
                  <span className="df-billing-table__plan">{PLANS[tier].name}</span>
                  {tier === current ? <span className="df-billing-table__you">Your plan</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          {COMPARISON.map((group) => (
            <motion.tbody key={group.title} variants={item}>
              <tr className="df-billing-table__group">
                <th scope="colgroup" colSpan={PLAN_ORDER.length + 1}>
                  {group.title}
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="df-billing-table__feature">
                    <span>{row.label}</span>
                    {row.hint ? <span className="df-billing-table__hint">{row.hint}</span> : null}
                  </th>
                  {PLAN_ORDER.map((tier) => (
                    <td
                      key={tier}
                      className={cx(PLANS[tier].recommended && "df-billing-table__col--recommended")}
                    >
                      <Cell value={row.values[tier]} />
                    </td>
                  ))}
                </tr>
              ))}
            </motion.tbody>
          ))}
        </table>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// FAQ: honest answers to the questions people ask before paying.
// Every answer must match how billing actually works (app/lib/billing.ts).
// ---------------------------------------------------------------------------

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is the Starter plan really free?",
    a: `Yes. Starter costs nothing and needs no card. It includes ${formatNumber(
      PLANS.starter.importsPerMonth ?? 0,
    )} imports a month from AliExpress, Alibaba and Temu, pricing rules and push to Shopify.`,
  },
  {
    q: "How am I billed?",
    a: "Through Shopify. Charges appear on your Shopify invoice, and Shopify asks you to approve every plan change. DropFlow never sees your card details.",
  },
  {
    q: "What happens when I reach my import limit?",
    a: "New imports pause until your allowance resets on the first day of the next month (UTC). Products you have already imported are not affected. You can upgrade at any time to keep importing.",
  },
  {
    q: "Is AI copy unlimited?",
    a: `No. ${PLANS.pro.name} includes ${formatNumber(PLANS.pro.aiRewritesPerMonth)} AI rewrites or translations a month and ${
      PLANS.scale.name
    } includes ${formatNumber(
      PLANS.scale.aiRewritesPerMonth,
    )}. Only suggestions that are generated count, and the allowance resets on the first day of each month (UTC).`,
  },
  {
    q: "Can I switch plans or cancel?",
    a: "Yes, from this page. A switch takes effect right away. If you move back to Starter, Shopify credits the unused part of your current period.",
  },
  {
    q: "What happens to my products if I move to Starter?",
    a: "Products you have pushed stay in your Shopify store. Pro features such as auto-order and AI copy stop, and imports go back to the Starter allowance.",
  },
  {
    q: "How does annual billing work?",
    a: `You are charged once a year for ${ANNUAL_MONTHS_CHARGED} months, so you get ${
      12 - ANNUAL_MONTHS_CHARGED
    } months free compared with paying monthly.`,
  },
];

function BillingFaq() {
  return (
    <section className="df-billing-faq" aria-labelledby="df-billing-faq-title">
      <h2 id="df-billing-faq-title" className="df-billing-faq__title">
        Questions about plans
      </h2>
      <div className="df-billing-faq__list">
        {FAQ.map((item) => (
          <details key={item.q} className="df-billing-faq__item">
            <summary className="df-billing-faq__q">
              <span>{item.q}</span>
              <Icon name="chevron-down" size={16} className="df-billing-faq__chev" />
            </summary>
            <p className="df-billing-faq__a">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Preview (/preview/Billing): a Starter shop at 80% of its allowance.
// ---------------------------------------------------------------------------

export const previewProps: BillingViewProps = {
  data: {
    current: { tier: "starter", planKey: null, cycle: null, subscription: null },
    usage: { importsThisMonth: 80, limit: PLANS.starter.importsPerMonth, resetsOn: "2027-01-01T00:00:00.000Z" },
    testMode: false,
  },
  pending: null,
  error: null,
  onSubscribe: () => undefined,
  onCancel: () => undefined,
};
