import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Form, Link } from "react-router";
import {
  AnimatePresence,
  motion,
  useInView,
  useReducedMotion,
} from "motion/react";
import {
  Backdrop,
  Badge,
  Button,
  GlassCard,
  Icon,
  MotionPage,
  ProductThumb,
  SourceBadge,
  Stat,
  TextField,
  cx,
  formatMoney,
  formatNumber,
  formatPercent,
  gentleSpring,
  spring,
  type IconName,
  type SupplierSource,
} from "../ui";
import {
  ANNUAL_FREE_MONTHS,
  MARKETING_PLANS,
  PRICING_CURRENCY,
  PRIMARY_CTA_LABEL,
  PRIMARY_CTA_SHORT,
  REASSURANCE,
  TESTIMONIALS,
  TRUST_FACTS,
  type MarketingPlan,
} from "../../config/marketing";
import { PLANS, type BillingCycle } from "../../lib/billing";
import { LEGAL_LINKS, SUPPORT_EMAIL, SUPPORT_MAILTO } from "../../config/legal";
import "../../styles/features/landing.css";

/* ========================================================================== */
/* Public props (stable contract for _index and auth.login routes)            */
/* ========================================================================== */

export interface LoginErrors {
  shop?: string;
}

export interface LandingViewProps {
  /** False when the app has no login (for example, App Store installs only). */
  showForm: boolean;
  /** Field errors from /auth/login, already mapped to human messages. */
  errors?: LoginErrors;
  /** True while the login form is submitting. */
  submitting?: boolean;
  /** Prefill for the shop field. */
  defaultShop?: string;
  /** Form action. Defaults to /auth/login. */
  loginAction?: string;
}

export interface LoginCardProps {
  showForm?: boolean;
  errors?: LoginErrors;
  submitting?: boolean;
  defaultShop?: string;
  action?: string;
  autoFocus?: boolean;
  /** Heading element for the card title, so it fits the page outline. */
  headingLevel?: "h1" | "h2" | "h3";
  id?: string;
}

export interface LoginScreenProps {
  showForm?: boolean;
  errors?: LoginErrors;
  submitting?: boolean;
  defaultShop?: string;
}

/* ========================================================================== */
/* Content                                                                    */
/* ========================================================================== */

const SUPPLIERS: { source: SupplierSource; name: string }[] = [
  { source: "aliexpress", name: "AliExpress" },
  { source: "alibaba", name: "Alibaba" },
  { source: "temu", name: "Temu" },
];

const NAV_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
];

const STEPS: { title: string; body: string; icon: IconName }[] = [
  {
    title: "Add DropFlow to Shopify",
    body: "Enter your .myshopify.com address and approve access in Shopify. The Starter plan is free.",
    icon: "store",
  },
  {
    title: "Paste a supplier link",
    body: "The product lands in your import list with variants, images and prices worked out by your rules.",
    icon: "link",
  },
  {
    title: "Publish and fulfil",
    body: "Push to Shopify in one click. When it sells, place the supplier order and send tracking back.",
    icon: "truck",
  },
];

interface BentoTile {
  id: string;
  title: string;
  body: string;
  icon: IconName;
  plan?: "Pro" | "Scale";
  wide?: boolean;
}

const BENTO: BentoTile[] = [
  {
    id: "orders",
    title: "Orders placed for you",
    body: "When a customer checks out, DropFlow matches each line to its supplier variant and places the AliExpress order with the address filled in.",
    icon: "cart",
    plan: "Pro",
    wide: true,
  },
  {
    id: "tracking",
    title: "Tracking back to Shopify",
    body: "Add the supplier's tracking number and the fulfilment is created in Shopify, so your customer gets the shipping email.",
    icon: "truck",
  },
  {
    id: "ai",
    title: "AI product copy",
    body: "Rewrite supplier titles and descriptions in your store's voice, then edit before you publish.",
    icon: "sparkle",
    plan: "Pro",
  },
  {
    id: "sync",
    title: "Price and stock sync",
    body: "Supplier price and stock changes flow to your listings automatically, with your markup reapplied.",
    icon: "refresh",
    plan: "Scale",
  },
  {
    id: "extension",
    title: "Browser extension",
    body: "Send a product to your import list straight from the supplier's page.",
    icon: "import",
  },
];

interface Faq {
  q: string;
  a: ReactNode;
}

