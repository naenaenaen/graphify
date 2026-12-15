import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
  type Variants,
} from "motion/react";
import {
  Backdrop,
  Badge,
  Button,
  GlassCard,
  Icon,
  SourceBadge,
  TextField,
  formatMoney,
  gentleSpring,
  spring,
  snappySpring,
  type IconName,
} from "../ui";
import {
  applyEnding,
  sellingPrice,
  type PricingRules,
} from "../../lib/pricing";
import { detectSource, SOURCE_LABEL } from "../../lib/sources/detect";
import { PLANS } from "../../lib/billing";
import "../../styles/features/onboarding.css";

// ---------------------------------------------------------------------------
// Types and shared constants
// ---------------------------------------------------------------------------

export type OnboardingStep = "welcome" | "pricing" | "suppliers" | "import";

export type PricingField = "priceMultiplier" | "priceFixedAdd" | "roundToCents";

export interface PricingDraft {
  priceMultiplier: number;
  priceFixedAdd: number;
  roundToCents: number;
}

/** Same ranges as the Settings page; the route validates with these too. */
export const ONBOARDING_LIMITS = {
  multiplier: { min: 1, max: 20 },
  fixed: { min: 0, max: 1000 },
  round: { min: -1, max: 99 },
} as const;

export interface OnboardingViewProps {
  initialStep?: OnboardingStep;
  rules: PricingRules;
  currency: string;
  importedCount: number;
  aliexpress: {
    /** App-level API keys are present. */
    configured: boolean;
    /** This shop has authorised its AliExpress account. */
    connected: boolean;
    account: string | null;
    expiresAt: string | null;
  };
  extensionToken: string;
  pricing: {
    saving: boolean;
    /** Changes every time a save succeeds; the view advances on change. */
    savedAt: number | null;
    errors: Partial<Record<PricingField, string>>;
    formError: string | null;
  };
  importing: { submitting: boolean; error: string | null };
  onSavePricing: (draft: PricingDraft) => void;
  onImport: (url: string) => void;
  onCopyToken: () => void;
  onSkip: () => void;
  onFinish: () => void;
}

const STEPS: { id: OnboardingStep; label: string; icon: IconName }[] = [
  { id: "welcome", label: "Welcome", icon: "sparkle" },
  { id: "pricing", label: "Pricing", icon: "tag" },
  { id: "suppliers", label: "Suppliers", icon: "link" },
  { id: "import", label: "First product", icon: "import" },
];

const ROUND_PRESETS: { value: number; label: string }[] = [
  { value: 99, label: ".99" },
  { value: 95, label: ".95" },
  { value: 49, label: ".49" },
  { value: 0, label: ".00" },
  { value: -1, label: "Exact" },
];

const MULTIPLIER_PRESETS = [1.5, 2, 2.5, 3];

const SAMPLE_COSTS = [4.2, 12.4, 27.85];

// ---------------------------------------------------------------------------
// Validation (mirrors the action)
// ---------------------------------------------------------------------------

function validateDraft(raw: {
  priceMultiplier: string;
  priceFixedAdd: string;
  roundToCents: string;
}): {
  draft: PricingDraft | null;
  errors: Partial<Record<PricingField, string>>;
} {
  const { multiplier, fixed, round } = ONBOARDING_LIMITS;
  const errors: Partial<Record<PricingField, string>> = {};
  const m =
    raw.priceMultiplier.trim() === "" ? NaN : Number(raw.priceMultiplier);
  const f = raw.priceFixedAdd.trim() === "" ? NaN : Number(raw.priceFixedAdd);
  const r = raw.roundToCents.trim() === "" ? NaN : Number(raw.roundToCents);
  if (!Number.isFinite(m) || m < multiplier.min || m > multiplier.max) {
    errors.priceMultiplier = `Use a multiplier between ${multiplier.min} and ${multiplier.max}.`;
  }
  if (!Number.isFinite(f) || f < fixed.min || f > fixed.max) {
    errors.priceFixedAdd = `Use an amount between ${fixed.min} and ${fixed.max}.`;
  }
  if (!Number.isInteger(r) || r < round.min || r > round.max) {
    errors.roundToCents =
      "Choose an ending between .00 and .99, or no rounding.";
  }
  if (Object.keys(errors).length) return { draft: null, errors };
  return {
    draft: { priceMultiplier: m, priceFixedAdd: f, roundToCents: r },
    errors,
  };
}

function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable
  );
}

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export function OnboardingView(props: OnboardingViewProps) {
  const { initialStep = "welcome", pricing, onSkip, onFinish } = props;
  const reduced = useReducedMotion() ?? false;
  const startIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.id === initialStep),
  );
  const [[index, direction], setPage] = useState<[number, 1 | -1]>([
    startIndex,
    1,
  ]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const firstRender = useRef(true);

  // Draft pricing lives here so it survives moving between steps.
  const [draftRaw, setDraftRaw] = useState(() => ({
    priceMultiplier: String(props.rules.priceMultiplier),
    priceFixedAdd: String(props.rules.priceFixedAdd),
    roundToCents: String(props.rules.roundToCents),
  }));
  const [clientErrors, setClientErrors] = useState<
    Partial<Record<PricingField, string>>
  >({});

  const goTo = useCallback((next: number) => {
    setPage(([current]) => {
      const clamped = Math.max(0, Math.min(STEPS.length - 1, next));
      if (clamped === current) return [current, 1];
      return [clamped, clamped > current ? 1 : -1];
    });
  }, []);

  const savePricing = useCallback(() => {
    const { draft, errors } = validateDraft(draftRaw);
    setClientErrors(errors);
    if (draft) props.onSavePricing(draft);
  }, [draftRaw, props]);

  // Advance after each successful save.
  const lastSaved = useRef(pricing.savedAt);
  useEffect(() => {
    if (pricing.savedAt && pricing.savedAt !== lastSaved.current) {
      lastSaved.current = pricing.savedAt;
      goTo(2);
    }
  }, [pricing.savedAt, goTo]);

  const next = useCallback(() => {
    const step = STEPS[index].id;
    if (step === "pricing") {
      if (!pricing.saving) savePricing();
      return;
    }
    if (index === STEPS.length - 1) return;
    goTo(index + 1);
  }, [index, pricing.saving, savePricing, goTo]);

  const back = useCallback(() => goTo(index - 1), [goTo, index]);

  // Keyboard: arrows move between steps (outside text fields), Esc skips.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) {
        if (e.key === "Escape" && e.target instanceof HTMLElement)
          e.target.blur();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onSkip();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, back, onSkip]);

  // Move focus to the new step's heading for screen readers and keyboard users.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const t = window.setTimeout(
      () => headingRef.current?.focus({ preventScroll: true }),
      260,
    );
    return () => window.clearTimeout(t);
  }, [index]);

  const stepVariants: Variants = useMemo(
    () => ({
      enter: (dir: number) =>
        reduced
          ? { opacity: 0 }
          : { opacity: 0, x: dir * 56, filter: "blur(6px)", scale: 0.99 },
      center: {
        opacity: 1,
        // always reset: the server may have rendered the non-reduced enter state
        x: 0,
        filter: "blur(0px)",
        scale: 1,
        transitionEnd: { filter: "none" },
        transition: {
          ...gentleSpring,
          opacity: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
          filter: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
          staggerChildren: 0.05,
          delayChildren: 0.04,
        },
      },
      exit: (dir: number) =>
        reduced
          ? { opacity: 0, transition: { duration: 0.14 } }
          : {
              opacity: 0,
              x: dir * -40,
              filter: "blur(4px)",
              transition: { ...spring, opacity: { duration: 0.16 } },
            },
    }),
    [reduced],
  );

  const step = STEPS[index];
  const isLast = index === STEPS.length - 1;

  return (
    <div className="df-root df-onb">
      <Backdrop variant="hero" />
      <LayoutGroup id="df-onboarding">
        <header className="df-onb__top">
          <div className="df-onb__brand">
            <span className="df-onb__brand-mark" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="20" height="20">
                <path
                  d="M4 6.5c3 0 4 7 7 7s3-7 5-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="4" cy="6.5" r="1.6" fill="currentColor" />
                <circle cx="16" cy="6.5" r="1.6" fill="currentColor" />
              </svg>
            </span>
            DropFlow
          </div>
          <StepIndicator index={index} onSelect={goTo} />
          <Button
            variant="ghost"
            size="sm"
            onClick={onSkip}
            className="df-onb__skip"
          >
            Skip setup
          </Button>
        </header>

        <main className="df-onb__stage">
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.section
              key={step.id}
              className={`df-onb__step df-onb__step--${step.id}`}
              custom={direction}
              variants={stepVariants}
              initial="enter"
              animate="center"
              exit="exit"
              aria-labelledby={`df-onb-${step.id}-title`}
            >
              {step.id === "welcome" ? (
                <WelcomeStep headingRef={headingRef} onStart={() => goTo(1)} />
              ) : step.id === "pricing" ? (
                <PricingStep
                  headingRef={headingRef}
                  currency={props.currency}
                  raw={draftRaw}
                  setRaw={(patch) => {
                    setDraftRaw((d) => ({ ...d, ...patch }));
                    setClientErrors((e) => {
                      const copy = { ...e };
                      for (const k of Object.keys(patch) as PricingField[])
                        delete copy[k];
                      return copy;
                    });
                  }}
                  errors={{ ...pricing.errors, ...clientErrors }}
                  formError={pricing.formError}
                  saving={pricing.saving}
                  onSave={savePricing}
                />
              ) : step.id === "suppliers" ? (
                <SuppliersStep
                  headingRef={headingRef}
                  aliexpress={props.aliexpress}
                  extensionToken={props.extensionToken}
                  onCopyToken={props.onCopyToken}
                />
              ) : (
                <ImportStep
                  headingRef={headingRef}
                  importedCount={props.importedCount}
                  submitting={props.importing.submitting}
                  error={props.importing.error}
                  onImport={props.onImport}
                />
              )}
            </motion.section>
          </AnimatePresence>
        </main>

        {/* The welcome step has one clear action ("Set up my store") and
            nothing to go back to, so it has no footer bar at all. */}
        {step.id === "welcome" ? null : (
          <motion.footer
            className="df-onb__footer"
            layout
            transition={gentleSpring}
          >
            <div className="df-onb__footer-inner">
              <Button
                variant="ghost"
                icon="chevron-left"
                onClick={back}
                disabled={index === 0}
                aria-label="Previous step"
              >
                Back
              </Button>
              <span
                className="df-onb__hint df-caption df-subtle"
                aria-hidden="true"
              >
                <kbd>←</kbd> <kbd>→</kbd> to move, <kbd>Esc</kbd> to skip
              </span>
              {isLast ? (
                <span className="df-onb__footer-end">
                  <Button variant="link" href="/app/billing">
                    See Pro
                  </Button>
                  <Button variant="secondary" onClick={onFinish}>
                    Start free
                  </Button>
                </span>
              ) : step.id === "pricing" ? (
                <Button
                  variant="primary"
                  iconEnd="arrow-right"
                  onClick={next}
                  loading={pricing.saving}
                >
                  Save and continue
                </Button>
              ) : (
                <Button variant="primary" iconEnd="arrow-right" onClick={next}>
                  Continue
                </Button>
              )}
            </div>
          </motion.footer>
        )}
      </LayoutGroup>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step indicator
// ---------------------------------------------------------------------------

function StepIndicator({
  index,
  onSelect,
}: {
  index: number;
  onSelect: (i: number) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <nav className="df-onb__steps" aria-label="Setup progress">
      <ol>
        {STEPS.map((s, i) => {
          const state =
            i < index ? "done" : i === index ? "current" : "upcoming";
          return (
            <li
              key={s.id}
              className={`df-onb__stepper df-onb__stepper--${state}`}
            >
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={state === "current" ? "step" : undefined}
                aria-label={`Step ${i + 1} of ${STEPS.length}: ${s.label}${state === "done" ? ", completed" : ""}`}
              >
                {state === "current" ? (
                  <motion.span
                    layoutId="df-onb-step-pill"
                    className="df-onb__stepper-pill"
                    transition={reduced ? { duration: 0 } : snappySpring}
                  />
                ) : null}
                <span className="df-onb__stepper-dot" aria-hidden="true">
                  <AnimatePresence initial={false} mode="popLayout">
                    {state === "done" ? (
                      <motion.span
                        key="check"
                        initial={
                          reduced
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.4, rotate: -30 }
                        }
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.4 }}
                        transition={snappySpring}
                      >
                        <Icon name="check" size={12} />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="num"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                      >
                        {i + 1}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
                <span className="df-onb__stepper-label">{s.label}</span>
              </button>
              {i < STEPS.length - 1 ? (
                <span className="df-onb__stepper-track" aria-hidden="true">
                  <motion.span
                    className="df-onb__stepper-fill"
                    initial={false}
                    animate={{ scaleX: i < index ? 1 : 0 }}
                    transition={reduced ? { duration: 0 } : gentleSpring}
                  />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function useItemVariants(): Variants {
  const reduced = useReducedMotion() ?? false;
  return useMemo(
    () => ({
      enter: reduced ? { opacity: 0 } : { opacity: 0, y: 10 },
      center: {
        opacity: 1,
        y: 0,
        transition: {
          ...spring,
          opacity: { duration: 0.26, ease: [0.16, 1, 0.3, 1] },
        },
      },
    }),
    [reduced],
  );
}

function StepHeading({
  id,
  eyebrow,
  title,
  body,
  headingRef,
  size = "lg",
}: {
  id: string;
  eyebrow: string;
  title: ReactNode;
  body?: ReactNode;
  headingRef: React.MutableRefObject<HTMLHeadingElement | null>;
  size?: "lg" | "xl";
}) {
  const item = useItemVariants();
  return (
    <div className="df-onb__heading">
      <motion.p className="df-eyebrow" variants={item}>
        {eyebrow}
      </motion.p>
      <motion.h1
        id={id}
        ref={headingRef}
        tabIndex={-1}
        className={`df-onb__title df-onb__title--${size}`}
        variants={item}
      >
        {title}
      </motion.h1>
      {body ? (
        <motion.p className="df-onb__lede" variants={item}>
          {body}
        </motion.p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1: Welcome
// ---------------------------------------------------------------------------

function WelcomeStep({
  headingRef,
  onStart,
}: {
  headingRef: React.MutableRefObject<HTMLHeadingElement | null>;
  onStart: () => void;
}) {
  const item = useItemVariants();
  return (
    <div className="df-onb__welcome">
      <div className="df-onb__welcome-copy">
        <StepHeading
          id="df-onb-welcome-title"
          headingRef={headingRef}
          size="xl"
          eyebrow="Welcome to DropFlow"
          title={
            <>
              From supplier
              <br />
              to storefront,{" "}
              <span className="df-onb__title-accent">in one flow.</span>
            </>
          }
          body="Import products from AliExpress, Alibaba and Temu, price them with your own rules, and fulfil orders without leaving Shopify."
        />
        <motion.ul className="df-onb__promises" variants={item}>
          <li>
            <Icon name="tag" size={16} /> Your pricing rules applied to every
            import
          </li>
          <li>
            <Icon name="store" size={16} /> Push to your Shopify store in one
            click
          </li>
          <li>
            <Icon name="truck" size={16} /> Supplier orders and tracking in one
            place
          </li>
        </motion.ul>
        <motion.div variants={item} className="df-onb__welcome-cta">
          <Button
            variant="primary"
            size="lg"
            iconEnd="arrow-right"
            onClick={onStart}
          >
            Set up my store
          </Button>
        </motion.div>
      </div>
      <motion.div className="df-onb__welcome-art" variants={item}>
        <FlowIllustration />
      </motion.div>
    </div>
  );
}

const FLOW_SOURCES = [
  {
    id: "aliexpress",
    label: "AliExpress",
    y: 70,
    color: "var(--df-src-aliexpress)",
  },
  { id: "alibaba", label: "Alibaba", y: 190, color: "var(--df-src-alibaba)" },
  { id: "temu", label: "Temu", y: 310, color: "var(--df-src-temu)" },
] as const;

/** Suppliers on the left, products travelling along curves into the store. */
function FlowIllustration() {
  const reduced = useReducedMotion() ?? false;
  const uid = useId().replace(/:/g, "");
  const store = { x: 394, y: 190 };
  const paths = FLOW_SOURCES.map(
    (s) =>
      `M 132 ${s.y} C 230 ${s.y}, 268 ${store.y}, ${store.x - 58} ${store.y}`,
  );

  return (
    <svg
      className="df-onb__flow"
      viewBox="-20 0 524 380"
      role="img"
      aria-label="Products flowing from AliExpress, Alibaba and Temu into your Shopify store"
    >
      <defs>
        {/* Hero art: the only place colour lives (brand gradient on the store mark). */}
        <radialGradient id={`${uid}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#8B3DFF" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#8B3DFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-line`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#86868B" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#86868B" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id={`${uid}-store`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="#3634D1" />
          <stop offset="58%" stopColor="#8B3DFF" />
          <stop offset="100%" stopColor="#FF7A5C" />
        </linearGradient>
        {paths.map((d, i) => (
          <path key={i} id={`${uid}-p${i}`} d={d} />
        ))}
      </defs>

      {/* orbits behind the store */}
      {[66, 84, 102].reverse().map((r, i) => (
        <motion.circle
          key={r}
          cx={store.x}
          cy={store.y}
          r={r}
          fill="none"
          stroke="var(--df-ink-4)"
          strokeOpacity={0.16 + i * 0.06}
          strokeDasharray={i === 0 ? "2 6" : undefined}
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...gentleSpring, delay: 0.1 + i * 0.08 }}
          style={{ transformOrigin: `${store.x}px ${store.y}px` }}
        />
      ))}
      <circle cx={store.x} cy={store.y} r={104} fill={`url(#${uid}-glow)`} />

      {/* routes */}
      {paths.map((d, i) => (
        <motion.path
          key={d}
          d={d}
          fill="none"
          stroke={`url(#${uid}-line)`}
          strokeWidth={1.6}
          strokeLinecap="round"
          initial={{ pathLength: reduced ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{
            duration: reduced ? 0 : 1.1,
            delay: 0.25 + i * 0.12,
            ease: [0.16, 1, 0.3, 1],
          }}
        />
      ))}

      {/* supplier nodes */}
      {FLOW_SOURCES.map((s, i) => (
        <motion.g
          key={s.id}
          initial={reduced ? { opacity: 0 } : { opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ ...spring, delay: 0.1 + i * 0.09 }}
        >
          <rect
            x="8"
            y={s.y - 26}
            width="124"
            height="52"
            rx="16"
            fill="var(--df-canvas-raised)"
            stroke="var(--df-hairline-strong)"
          />
          <circle cx="28" cy={s.y} r="3.5" fill={s.color} />
          <text x="40" y={s.y + 5} className="df-onb__flow-label">
            {s.label}
          </text>
        </motion.g>
      ))}

      {/* store */}
      <motion.g
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ ...gentleSpring, delay: 0.45 }}
        style={{ transformOrigin: `${store.x}px ${store.y}px` }}
      >
        <rect
          x={store.x - 46}
          y={store.y - 46}
          width="92"
          height="92"
          rx="26"
          fill={`url(#${uid}-store)`}
        />
        <rect
          x={store.x - 46}
          y={store.y - 46}
          width="92"
          height="92"
          rx="26"
          fill="none"
          stroke="rgba(255,255,255,.3)"
        />
        <g
          transform={`translate(${store.x - 16} ${store.y - 18})`}
          fill="none"
          stroke="#fff"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 10 L6 2 H26 L29 10" />
          <path d="M3 10 Q3 15 8.3 15 Q13.6 15 13.6 10 Q13.6 15 18.9 15 Q24.2 15 24.2 10 Q24.2 15 29 13" />
          <path d="M5 16 V32 H27 V16" />
          <path d="M13 32 V24 H19 V32" />
        </g>
        <text
          x={store.x}
          y={store.y + 128}
          textAnchor="middle"
          className="df-onb__flow-label df-onb__flow-label--strong"
        >
          Your store
        </text>
      </motion.g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Step 2: Pricing
// ---------------------------------------------------------------------------

type RawDraft = {
  priceMultiplier: string;
  priceFixedAdd: string;
  roundToCents: string;
};

function PricingStep({
  headingRef,
  currency,
  raw,
  setRaw,
  errors,
  formError,
  saving,
  onSave,
}: {
  headingRef: React.MutableRefObject<HTMLHeadingElement | null>;
  currency: string;
  raw: RawDraft;
  setRaw: (patch: Partial<RawDraft>) => void;
  errors: Partial<Record<PricingField, string>>;
  formError: string | null;
  saving: boolean;
  onSave: () => void;
}) {
  const item = useItemVariants();
  const reduced = useReducedMotion() ?? false;
  const [sampleIndex, setSampleIndex] = useState(1);
  const roundValue = Number(raw.roundToCents);
  const isPreset =
    ROUND_PRESETS.some((p) => p.value === roundValue) &&
    raw.roundToCents.trim() !== "";
  const [customRound, setCustomRound] = useState(!isPreset);

  // Preview uses whatever is valid right now, falling back field by field.
  const preview: PricingRules = useMemo(() => {
    const m = Number(raw.priceMultiplier);
    const f = Number(raw.priceFixedAdd);
    const r = Number(raw.roundToCents);
    const { multiplier, fixed, round } = ONBOARDING_LIMITS;
    return {
      priceMultiplier:
        Number.isFinite(m) && m >= multiplier.min && m <= multiplier.max
          ? m
          : 1,
      priceFixedAdd:
        Number.isFinite(f) && f >= fixed.min && f <= fixed.max ? f : 0,
      roundToCents:
        Number.isInteger(r) && r >= round.min && r <= round.max ? r : -1,
      compareAtMultiplier: 0,
    };
  }, [raw]);

  const cost = SAMPLE_COSTS[sampleIndex];
  const beforeRounding =
    Math.round((cost * preview.priceMultiplier + preview.priceFixedAdd) * 100) /
    100;
  const price = sellingPrice(cost, preview);
  const profit = Math.round((price - cost) * 100) / 100;
  const margin = price > 0 ? profit / price : 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!saving) onSave();
  }

  return (
    <div className="df-onb__split">
      <div>
        <StepHeading
          id="df-onb-pricing-title"
          headingRef={headingRef}
          eyebrow="Step 2 of 4"
          title="Set your pricing rules"
          body="Every product you import is priced with these rules. You can fine-tune single products later, and change the rules any time in Settings."
        />
        <motion.form
          className="df-onb__form"
          variants={item}
          onSubmit={submit}
          noValidate
        >
          <div className="df-onb__field-group">
            <TextField
              label="Cost multiplier"
              name="priceMultiplier"
              type="number"
              inputMode="decimal"
              min={ONBOARDING_LIMITS.multiplier.min}
              max={ONBOARDING_LIMITS.multiplier.max}
              step="0.05"
              suffix="×"
              value={raw.priceMultiplier}
              onChange={(e) =>
                setRaw({ priceMultiplier: e.currentTarget.value })
              }
              error={errors.priceMultiplier}
              hint="Supplier cost is multiplied by this. 2× is a common starting point."
            />
            <div
              className="df-onb__chips"
              role="group"
              aria-label="Common multipliers"
            >
              {MULTIPLIER_PRESETS.map((m) => (
                <Chip
                  key={m}
                  active={Number(raw.priceMultiplier) === m}
                  onClick={() => setRaw({ priceMultiplier: String(m) })}
                  layoutGroup="mult"
                >
                  {m}×
                </Chip>
              ))}
            </div>
          </div>

          <TextField
            label="Fixed amount added"
            name="priceFixedAdd"
            type="number"
            inputMode="decimal"
            min={ONBOARDING_LIMITS.fixed.min}
            max={ONBOARDING_LIMITS.fixed.max}
            step="0.01"
            prefix={currency}
            value={raw.priceFixedAdd}
            onChange={(e) => setRaw({ priceFixedAdd: e.currentTarget.value })}
            error={errors.priceFixedAdd}
            hint="Added after the multiplier, for example to cover shipping or fees."
          />

          <fieldset className="df-onb__fieldset">
            <legend className="df-field__label">Price ending</legend>
            <div
              className="df-onb__chips"
              role="radiogroup"
              aria-label="Price ending"
            >
              {ROUND_PRESETS.map((p) => (
                <Chip
                  key={p.value}
                  role="radio"
                  active={!customRound && roundValue === p.value}
                  onClick={() => {
                    setCustomRound(false);
                    setRaw({ roundToCents: String(p.value) });
                  }}
                  layoutGroup="round"
                >
                  {p.label}
                </Chip>
              ))}
              <Chip
                role="radio"
                active={customRound}
                onClick={() => setCustomRound(true)}
                layoutGroup="round"
              >
                Custom
              </Chip>
            </div>
            <AnimatePresence initial={false}>
              {customRound ? (
                <motion.div
                  key="custom"
                  className="df-onb__collapse"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  transition={spring}
                >
                  <TextField
                    label="Cents every price ends in"
                    name="roundToCents"
                    type="number"
                    inputMode="numeric"
                    min={ONBOARDING_LIMITS.round.min}
                    max={ONBOARDING_LIMITS.round.max}
                    step="1"
                    prefix="."
                    value={raw.roundToCents}
                    onChange={(e) =>
                      setRaw({ roundToCents: e.currentTarget.value })
                    }
                    hint="0 to 99, or -1 to keep exact prices."
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            {errors.roundToCents ? (
              <span className="df-field__error" role="alert">
                <Icon name="alert" size={13} />
                {errors.roundToCents}
              </span>
            ) : null}
          </fieldset>

          {formError ? (
            <p className="df-onb__form-error" role="alert">
              <Icon name="alert" size={14} /> {formError}
            </p>
          ) : null}
          {/* Lets Enter in any field submit the step. */}
          <button
            type="submit"
            className="df-visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
          >
            Save
          </button>
        </motion.form>
      </div>

      <motion.div variants={item} className="df-onb__aside">
        <GlassCard padding="lg" className="df-onb__example" layout>
          <div className="df-onb__example-head">
            <span className="df-eyebrow">Live example</span>
            <div
              className="df-onb__chips df-onb__chips--sm"
              role="group"
              aria-label="Example supplier cost"
            >
              {SAMPLE_COSTS.map((c, i) => (
                <Chip
                  key={c}
                  active={sampleIndex === i}
                  onClick={() => setSampleIndex(i)}
                  layoutGroup="sample"
                  size="sm"
                >
                  {formatMoney(c, currency)}
                </Chip>
              ))}
            </div>
          </div>

          <dl className="df-onb__ledger df-tabular">
            <div>
              <dt>Supplier cost</dt>
              <dd>{formatMoney(cost, currency)}</dd>
            </div>
            <div>
              <dt>
                × {preview.priceMultiplier}
                {preview.priceFixedAdd
                  ? ` + ${formatMoney(preview.priceFixedAdd, currency)}`
                  : ""}
              </dt>
              <dd>{formatMoney(beforeRounding, currency)}</dd>
            </div>
            <div>
              <dt>
                {preview.roundToCents < 0
                  ? "No rounding"
                  : `Ends in .${String(preview.roundToCents).padStart(2, "0")}`}
              </dt>
              <dd>
                {formatMoney(
                  applyEnding(beforeRounding, preview.roundToCents),
                  currency,
                )}
              </dd>
            </div>
          </dl>

          <div className="df-onb__price" aria-live="polite">
            <span className="df-caption df-muted">Selling price</span>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={price}
                className="df-onb__price-value df-tabular"
                initial={
                  reduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: 12, filter: "blur(4px)" }
                }
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={
                  reduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: -12, filter: "blur(4px)" }
                }
                transition={spring}
              >
                {formatMoney(price, currency)}
              </motion.span>
            </AnimatePresence>
          </div>

          <div className="df-onb__profit">
            <div>
              <span className="df-caption df-muted">Profit per sale</span>
              <strong className="df-tabular">
                {formatMoney(profit, currency)}
              </strong>
            </div>
            <div>
              <span className="df-caption df-muted">Margin</span>
              <strong className="df-tabular">
                {Math.round(margin * 100)}%
              </strong>
            </div>
          </div>
          <div className="df-onb__meter" aria-hidden="true">
            <motion.span
              className="df-onb__meter-fill"
              initial={false}
              animate={{ scaleX: Math.max(0, Math.min(1, margin)) }}
              transition={reduced ? { duration: 0 } : gentleSpring}
            />
          </div>
          <p className="df-caption df-subtle">
            Before shipping, payment fees and taxes.
          </p>
        </GlassCard>
      </motion.div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
  layoutGroup,
  size = "md",
  role,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  layoutGroup: string;
  size?: "sm" | "md";
  role?: "radio";
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      className={`df-onb__chip df-onb__chip--${size}${active ? " is-active" : ""}`}
      onClick={onClick}
      role={role}
      aria-checked={role === "radio" ? active : undefined}
      aria-pressed={role ? undefined : active}
      whileTap={reduced ? undefined : { scale: 0.96 }}
      transition={snappySpring}
    >
      {active ? (
        <motion.span
          layoutId={`df-onb-chip-${layoutGroup}`}
          className="df-onb__chip-bg"
          transition={reduced ? { duration: 0 } : snappySpring}
        />
      ) : null}
      <span className="df-onb__chip-label">{children}</span>
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// Step 3: Suppliers
// ---------------------------------------------------------------------------

function SuppliersStep({
  headingRef,
  aliexpress,
  extensionToken,
  onCopyToken,
}: {
  headingRef: React.MutableRefObject<HTMLHeadingElement | null>;
  aliexpress: OnboardingViewProps["aliexpress"];
  extensionToken: string;
  onCopyToken: () => void;
}) {
  const item = useItemVariants();
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const masked = `${extensionToken.slice(0, 8)}${"•".repeat(18)}${extensionToken.slice(-4)}`;

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  return (
    <div className="df-onb__suppliers">
      <StepHeading
        id="df-onb-suppliers-title"
        headingRef={headingRef}
        eyebrow="Step 3 of 4"
        title="Connect your suppliers"
        body="Connecting AliExpress gives you every variant, live stock and one-click ordering. Alibaba and Temu work from a product link or the browser extension."
      />

      <div className="df-onb__supplier-grid">
        <motion.div variants={item} className="df-onb__supplier-main">
          <GlassCard
            padding="lg"
            className="df-onb__supplier-card df-onb__supplier-card--primary"
          >
            <div className="df-onb__supplier-head">
              <SourceBadge source="aliexpress" />
              {aliexpress.connected ? (
                <Badge tone="success">Connected</Badge>
              ) : aliexpress.configured ? (
                <Badge tone="neutral">Not connected</Badge>
              ) : (
                <Badge tone="warning">Unavailable</Badge>
              )}
            </div>
            <h2 className="df-onb__card-title">AliExpress Dropshipping</h2>
            {aliexpress.connected ? (
              <p className="df-muted df-small">
                Connected{aliexpress.account ? ` as ${aliexpress.account}` : ""}
                .
                {aliexpress.expiresAt
                  ? ` Access renews automatically before ${new Date(aliexpress.expiresAt).toLocaleDateString()}.`
                  : ""}
              </p>
            ) : aliexpress.configured ? (
              <p className="df-muted df-small">
                You'll sign in on AliExpress and come straight back here. We
                only request dropshipping access: product data and orders.
              </p>
            ) : (
              <p className="df-muted df-small">
                This app's AliExpress API keys aren't set up yet, so connecting
                isn't possible. You can still import AliExpress products with
                the browser extension.
              </p>
            )}
            <ul className="df-onb__checks df-small">
              {[
                "All variants and options",
                "Live stock and prices",
                "Place orders in one click",
              ].map((t) => (
                <li key={t}>
                  <Icon name="check" size={14} /> {t}
                </li>
              ))}
            </ul>
            <div className="df-onb__card-actions">
              {aliexpress.connected ? (
                <Button
                  variant="secondary"
                  href="/app/aliexpress/connect"
                  icon="refresh"
                >
                  Reconnect
                </Button>
              ) : (
                <Button
                  variant="primary"
                  href={
                    aliexpress.configured
                      ? "/app/aliexpress/connect"
                      : undefined
                  }
                  disabled={!aliexpress.configured}
                  icon="link"
                >
                  Connect AliExpress
                </Button>
              )}
            </div>
          </GlassCard>
        </motion.div>

        <motion.div variants={item}>
          <GlassCard padding="md" className="df-onb__supplier-card">
            <div className="df-onb__supplier-head">
              <span className="df-onb__badges">
                <SourceBadge source="alibaba" />
                <SourceBadge source="temu" />
              </span>
              <Badge tone="accent">Ready</Badge>
            </div>
            <h2 className="df-onb__card-title">Alibaba and Temu</h2>
            <p className="df-muted df-small">
              Nothing to connect. Paste a product link in the next step, or send
              products from the browser extension.
            </p>
          </GlassCard>
        </motion.div>

        <motion.div variants={item}>
          <GlassCard padding="md" className="df-onb__supplier-card">
            <div className="df-onb__supplier-head">
              <span className="df-onb__ext-icon" aria-hidden="true">
                <Icon name="key" size={16} />
              </span>
              <span className="df-caption df-muted">Browser extension</span>
            </div>
            <h2 className="df-onb__card-title">Your extension token</h2>
            <p className="df-muted df-small">
              Paste this into the DropFlow extension to send products from any
              supplier page to your import list.
            </p>
            <div className="df-onb__token">
              <code
                className="df-mono df-onb__token-value"
                aria-label={
                  revealed ? "Extension token" : "Extension token, hidden"
                }
              >
                {revealed ? extensionToken : masked}
              </code>
              <Button
                variant="ghost"
                size="sm"
                icon="eye"
                aria-label={revealed ? "Hide token" : "Show token"}
                onClick={() => setRevealed((r) => !r)}
              />
              <Button
                variant="secondary"
                size="sm"
                icon={copied ? "check" : "copy"}
                onClick={() => {
                  setCopied(true);
                  onCopyToken();
                }}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="df-caption df-subtle">
              Keep it private. The extension also needs your app URL; both are
              in{" "}
              <Link to="/app/settings#extension" className="df-onb__link">
                Settings
              </Link>
              , where you can also make a new token.
            </p>
          </GlassCard>
        </motion.div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 4: Import
// ---------------------------------------------------------------------------

function ImportStep({
  headingRef,
  importedCount,
  submitting,
  error,
  onImport,
}: {
  headingRef: React.MutableRefObject<HTMLHeadingElement | null>;
  importedCount: number;
  submitting: boolean;
  error: string | null;
  onImport: (url: string) => void;
}) {
  const item = useItemVariants();
  const reduced = useReducedMotion() ?? false;
  const [url, setUrl] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const detected = useMemo(() => {
    if (!url.trim()) return null;
    try {
      return detectSource(url);
    } catch {
      return null;
    }
  }, [url]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const value = url.trim();
    if (!value) {
      setLocalError("Paste a product link to import.");
      return;
    }
    try {
      detectSource(value);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : "That doesn't look like a product link.",
      );
      return;
    }
    setLocalError(null);
    onImport(value);
  }

  const shownError = localError ?? error;

  return (
    <div className="df-onb__import">
      <StepHeading
        id="df-onb-import-title"
        headingRef={headingRef}
        eyebrow="Step 4 of 4"
        title="Import your first product"
        body="Paste a product link from AliExpress, Alibaba or Temu. We'll fetch the title, images and variants, apply your pricing, and open it in the editor."
      />
      <motion.div variants={item}>
        <GlassCard padding="lg" className="df-onb__import-card">
          <form onSubmit={submit} noValidate className="df-onb__import-form">
            <TextField
              label="Product link"
              name="url"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://www.aliexpress.com/item/1005006….html"
              value={url}
              onChange={(e) => {
                setUrl(e.currentTarget.value);
                setLocalError(null);
              }}
              error={shownError ?? undefined}
              prefix={<Icon name="link" size={16} />}
              suffix={
                <AnimatePresence mode="popLayout" initial={false}>
                  {detected ? (
                    <motion.span
                      key={detected.source}
                      initial={
                        reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85 }
                      }
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.85 }}
                      transition={snappySpring}
                    >
                      <SourceBadge source={detected.source} />
                    </motion.span>
                  ) : null}
                </AnimatePresence>
              }
              disabled={submitting}
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={submitting}
              iconEnd="arrow-right"
            >
              {submitting ? "Importing" : "Import product"}
            </Button>
          </form>
          <AnimatePresence initial={false}>
            {detected && detected.source !== "other" && !shownError ? (
              <motion.p
                key="detected"
                className="df-caption df-muted df-onb__detected"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={spring}
              >
                {SOURCE_LABEL[detected.source]} product
                {detected.productId ? (
                  <>
                    {" "}
                    · id <span className="df-mono">{detected.productId}</span>
                  </>
                ) : null}
              </motion.p>
            ) : null}
          </AnimatePresence>
          {submitting ? (
            <div className="df-onb__importing" aria-live="polite">
              <span className="df-onb__shimmer" aria-hidden="true" />
              <span className="df-caption df-muted">
                Fetching product details from the supplier…
              </span>
            </div>
          ) : null}
        </GlassCard>
      </motion.div>
      <motion.div variants={item} className="df-onb__plan">
        <Badge tone="neutral">{PLANS.starter.name}</Badge>
        <p className="df-onb__plan-text" style={{ margin: 0 }}>
          Free, with {PLANS.starter.importsPerMonth ?? 0} imports a month. No
          card needed.
          <span>
            {PLANS.pro.name} adds {PLANS.pro.importsPerMonth ?? 0} imports a
            month, auto-order on AliExpress and{" "}
            {PLANS.pro.aiRewritesPerMonth} AI product rewrites a month, whenever
            you need them.
          </span>
        </p>
      </motion.div>
      <motion.p variants={item} className="df-onb__import-foot">
        {importedCount > 0
          ? `You already have ${importedCount} product${importedCount === 1 ? "" : "s"} in your import list.`
          : "Imported products stay as drafts in your import list until you push them to Shopify."}
      </motion.p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preview (/preview/Onboarding): opens on the welcome step.
// ---------------------------------------------------------------------------

export const previewProps: OnboardingViewProps = {
  initialStep: "welcome",
  rules: {
    priceMultiplier: 2,
    priceFixedAdd: 0,
    roundToCents: 99,
    compareAtMultiplier: 0,
  },
  currency: "USD",
  importedCount: 0,
  aliexpress: {
    configured: true,
    connected: false,
    account: null,
    expiresAt: null,
  },
  extensionToken: "dfx_preview_0000000000000000000000000000",
  pricing: { saving: false, savedAt: null, errors: {}, formError: null },
  importing: { submitting: false, error: null },
  onSavePricing: () => undefined,
  onImport: () => undefined,
  onCopyToken: () => undefined,
  onSkip: () => undefined,
  onFinish: () => undefined,
};