const FAQS: Faq[] = [
  {
    q: "Is DropFlow really free?",
    a: `Yes. The Starter plan costs nothing and includes ${formatNumber(PLANS.starter.importsPerMonth ?? 0)} imports a month from AliExpress, Alibaba and Temu, pricing rules and publishing to Shopify. You only pay if you choose ${PLANS.pro.name} (from ${formatMoney(PLANS.pro.monthlyPrice)} a month) or ${PLANS.scale.name}.`,
  },
  {
    q: "Do I need a credit card?",
    a: "No. DropFlow is billed through Shopify, so paid plans appear on your regular Shopify invoice. There is nothing to enter to start on Starter.",
  },
  {
    q: "What happens when I reach my import limit?",
    a: `Your allowance resets on the first of each month. If you need more before then, you can move to ${PLANS.pro.name} (${PLANS.pro.importsPerMonth === null ? "unlimited" : `${formatNumber(PLANS.pro.importsPerMonth)} a month`}) or ${PLANS.scale.name} (${PLANS.scale.importsPerMonth === null ? "unlimited" : `${formatNumber(PLANS.scale.importsPerMonth)} a month`}) from the Plans page in the app. Products you already imported stay where they are.`,
  },
  {
    q: "How many AI rewrites do I get?",
    a: `${PLANS.pro.name} includes ${formatNumber(PLANS.pro.aiRewritesPerMonth)} AI rewrites or translations a month and ${PLANS.scale.name} includes ${formatNumber(PLANS.scale.aiRewritesPerMonth)}. The count resets on the first of each month, and you only use one when a suggestion is generated.`,
  },
  {
    q: "Which suppliers can I order from automatically?",
    a: "Auto-ordering works with AliExpress on Pro and Scale once you connect your AliExpress account. Alibaba and Temu products import the same way; you place those supplier orders yourself and add the tracking number in DropFlow.",
  },
  {
    q: "Can I change or cancel my plan?",
    a: `Yes. Switch plans or cancel from the Plans page in the app at any time; Shopify prorates the charge. Annual billing charges ${12 - ANNUAL_FREE_MONTHS} months for a year, so ${ANNUAL_FREE_MONTHS} months are free.`,
  },
  {
    q: "What happens to my data if I uninstall?",
    a: "DropFlow's access to your store ends straight away. When Shopify then asks for your store's data to be erased, DropFlow deletes your settings, import list and supplier orders. Products you published stay in your Shopify store, because they are yours.",
  },
];

/* ========================================================================== */
/* Helpers                                                                    */
/* ========================================================================== */

const SHOP_INPUT = "input[name='shop']";

/**
 * On phones the hero art is wider than the screen and scrolls sideways. Open
 * it centred on the "Your listing" column so the first view is one complete
 * card with suppliers and the store peeking in on either side, instead of a
 * left-aligned crop that cuts the listing card in half.
 */
function centreOnLoad(el: HTMLDivElement | null) {
  if (!el) return;
  const centre = () => {
    const extra = el.scrollWidth - el.clientWidth;
    if (extra > 0) el.scrollLeft = extra / 2;
  };
  centre();
  const img = el.querySelector("img");
  if (img && !img.complete) img.addEventListener("load", centre, { once: true });
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

function scrollToId(id: string, focusSelector?: string) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = prefersReducedMotion();
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  if (focusSelector) {
    const target = el.querySelector<HTMLElement>(focusSelector);
    // Focus after the scroll settles so the browser does not jump.
    window.setTimeout(
      () => target?.focus({ preventScroll: true }),
      reduced ? 0 : 500,
    );
  }
}

/** Every "start" call to action goes to the shop-domain form and focuses it. */
function goToSignup(showForm: boolean) {
  scrollToId("login", showForm ? SHOP_INPUT : undefined);
}

/** Like useInView, but assumes "visible" until measured so nothing flashes on first paint. */
function useVisible(ref: RefObject<Element | null>, initial: boolean) {
  const [visible, setVisible] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}

interface RevealProps {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
  as?: "div" | "li" | "article";
}

/** Scroll-triggered reveal: fade + small rise, once. Opacity only under reduced motion. */
function Reveal({ children, delay = 0, className, y = 20, as = "div" }: RevealProps) {
  const reduced = useReducedMotion() ?? false;
  const Comp = motion[as] as typeof motion.div;
  return (
    <Comp
      className={className}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y }}
      whileInView={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{
        ...gentleSpring,
        delay,
        opacity: { duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] },
      }}
    >
      {children}
    </Comp>
  );
}

/** Types `text` once when `active` becomes true. Shows it whole under reduced motion. */
function useTypewriter(text: string, active: boolean, reduced: boolean) {
  const [count, setCount] = useState(reduced ? text.length : 0);
  useEffect(() => {
    if (reduced) {
      setCount(text.length);
      return;
    }
    if (!active) return;
    let i = 0;
    const timer = window.setInterval(() => {
      i += 2;
      setCount(Math.min(i, text.length));
      if (i >= text.length) window.clearInterval(timer);
    }, 24);
    return () => window.clearInterval(timer);
  }, [active, reduced, text]);
  return text.slice(0, count);
}

function Brand({ asLink = true }: { asLink?: boolean }) {
  const mark = (
    <span className="df-brand">
      <span className="df-brand__mark" aria-hidden="true" />
      DropFlow
    </span>
  );
  return asLink ? (
    <Link to="/" className="lp-brand" aria-label="DropFlow home">
      {mark}
    </Link>
  ) : (
    mark
  );
}

function Reassurance({ className }: { className?: string }) {
  return (
    <p className={cx("df-reassure", className)}>
      {REASSURANCE.map((item) => (
        <span key={item}>
          <Icon name="check" size={14} />
          {item}
        </span>
      ))}
    </p>
  );
}

function SectionHead({
  id,
  eyebrow,
  title,
  sub,
  align = "center",
}: {
  id: string;
  eyebrow?: string;
  title: ReactNode;
  sub?: ReactNode;
  align?: "center" | "start";
}) {
  return (
    <Reveal className={cx("lp-head", align === "start" && "lp-head--start")}>
      {eyebrow ? <p className="lp-eyebrow">{eyebrow}</p> : null}
      <h2 id={id} className="lp-title">
        {title}
      </h2>
      {sub ? <p className="df-lead lp-head__sub">{sub}</p> : null}
    </Reveal>
  );
}

/* ========================================================================== */
/* Login card (shared with /auth/login)                                       */
/* ========================================================================== */

export function LoginCard({
  showForm = true,
  errors,
  submitting = false,
  defaultShop = "",
  action = "/auth/login",
  autoFocus = false,
  headingLevel = "h2",
  id,
}: LoginCardProps) {
  const Heading = headingLevel;
  const titleId = `${id ?? "login"}-title`;

  return (
    <GlassCard
      as="section"
      padding="lg"
      className="lp-login"
      id={id}
      aria-labelledby={titleId}
    >
      {showForm ? (
        <Form method="post" action={action} className="lp-login__form" noValidate>
          <div className="lp-login__head">
            <Heading id={titleId} className="lp-login__title">
              Add DropFlow to your store
            </Heading>
            <p className="lp-login__sub">
              New or returning, enter your store address to continue.
            </p>
          </div>
          <TextField
            label="Shop domain"
            name="shop"
            defaultValue={defaultShop}
            placeholder="your-store.myshopify.com"
            hint="The .myshopify.com address shown in your Shopify admin."
            error={errors?.shop}
            prefix={<Icon name="store" size={16} />}
            autoComplete="on"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            // Only the dedicated /auth/login screen opts in; the landing page never steals focus.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={autoFocus}
            maxLength={255}
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            loading={submitting}
            iconEnd="arrow-right"
          >
            {submitting ? "Connecting" : "Continue with Shopify"}
          </Button>
          <p className="lp-login__foot">
            <Icon name="key" size={14} />
            <span>You approve access in Shopify. DropFlow never sees your password.</span>
          </p>
        </Form>
      ) : (
        <div className="lp-login__form">
          <Heading id={titleId} className="lp-login__title">
            Open DropFlow from Shopify
          </Heading>
          <p className="lp-login__sub">
            DropFlow is installed from the Shopify admin. Open Apps in your admin and
            choose DropFlow to continue.
          </p>
        </div>
      )}
    </GlassCard>
  );
}

/* ========================================================================== */
/* Nav                                                                        */
/* ========================================================================== */

function LandingNav({ showForm }: { showForm: boolean }) {
  return (
    <header className="lp-nav df-bar">
      <div className="lp-container lp-nav__inner">
        <Brand />
        <nav aria-label="Primary" className="lp-nav__links">
          <ul>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a className="lp-nav__link" href={link.href}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="lp-nav__actions">
          {showForm ? (
            <a
              className="lp-nav__link lp-nav__login"
              href="#login"
              onClick={(e) => {
                e.preventDefault();
                goToSignup(showForm);
              }}
            >
              Log in
            </a>
          ) : null}
          <Button variant="primary" size="sm" onClick={() => goToSignup(showForm)}>
            {PRIMARY_CTA_SHORT}
          </Button>
        </div>
      </div>
    </header>
  );
}

/* ========================================================================== */
/* Hero                                                                       */
/* ========================================================================== */

function Hero({
  showForm,
  ctaRef,
}: {
  showForm: boolean;
  ctaRef: RefObject<HTMLDivElement>;
}) {
  const reduced = useReducedMotion() ?? false;
  const rise = (delay: number) => ({
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 12 },
    animate: reduced ? { opacity: 1 } : { opacity: 1, y: 0 },
    transition: { ...gentleSpring, delay, opacity: { duration: 0.6, delay } },
  });

  return (
    <section className="lp-hero" aria-labelledby="landing-title">
      <div className="lp-container lp-hero__copy">
        <motion.p className="lp-eyebrow" {...rise(0)}>
          Dropshipping for Shopify
        </motion.p>
        <motion.h1 id="landing-title" className="df-hero-title lp-hero__title" {...rise(0.05)}>
          Paste a supplier link. Start{" "}
          <span className="df-text-brand">selling.</span>
        </motion.h1>
        <motion.p className="df-lead lp-hero__sub" {...rise(0.1)}>
          DropFlow imports, prices and fulfils AliExpress, Alibaba and Temu
          products in your Shopify store.
        </motion.p>
        <motion.div ref={ctaRef} className="lp-hero__actions" {...rise(0.15)}>
          <Button variant="primary" size="lg" onClick={() => goToSignup(showForm)}>
            {PRIMARY_CTA_LABEL}
          </Button>
          <Button
            variant="link"
            size="lg"
            iconEnd="chevron-right"
            onClick={() => scrollToId("how-it-works")}
          >
            See how it works
          </Button>
        </motion.div>
        <motion.div {...rise(0.2)}>
          <Reassurance />
        </motion.div>
      </div>

      <motion.div
        className="lp-container lp-hero__art"
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...gentleSpring, delay: 0.25, opacity: { duration: 0.7, delay: 0.25 } }}
      >
        <div
          ref={centreOnLoad}
          className="lp-hero__frame"
          // Scrolls sideways on phones so the art's labels stay readable; a
          // scrollable region must be keyboard-focusable (WCAG 2.1.1).
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          role="region"
          aria-label="How DropFlow works, illustrated"
        >
          <div className="df-glow lp-hero__glow" aria-hidden="true" />
          <img
            className="lp-hero__img"
            src="/art/hero.svg"
            alt="Products from AliExpress, Alibaba and Temu become a priced listing, then appear in your Shopify store"
            width={1200}
            height={612}
            decoding="async"
            loading="eager"
          />
        </div>
        <p className="lp-suppliers">
          <span className="lp-suppliers__label">Import from</span>
          {SUPPLIERS.map((s) => (
            <span key={s.source} className="lp-suppliers__item">
              <span
                className="lp-dot"
                style={{ background: `var(--df-src-${s.source})` }}
                aria-hidden="true"
              />
              {s.name}
            </span>
          ))}
        </p>
      </motion.div>
    </section>
  );
}

/* ========================================================================== */
/* Trust strip (honest product facts)                                         */
/* ========================================================================== */

function TrustStrip() {
  return (
    <section className="lp-trust" aria-label="Why DropFlow is safe to install">
      <ul className="lp-container lp-trust__grid">
        {TRUST_FACTS.map((fact, i) => (
          <Reveal as="li" key={fact.title} delay={i * 0.05} className="lp-trust__item">
            <span className="lp-trust__icon" aria-hidden="true">
              <Icon name={fact.icon} size={20} />
            </span>
            <span className="lp-trust__title">{fact.title}</span>
            <span className="lp-trust__body">{fact.body}</span>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

/* ========================================================================== */
/* Dark showcase: the one bold, full-bleed moment                             */
/* ========================================================================== */

const SHOWCASE_ROWS: {
  name: string;
  source: SupplierSource;
  image: string;
  price: number;
  status: string;
}[] = [
  { name: "Ceramic desk lamp", source: "aliexpress", image: "/mock/lamp.svg", price: 42.99, status: "Live" },
  { name: "Insulated steel bottle", source: "alibaba", image: "/mock/bottle.svg", price: 24.99, status: "Live" },
  { name: "Minimal analogue watch", source: "temu", image: "/mock/watch.svg", price: 59.0, status: "Ready" },
  { name: "Self-watering planter", source: "aliexpress", image: "/mock/planter.svg", price: 19.99, status: "Ready" },
];

const SHOWCASE_BARS = [38, 52, 44, 61, 57, 70, 66, 74, 69, 82, 78, 90, 86, 96];

function Showcase() {
  const reduced = useReducedMotion() ?? false;
  return (
    <section className="df-section df-section--dark lp-showcase" aria-labelledby="showcase-title">
      <div className="df-section__inner">
        <SectionHead
          id="showcase-title"
          eyebrow="The DropFlow app"
          title="Your whole store’s supply chain, on one calm screen."
          sub="Imports, prices, orders and tracking live together inside Shopify admin."
        />
        <Reveal y={32} className="lp-window" delay={0.05}>
          <div className="lp-window__bar" aria-hidden="true">
            <span />
            <span />
            <span />
            <span className="lp-window__title">DropFlow · Dashboard</span>
          </div>
          <div className="lp-window__body" aria-hidden="true">
            <div className="lp-window__stats">
              <Stat label="Products live" value={128} delta={0.12} />
              <Stat label="Orders this month" value={342} delta={0.08} />
              <Stat label="Revenue this month" value={18420} format="currency" delta={0.15} />
              <Stat label="Average margin" value={0.54} format="percent" />
            </div>
            <div className="lp-window__grid">
              <div className="lp-panel">
                <div className="lp-panel__head">
                  <span>Recent imports</span>
                  <span className="lp-panel__meta">4 products</span>
                </div>
                <ul className="lp-rows">
                  {SHOWCASE_ROWS.map((row) => (
                    <li key={row.name} className="lp-row">
                      <ProductThumb src={row.image} alt="" size={44} radius={10} />
                      <span className="lp-row__main">
                        <span className="lp-row__name">{row.name}</span>
                        <SourceBadge source={row.source} />
                      </span>
                      <span className="lp-row__end">
                        <span className="lp-num">{formatMoney(row.price)}</span>
                        <Badge tone={row.status === "Live" ? "success" : "neutral"} dot={row.status === "Live"}>
                          {row.status}
                        </Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="lp-panel">
                <div className="lp-panel__head">
                  <span>Orders, last 14 days</span>
                  <span className="lp-panel__meta">Daily</span>
                </div>
                <div className="lp-chart">
                  {SHOWCASE_BARS.map((h, i) => (
                    <motion.span
                      key={i}
                      className={cx("lp-chart__bar", i === SHOWCASE_BARS.length - 1 && "lp-chart__bar--now")}
                      style={{ height: `${h}%`, transformOrigin: "bottom" }}
                      initial={reduced ? false : { scaleY: 0 }}
                      whileInView={reduced ? undefined : { scaleY: 1 }}
                      viewport={{ once: true, amount: 0.6 }}
                      transition={{ ...spring, delay: 0.03 * i }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Reveal>
        <p className="lp-showcase__note">Example store data shown for illustration.</p>
      </div>
    </section>
  );
}

/* ========================================================================== */
/* Feature vignettes (decorative product UI built from the kit)               */
/* ========================================================================== */

const IMPORT_URL = "https://www.aliexpress.com/item/1005006254417863.html";

const IMPORT_ROWS: {
  name: string;
  source: SupplierSource;
  image: string;
  cost: number;
  price: number;
  variants: number;
}[] = [
  { name: "Stoneware pour-over mug", source: "aliexpress", image: "/mock/mug.svg", cost: 4.82, price: 16.99, variants: 4 },
  { name: "Recycled canvas daypack", source: "alibaba", image: "/mock/backpack-sage.svg", cost: 11.4, price: 34.99, variants: 6 },
  { name: "Wireless earbuds", source: "temu", image: "/mock/earbuds.svg", cost: 9.15, price: 29.99, variants: 3 },
];

function ImportVignette() {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const typed = useTypewriter(IMPORT_URL, inView, reduced);
  const done = typed.length === IMPORT_URL.length;

  return (
    <GlassCard padding="md" className="lp-vignette" aria-hidden="true">
      <div ref={ref} className="lp-vignette__bar">
        <span className="lp-vignette__title">Import list</span>
        <Badge>{IMPORT_ROWS.length} ready</Badge>
      </div>
      <div className="lp-paste">
        <Icon name="link" size={16} />
        <span className="lp-paste__url">
          {typed}
          {done ? null : <span className="lp-caret" />}
        </span>
        <span className="lp-paste__btn">Import</span>
      </div>
      <motion.div
        className="lp-import-rows"
        initial="hidden"
        animate={done ? "show" : "hidden"}
        variants={{
          hidden: {},
          show: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
        }}
      >
        {IMPORT_ROWS.map((row) => (
          <motion.div
            key={row.name}
            className="lp-row lp-row--card"
            variants={{
              hidden: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
              show: { opacity: 1, y: 0, transition: spring },
            }}
          >
            <ProductThumb src={row.image} alt="" size={48} radius={10} />
            <span className="lp-row__main">
              <span className="lp-row__name">{row.name}</span>
              <span className="lp-row__meta">
                <SourceBadge source={row.source} />
                <span className="lp-row__variants">{row.variants} variants</span>
              </span>
            </span>
            <span className="lp-row__end">
              <span className="lp-num lp-row__name">{formatMoney(row.price)}</span>
              <span className="lp-num lp-row__meta">cost {formatMoney(row.cost)}</span>
            </span>
          </motion.div>
        ))}
      </motion.div>
    </GlassCard>
  );
}

const RULES = [
  { band: "$0 – $10", markup: "× 3.0", ending: ".99" },
  { band: "$10 – $40", markup: "× 2.2", ending: ".99" },
  { band: "$40 and up", markup: "× 1.6", ending: ".95" },
];

function PricingVignette() {
  const reduced = useReducedMotion() ?? false;
  const cost = 8.4;
  const shipping = 2.1;
  const price = 24.99;
  const margin = (price - cost - shipping) / price;

  return (
    <GlassCard padding="md" className="lp-vignette" aria-hidden="true">
      <div className="lp-vignette__bar">
        <span className="lp-vignette__title">Pricing rules</span>
        <Badge tone="success" dot>
          Active
        </Badge>
      </div>
      <div className="lp-rules">
        <div className="lp-rules__row lp-rules__head">
          <span>Cost band</span>
          <span>Markup</span>
          <span className="lp-right">Ending</span>
        </div>
        {RULES.map((rule) => (
          <div key={rule.band} className="lp-rules__row">
            <span>{rule.band}</span>
            <span>{rule.markup}</span>
            <span className="lp-right">{rule.ending}</span>
          </div>
        ))}
      </div>
      <div className="lp-margin">
        <div className="lp-vignette__bar">
          <span className="lp-num lp-margin__calc">
            {formatMoney(cost)} + {formatMoney(shipping)} shipping →{" "}
            <strong>{formatMoney(price)}</strong>
          </span>
          <span className="lp-num lp-margin__value">{formatPercent(margin)} margin</span>
        </div>
        <div className="lp-margin__track">
          <motion.div
            className="lp-margin__fill"
            initial={{ scaleX: reduced ? margin : 0 }}
            whileInView={{ scaleX: margin }}
            viewport={{ once: true, amount: 0.8 }}
            transition={{ type: "spring", stiffness: 90, damping: 20, delay: 0.2 }}
          />
        </div>
      </div>
    </GlassCard>
  );
}

function OrdersMini() {
  const steps = [
    { label: "Paid in Shopify", done: true },
    { label: "Matched to supplier", done: true },
    { label: "Placed with AliExpress", done: true },
    { label: "Tracking sent", done: false },
  ];
  return (
    <ol className="lp-orders" aria-hidden="true">
      {steps.map((s) => (
        <li key={s.label} className={cx("lp-orders__step", s.done && "lp-orders__step--done")}>
          <span className="lp-orders__dot">{s.done ? <Icon name="check" size={12} /> : null}</span>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

/* ========================================================================== */
/* Features: two big rows, then a bento                                       */
/* ========================================================================== */

function FeatureRow({
  id,
  eyebrow,
  title,
  body,
  points,
  visual,
  flip = false,
}: {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  points: string[];
  visual: ReactNode;
  flip?: boolean;
}) {
  return (
    <article className={cx("lp-feature", flip && "lp-feature--flip")} aria-labelledby={`${id}-title`}>
      <Reveal className="lp-feature__copy">
        <p className="lp-eyebrow">{eyebrow}</p>
        <h3 id={`${id}-title`} className="lp-feature__title">
          {title}
        </h3>
        <p className="df-body-lg lp-feature__body">{body}</p>
        <ul className="lp-checks">
          {points.map((p) => (
            <li key={p}>
              <Icon name="check" size={16} />
              {p}
            </li>
          ))}
        </ul>
      </Reveal>
      <Reveal className="lp-feature__visual" delay={0.06} y={28}>
        {visual}
      </Reveal>
    </article>
  );
}

function Features() {
  return (
    <section id="features" className="df-section" aria-labelledby="features-title">
      <div className="df-section__inner">
        <SectionHead
          id="features-title"
          title="Everything between the link and the doorstep."
          sub="The repetitive parts of dropshipping, handled. You choose the products."
        />
        <div className="lp-features">
          <FeatureRow
            id="feature-import"
            eyebrow="Import"
            title="One paste. A finished listing."
            body="Drop a product link from AliExpress, Alibaba or Temu. DropFlow pulls the title, gallery, variants, stock and shipping cost, and cleans up the description."
            points={[
              "Every option and variant mapped",
              "Images and descriptions ready to edit",
              "Push to Shopify in one click",
            ]}
            visual={<ImportVignette />}
          />
          <FeatureRow
            id="feature-pricing"
            eyebrow="Pricing"
            title="Rules that protect your margin."
            body="Set markups by cost band, round to the endings your customers expect, and keep compare-at prices in step. Every variant is priced the moment it lands."
            points={[
              "Tiered multipliers or fixed markups",
              "Shipping counted before the markup",
              "Live profit per variant while you edit",
            ]}
            visual={<PricingVignette />}
            flip
          />
        </div>
      </div>
    </section>
  );
}

function Bento() {
  return (
    <section className="df-section df-section--alt" aria-labelledby="bento-title">
      <div className="df-section__inner">
        <SectionHead
          id="bento-title"
          title="And the work after the sale."
          sub="Orders, tracking and upkeep, so your store runs while you find the next product."
        />
        <ul className="lp-bento">
          {BENTO.map((tile, i) => (
            <Reveal
              as="li"
              key={tile.id}
              delay={(i % 3) * 0.05}
              className={cx("lp-tile", tile.wide && "lp-tile--wide")}
            >
              <div className="lp-tile__top">
                <span className="lp-tile__icon" aria-hidden="true">
                  <Icon name={tile.icon} size={22} />
                </span>
                {tile.plan ? <Badge tone="accent">{tile.plan}</Badge> : null}
              </div>
              <h3 className="lp-tile__title">{tile.title}</h3>
              <p className="lp-tile__body">{tile.body}</p>
              {tile.id === "orders" ? <OrdersMini /> : null}
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how-it-works" className="df-section" aria-labelledby="how-title">
      <div className="df-section__inner">
        <SectionHead id="how-title" eyebrow="How it works" title="Three steps from link to live." />
        <ol className="lp-steps">
          {STEPS.map((step, i) => (
            <Reveal as="li" key={step.title} delay={i * 0.06} className="lp-step">
              <span className="lp-step__num" aria-hidden="true">
                {i + 1}
              </span>
              <h3 className="lp-step__title">{step.title}</h3>
              <p className="lp-step__body">{step.body}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Renders nothing until real quotes are added in app/config/marketing.ts. */
function Testimonials() {
  if (TESTIMONIALS.length === 0) return null;
  return (
    <section className="df-section" aria-labelledby="quotes-title">
      <div className="df-section__inner">
        <SectionHead id="quotes-title" title="From merchants using DropFlow." />
        <ul className="lp-quotes">
          {TESTIMONIALS.map((t) => (
            <Reveal as="li" key={t.name} className="lp-quote">
              <blockquote>
                <p>{t.quote}</p>
              </blockquote>
              <p className="lp-quote__who">
                <strong>{t.name}</strong>
                <span>
                  {t.storeUrl ? (
                    <a className="df-link" href={t.storeUrl} rel="noopener noreferrer" target="_blank">
                      {t.role}
                    </a>
                  ) : (
                    t.role
                  )}
                </span>
              </p>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ========================================================================== */
/* Pricing                                                                    */
/* ========================================================================== */

function CycleSwitch({
  value,
  onChange,
}: {
  value: BillingCycle;
  onChange: (c: BillingCycle) => void;
}) {
  const options: { id: BillingCycle; label: string }[] = [
    { id: "monthly", label: "Monthly" },
    { id: "annual", label: "Annual" },
  ];
  return (
    <div className="lp-cycle">
      <div className="lp-cycle__track" role="group" aria-label="Billing period">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={cx("lp-cycle__opt", value === o.id && "lp-cycle__opt--on")}
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
          >
            {value === o.id ? (
              <motion.span layoutId="lp-cycle-pill" className="lp-cycle__pill" transition={spring} />
            ) : null}
            <span className="lp-cycle__label">{o.label}</span>
          </button>
        ))}
      </div>
      <span className="lp-cycle__save">{ANNUAL_FREE_MONTHS} months free with annual</span>
    </div>
  );
}

function PlanCard({
  plan,
  cycle,
  showForm,
}: {
  plan: MarketingPlan;
  cycle: BillingCycle;
  showForm: boolean;
}) {
  const perMonth = plan.perMonth(cycle);
  const charge = plan.charge(cycle);
  const titleId = `plan-${plan.tier}-title`;
  return (
    <GlassCard
      as="article"
      padding="lg"
      className={cx("lp-plan", plan.recommended && "lp-plan--featured df-card--featured")}
      aria-labelledby={titleId}
    >
      <div className="lp-plan__head">
        <h3 id={titleId} className="lp-plan__name">
          {plan.name}
        </h3>
        {plan.recommended ? <Badge tone="accent">Recommended</Badge> : null}
      </div>
      <p className="lp-plan__tagline">{plan.tagline}</p>
      <p className="lp-plan__price">
        {plan.free ? (
          <span className="lp-plan__amount">Free</span>
        ) : (
          <>
            <span className="lp-plan__amount lp-num">
              {formatMoney(perMonth, PRICING_CURRENCY)}
            </span>
            <span className="lp-plan__per">/ month</span>
          </>
        )}
      </p>
      <p className="lp-plan__billing">
        {plan.free
          ? "Free forever. No card needed."
          : cycle === "annual"
            ? `Billed ${formatMoney(charge, PRICING_CURRENCY)} yearly. Save ${formatMoney(plan.annualSaving, PRICING_CURRENCY)}.`
            : "Billed monthly through Shopify"}
      </p>
      <Button
        variant={plan.recommended ? "primary" : "outline"}
        size="lg"
        block
        onClick={() => goToSignup(showForm)}
      >
        Start free
      </Button>
      <p className="lp-plan__note">
        {plan.free ? "Start importing as soon as you install." : `Install free, then choose ${plan.name} in the app.`}
      </p>
      <ul className="lp-plan__list">
        {plan.highlights.map((h) => (
          <li key={h}>
            <Icon name="check" size={16} />
            {h}
          </li>
        ))}
      </ul>
      {/* Highlights already list what a plan includes, so the second list only
          names what it leaves out. Repeating every included feature made the
          cards twice as long and hard to compare. */}
      {plan.features.some((f) => !f.included) ? (
        <div className="lp-plan__missing">
          <p className="lp-plan__missing-label">Not included</p>
          <ul className="lp-plan__features" aria-label={`Not included in ${plan.name}`}>
            {plan.features
              .filter((f) => !f.included)
              .map((f) => (
                <li key={f.feature} className="lp-plan__off">
                  <Icon name="x" size={14} />
                  <span>{f.label}</span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </GlassCard>
  );
}

function Pricing({ showForm }: { showForm: boolean }) {
  const [cycle, setCycle] = useState<BillingCycle>("annual");
  return (
    <section id="pricing" className="df-section df-section--alt" aria-labelledby="pricing-title">
      <div className="df-section__inner">
        <SectionHead
          id="pricing-title"
          eyebrow="Pricing"
          title="Start free. Upgrade when you sell."
          sub="Every plan is billed through Shopify in USD. Change or cancel any time."
        />
        <Reveal className="lp-pricing__switch">
          <CycleSwitch value={cycle} onChange={setCycle} />
        </Reveal>
        <div className="lp-plans">
          {MARKETING_PLANS.map((plan, i) => (
            <Reveal key={plan.tier} delay={i * 0.05} className="lp-plans__cell">
              <PlanCard plan={plan} cycle={cycle} showForm={showForm} />
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ========================================================================== */
/* FAQ                                                                        */
/* ========================================================================== */

function FaqItem({ faq }: { faq: Faq }) {
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion() ?? false;
  const uid = useId();
  const panelId = `${uid}-panel`;
  const buttonId = `${uid}-button`;
  return (
    <li className={cx("lp-faq__item", open && "lp-faq__item--open")}>
      <h3 className="lp-faq__q">
        <button
          id={buttonId}
          type="button"
          className="lp-faq__btn"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <span>{faq.q}</span>
          <span className="lp-faq__icon" aria-hidden="true">
            <Icon name="plus" size={18} />
          </span>
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="faq-panel"
            id={panelId}
            role="region"
            aria-labelledby={buttonId}
            className="lp-faq__panel"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="lp-faq__a">{faq.a}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </li>
  );
}

function FaqSection() {
  return (
    <section id="faq" className="df-section" aria-labelledby="faq-title">
      <div className="df-section__inner lp-faq">
        <SectionHead id="faq-title" title="Questions, answered." />
        <ul className="lp-faq__list">
          {FAQS.map((faq) => (
            <FaqItem key={faq.q} faq={faq} />
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ========================================================================== */
/* Final call to action with the login form                                   */
/* ========================================================================== */

function FinalCta({
  bandRef,
  ...props
}: LandingViewProps & { bandRef: RefObject<HTMLElement> }) {
  return (
    <section
      ref={bandRef}
      className="df-section df-section--alt lp-final"
      aria-labelledby="final-title"
    >
      <div className="df-section__inner lp-final__grid">
        <Reveal className="lp-final__copy">
          <h2 id="final-title" className="lp-title">
            Your next product is one paste away.
          </h2>
          <p className="df-lead">
            Add DropFlow to your store, paste a supplier link and see it priced
            and ready to publish.
          </p>
          <Reassurance className="lp-final__reassure" />
        </Reveal>
        <Reveal delay={0.08} className="lp-final__card">
          <LoginCard
            id="login"
            headingLevel="h3"
            showForm={props.showForm}
            errors={props.errors}
            submitting={props.submitting}
            defaultShop={props.defaultShop}
            action={props.loginAction}
          />
        </Reveal>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-footer">
      <div className="lp-container lp-footer__inner">
        <div className="lp-footer__brand">
          <Brand asLink={false} />
          <span>© 2026 DropFlow. Dropshipping for Shopify.</span>
        </div>
        <ul className="lp-footer__links">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a className="lp-footer__link" href={link.href}>
                {link.label}
              </a>
            </li>
          ))}
          {LEGAL_LINKS.map((link) => (
            <li key={link.href}>
              <Link className="lp-footer__link" to={link.href}>
                {link.label}
              </Link>
            </li>
          ))}
          <li>
            <a className="lp-footer__link" href={SUPPORT_MAILTO}>
              {SUPPORT_EMAIL}
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}

/** Mobile-only bottom bar: appears once the hero CTA leaves view, hides at the final band. */
function MobileCtaBar({ show, showForm }: { show: boolean; showForm: boolean }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          key="mobile-bar"
          className="lp-mbar df-bar"
          initial={reduced ? { opacity: 0 } : { y: "110%" }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { y: "110%" }}
          transition={spring}
        >
          <Button variant="primary" size="lg" block onClick={() => goToSignup(showForm)}>
            {PRIMARY_CTA_LABEL}
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/* ========================================================================== */
/* Views                                                                      */
/* ========================================================================== */

/** Public marketing page with shop login. Self-framed: draws its own backdrop. */
export function LandingView({
  showForm,
  errors,
  submitting = false,
  defaultShop,
  loginAction = "/auth/login",
}: LandingViewProps) {
  // If the server returned a login error, bring the form into view.
  const hasError = Boolean(errors?.shop);
  useEffect(() => {
    if (hasError) scrollToId("login", SHOP_INPUT);
  }, [hasError]);

  const heroCtaRef = useRef<HTMLDivElement>(null);
  const finalRef = useRef<HTMLElement>(null);
  const heroCtaVisible = useVisible(heroCtaRef, true);
  const finalVisible = useVisible(finalRef, false);

  return (
    <div className="lp-page">
      <Backdrop variant="hero" />
      <LandingNav showForm={showForm} />
      <main className="lp-main">
        <Hero showForm={showForm} ctaRef={heroCtaRef} />
        <TrustStrip />
        <Showcase />
        <Features />
        <Bento />
        <HowItWorks />
        <Testimonials />
        <Pricing showForm={showForm} />
        <FaqSection />
        <FinalCta
          bandRef={finalRef}
          showForm={showForm}
          errors={errors}
          submitting={submitting}
          defaultShop={defaultShop}
          loginAction={loginAction}
        />
      </main>
      <Footer />
      <MobileCtaBar show={!heroCtaVisible && !finalVisible} showForm={showForm} />
    </div>
  );
}

/** Standalone /auth/login screen: same nav, light field and card as the landing page. */
export function LoginScreen({
  showForm = true,
  errors,
  submitting = false,
  defaultShop,
}: LoginScreenProps) {
  return (
    <div className="lp-page lp-auth">
      <Backdrop variant="hero" />
      <header className="lp-nav df-bar">
        <div className="lp-container lp-nav__inner">
          <Brand />
        </div>
      </header>
      <main className="lp-auth__main">
        <MotionPage className="lp-auth__stack">
          <LoginCard
            id="login"
            headingLevel="h1"
            showForm={showForm}
            errors={errors}
            submitting={submitting}
            defaultShop={defaultShop}
            // The login screen has a single task: entering the shop domain.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
          />
          <Reassurance />
          <Link to="/" className="df-link lp-auth__back">
            <Icon name="chevron-left" size={14} />
            What is DropFlow?
          </Link>
        </MotionPage>
      </main>
      <footer className="lp-footer">
        <div className="lp-container lp-footer__inner">
          <span>© 2026 DropFlow · Secured by Shopify sign-in</span>
          <ul className="lp-footer__links">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link className="lp-footer__link" to={link.href}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </footer>
    </div>
  );
}

export const previewProps: LandingViewProps = {
  showForm: true,
  errors: {},
  submitting: false,
};

export default LandingView;
