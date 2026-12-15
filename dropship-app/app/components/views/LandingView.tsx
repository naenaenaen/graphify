import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Form, Link } from "react-router";
import {
  motion,
  useInView,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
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
  TextField,
  cx,
  formatMoney,
  formatPercent,
  gentleSpring,
  spring,
  type IconName,
  type SupplierSource,
} from "../ui";
import styles from "../../routes/_index/styles.module.css";

/* ========================================================================== */
/* Public props                                                               */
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
  headingLevel?: "h1" | "h2";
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

const SUPPLIERS: { source: SupplierSource; name: string; hue: string }[] = [
  { source: "aliexpress", name: "AliExpress", hue: "var(--df-src-aliexpress)" },
  { source: "alibaba", name: "Alibaba", hue: "var(--df-src-alibaba)" },
  { source: "temu", name: "Temu", hue: "var(--df-src-temu)" },
];

const NAV_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#login", label: "Log in" },
];

interface Feature {
  id: string;
  title: string;
  body: string;
  points: string[];
  Visual: ComponentType;
}

const FEATURES: Feature[] = [
  {
    id: "import",
    title: "Import in one paste",
    body: "Drop a product link from AliExpress, Alibaba or Temu. DropFlow pulls the title, gallery, variants, stock and shipping cost, and cleans the description so it reads like your brand wrote it.",
    points: [
      "Every option and variant, mapped automatically",
      "Images and descriptions sanitised and ready to edit",
      "A browser extension for one-click imports",
    ],
    Visual: ImportVignette,
  },
  {
    id: "pricing",
    title: "Pricing rules that protect your margin",
    body: "Set markups by cost band, round to the endings your customers expect, and keep a compare-at price in step. Every variant is priced the moment it lands, so nothing ships below cost.",
    points: [
      "Tiered multipliers or fixed markups per cost band",
      "Shipping folded into cost before the markup applies",
      "Live profit per variant while you edit",
    ],
    Visual: PricingVignette,
  },
  {
    id: "orders",
    title: "Orders that place themselves",
    body: "When a customer checks out, DropFlow matches each line to its supplier variant and places the order with the shipping address already filled in. You review exceptions, not every order.",
    points: [
      "Line items matched to supplier SKUs",
      "Address and contact passed through securely",
      "Clear status for every supplier order",
    ],
    Visual: OrdersVignette,
  },
  {
    id: "tracking",
    title: "Tracking back to Shopify",
    body: "As soon as the supplier ships, the tracking number flows back into the Shopify order, the fulfilment is created and your customer is notified. No spreadsheets, no copy and paste.",
    points: [
      "Fulfilments created with carrier and tracking link",
      "Shopify sends the shipping confirmation for you",
      "A full timeline on every order",
    ],
    Visual: TrackingVignette,
  },
];

const STEPS: { title: string; body: string; icon: IconName }[] = [
  {
    title: "Connect your store",
    body: "Enter your .myshopify.com address and approve DropFlow. Link your AliExpress account in Settings when you are ready to fulfil.",
    icon: "store",
  },
  {
    title: "Paste a supplier link",
    body: "Products arrive in your import list with variants, images and prices calculated from your rules. Edit anything before it goes live.",
    icon: "link",
  },
  {
    title: "Push and fulfil",
    body: "Publish to Shopify in one click. New orders are placed with the supplier and tracking comes back on its own.",
    icon: "truck",
  },
];

/* ========================================================================== */
/* Motion helpers                                                             */
/* ========================================================================== */

function scrollToId(id: string, focusSelector?: string) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  if (focusSelector) {
    const target = el.querySelector<HTMLElement>(focusSelector);
    // Focus after the scroll settles so the browser does not jump.
    window.setTimeout(
      () => target?.focus({ preventScroll: true }),
      reduced ? 0 : 450,
    );
  }
}

interface RevealProps {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
  as?: "div" | "li" | "section";
}

/** Scroll-triggered reveal: fade + rise on a gentle spring, once. */
function Reveal({
  children,
  delay = 0,
  className,
  y = 28,
  as = "div",
}: RevealProps) {
  const reduced = useReducedMotion() ?? false;
  const Comp = motion[as] as typeof motion.div;
  return (
    <Comp
      className={className}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y }}
      whileInView={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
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
    }, 28);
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
    <Link to="/" className={styles.brandLink} aria-label="DropFlow home">
      {mark}
    </Link>
  ) : (
    mark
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
      className={styles.loginCard}
      id={id}
      aria-labelledby={titleId}
    >
      {showForm ? (
        <Form
          method="post"
          action={action}
          className={styles.loginForm}
          noValidate
        >
          <div className={styles.loginHeader}>
            <Heading id={titleId} className={styles.loginTitle}>
              Log in to DropFlow
            </Heading>
            <p className={styles.loginSub}>
              Enter your store address to install DropFlow or pick up where you
              left off.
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
          <div className={styles.loginFoot}>
            <Icon name="key" size={14} />
            <span>
              You will approve access in Shopify. DropFlow never sees your
              password.
            </span>
          </div>
        </Form>
      ) : (
        <div className={styles.loginUnavailable}>
          <Heading id={titleId} className={styles.loginTitle}>
            Open DropFlow from Shopify
          </Heading>
          <p className={styles.loginSub}>
            DropFlow is installed from the Shopify admin. Open Apps in your
            admin and choose DropFlow to continue.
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
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, "change", (v) => setScrolled(v > 8));

  return (
    <header className={cx(styles.nav, scrolled && styles.navScrolled)}>
      <div className={cx(styles.container, styles.navInner)}>
        <Brand />
        <nav aria-label="Primary">
          <ul className={styles.navLinks}>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a className={styles.navLink} href={link.href}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <Button
          variant={scrolled ? "primary" : "secondary"}
          size="sm"
          onClick={() =>
            scrollToId("login", showForm ? "input[name='shop']" : undefined)
          }
        >
          {showForm ? "Get started" : "Learn more"}
        </Button>
      </div>
    </header>
  );
}

/* ========================================================================== */
/* Hero                                                                       */
/* ========================================================================== */

function Hero({ showForm }: { showForm: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const artRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: artRef,
    offset: ["start end", "end start"],
  });
  const smooth = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 30,
    mass: 0.6,
  });
  const tilt = useTransform(smooth, [0, 0.45], [14, 0]);
  const artY = useTransform(smooth, [0, 1], [40, -60]);
  const artScale = useTransform(smooth, [0, 0.45], [0.94, 1]);
  const chipLeftY = useTransform(smooth, [0, 1], [60, -90]);
  const chipRightY = useTransform(smooth, [0, 1], [20, -140]);

  const float = (distance: number, duration: number) =>
    reduced
      ? {}
      : {
          animate: { y: [0, -distance, 0] },
          transition: {
            duration,
            repeat: Infinity,
            ease: "easeInOut" as const,
          },
        };

  const rise = (delay: number) => ({
    initial: reduced
      ? { opacity: 0 }
      : { opacity: 0, y: 16, filter: "blur(6px)" },
    animate: reduced
      ? { opacity: 1 }
      : { opacity: 1, y: 0, filter: "blur(0px)" },
    transition: {
      ...gentleSpring,
      delay,
      opacity: { duration: 0.6, delay },
      filter: { duration: 0.6, delay },
    },
  });

  return (
    <section className={styles.hero} aria-labelledby="landing-title">
      <div className={styles.container}>
        <div className={styles.heroCopy}>
          <motion.span className={styles.heroPill} {...rise(0)}>
            <span className={styles.heroPillDot} aria-hidden="true">
              <Icon name="sparkle" size={11} />
            </span>
            Now importing from Temu, alongside AliExpress and Alibaba
          </motion.span>
          <motion.h1
            id="landing-title"
            className={styles.heroTitle}
            {...rise(0.06)}
          >
            Your supplier catalog,{" "}
            <span className={styles.heroAccent}>one paste away.</span>
          </motion.h1>
          <motion.p className={styles.heroSub} {...rise(0.12)}>
            DropFlow turns a product link into a priced, polished Shopify
            listing, then places the order and brings tracking home when a
            customer buys.
          </motion.p>
          <motion.div className={styles.heroActions} {...rise(0.18)}>
            <Button
              variant="primary"
              size="lg"
              iconEnd="arrow-right"
              onClick={() =>
                scrollToId("login", showForm ? "input[name='shop']" : undefined)
              }
            >
              {showForm ? "Connect your store" : "Get DropFlow"}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => scrollToId("how-it-works")}
            >
              See how it works
            </Button>
          </motion.div>
          <motion.span className={styles.heroMeta} {...rise(0.24)}>
            Free while you build your catalog. No card required.
          </motion.span>
        </div>

        <div className={styles.heroArtWrap} ref={artRef}>
          <div className={styles.heroArtGlow} aria-hidden="true" />
          <motion.div
            className={styles.heroArtFrame}
            style={
              reduced ? undefined : { rotateX: tilt, y: artY, scale: artScale }
            }
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 40 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{
              ...gentleSpring,
              delay: 0.2,
              opacity: { duration: 0.7, delay: 0.2 },
            }}
          >
            <img
              className={styles.heroArt}
              src="/art/hero.svg"
              alt="Products flowing from AliExpress, Alibaba and Temu into a Shopify storefront"
              width={1200}
              height={720}
              decoding="async"
              loading="eager"
            />
          </motion.div>

          <motion.div
            className={cx(styles.floatChip, styles.floatChipLeft)}
            style={reduced ? undefined : { y: chipLeftY }}
            aria-hidden="true"
          >
            <motion.div
              style={{ display: "flex", alignItems: "center", gap: 10 }}
              {...float(6, 5.5)}
            >
              <span className={styles.floatChipIcon}>
                <Icon name="import" size={16} />
              </span>
              <span>
                <span className={styles.floatChipLabel}>Imported in 3.2 s</span>
                <span className={styles.floatChipValue}>
                  Linen overshirt, 12 variants
                </span>
              </span>
            </motion.div>
          </motion.div>

          <motion.div
            className={cx(styles.floatChip, styles.floatChipRight)}
            style={reduced ? undefined : { y: chipRightY }}
            aria-hidden="true"
          >
            <motion.div
              style={{ display: "flex", alignItems: "center", gap: 10 }}
              {...float(8, 6.5)}
            >
              <span
                className={cx(
                  styles.floatChipIcon,
                  styles.floatChipIconSuccess,
                )}
              >
                <Icon name="check" size={16} />
              </span>
              <span>
                <span className={styles.floatChipLabel}>Margin protected</span>
                <span className={styles.floatChipValue}>
                  {formatMoney(24.99)} · {formatPercent(0.58)} margin
                </span>
              </span>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

/* ========================================================================== */
/* Supplier word-marks                                                        */
/* ========================================================================== */

function SupplierStrip() {
  const reduced = useReducedMotion() ?? false;
  return (
    <section className={styles.suppliers} aria-labelledby="suppliers-label">
      <div className={styles.container}>
        <Reveal>
          <p id="suppliers-label" className={styles.suppliersLabel}>
            Import from the marketplaces you already source from
          </p>
        </Reveal>
        <div className={styles.flow}>
          <motion.ul
            className={styles.wordmarks}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.6 }}
            variants={{
              hidden: {},
              show: { transition: { staggerChildren: 0.09 } },
            }}
          >
            {SUPPLIERS.map((s) => (
              <motion.li
                key={s.source}
                className={styles.wordmark}
                variants={{
                  hidden: reduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: 14, filter: "blur(4px)" },
                  show: {
                    opacity: 1,
                    ...(reduced ? {} : { y: 0, filter: "blur(0px)" }),
                    transition: {
                      ...spring,
                      opacity: { duration: 0.4 },
                      filter: { duration: 0.4 },
                    },
                  },
                }}
                whileHover={reduced ? undefined : { y: -2 }}
              >
                <span
                  className={styles.wordmarkDot}
                  style={{ background: s.hue }}
                  aria-hidden="true"
                />
                {s.name}
              </motion.li>
            ))}
          </motion.ul>

          <div className={styles.flowTrack} aria-hidden="true">
            {reduced ? null : (
              <motion.span
                className={styles.flowPulse}
                animate={{ left: ["0%", "100%"], opacity: [0, 1, 1, 0] }}
                transition={{
                  duration: 2.4,
                  repeat: Infinity,
                  ease: [0.45, 0, 0.2, 1],
                  repeatDelay: 0.4,
                }}
              />
            )}
          </div>

          <Reveal delay={0.3}>
            <span className={styles.flowTarget}>
              <Icon name="store" size={16} />
              Your Shopify store
            </span>
          </Reveal>
        </div>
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
  {
    name: "Stoneware pour-over mug",
    source: "aliexpress",
    image: "/art/mock/mug.svg",
    cost: 4.82,
    price: 16.99,
    variants: 4,
  },
  {
    name: "Recycled canvas daypack",
    source: "alibaba",
    image: "/art/mock/backpack.svg",
    cost: 11.4,
    price: 34.99,
    variants: 6,
  },
  {
    name: "Wireless earbuds, noise cancelling",
    source: "temu",
    image: "/art/mock/earbuds.svg",
    cost: 9.15,
    price: 29.99,
    variants: 3,
  },
];

function ImportVignette() {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const typed = useTypewriter(IMPORT_URL, inView, reduced);
  const done = typed.length === IMPORT_URL.length;

  return (
    <GlassCard padding="md" aria-hidden="true">
      <div className={styles.vignette}>
        <div ref={ref} className={styles.vignetteBar}>
          <span className={styles.vignetteTitle}>Import list</span>
          <Badge tone="accent">{IMPORT_ROWS.length} ready</Badge>
        </div>
        <div className={styles.pasteField}>
          <Icon name="link" size={16} />
          <span className={styles.pasteUrl}>
            {typed}
            {done ? null : (
              <motion.span
                className={styles.caret}
                animate={reduced ? undefined : { opacity: [1, 0, 1] }}
                transition={{ duration: 1, repeat: Infinity }}
              />
            )}
          </span>
          <span className="df-btn df-btn--primary df-btn--sm">
            <span className="df-btn__label">Import</span>
          </span>
        </div>
        <motion.div
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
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
              className={styles.importRow}
              variants={{
                hidden: reduced
                  ? { opacity: 0 }
                  : { opacity: 0, y: 10, scale: 0.98 },
                show: {
                  opacity: 1,
                  ...(reduced ? {} : { y: 0, scale: 1 }),
                  transition: spring,
                },
              }}
            >
              <ProductThumb src={row.image} alt="" size={44} radius={10} />
              <div style={{ minWidth: 0 }}>
                <div className={styles.importName}>{row.name}</div>
                <div className={styles.importMeta}>
                  <SourceBadge source={row.source} />
                  <span>{row.variants} variants</span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className={cx(styles.importName, styles.num)}>
                  {formatMoney(row.price)}
                </div>
                <div
                  className={cx(styles.importMeta, styles.num)}
                  style={{ justifyContent: "flex-end" }}
                >
                  cost {formatMoney(row.cost)}
                </div>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </div>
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
    <GlassCard padding="md" aria-hidden="true">
      <div className={styles.vignette}>
        <div className={styles.vignetteBar}>
          <span className={styles.vignetteTitle}>Pricing rules</span>
          <Badge tone="success" dot>
            Active
          </Badge>
        </div>
        <div className={styles.ruleTable}>
          <div className={cx(styles.ruleRow, styles.ruleHead)}>
            <span>Cost band</span>
            <span>Markup</span>
            <span className={styles.ruleRight}>Ending</span>
          </div>
          {RULES.map((rule, i) => (
            <motion.div
              key={rule.band}
              className={styles.ruleRow}
              initial={reduced ? { opacity: 0 } : { opacity: 0, x: -8 }}
              whileInView={reduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{ ...spring, delay: 0.08 * i }}
            >
              <span>{rule.band}</span>
              <span>{rule.markup}</span>
              <span className={styles.ruleRight}>{rule.ending}</span>
            </motion.div>
          ))}
        </div>
        <div className={styles.marginBar}>
          <div className={styles.vignetteBar}>
            <span className={cx("df-small", styles.num)}>
              Cost {formatMoney(cost)} + shipping {formatMoney(shipping)} →{" "}
              <strong>{formatMoney(price)}</strong>
            </span>
            <span
              className={cx("df-small", styles.num)}
              style={{ color: "var(--df-success)", fontWeight: 600 }}
            >
              {formatPercent(margin)} margin
            </span>
          </div>
          <div className={styles.marginTrack}>
            <motion.div
              className={styles.marginFill}
              initial={{ scaleX: reduced ? margin : 0 }}
              whileInView={{ scaleX: margin }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{
                type: "spring",
                stiffness: 90,
                damping: 20,
                delay: 0.3,
              }}
            />
          </div>
        </div>
      </div>
    </GlassCard>
  );
}

type StepState = "done" | "active" | "pending";

interface TimelineEntry {
  title: string;
  sub: ReactNode;
  time: string;
  state: StepState;
  icon: IconName;
}

function Timeline({ entries }: { entries: TimelineEntry[] }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.ol
      className={styles.timeline}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.5 }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.12 } } }}
    >
      {entries.map((entry) => (
        <motion.li
          key={entry.title}
          className={styles.timelineItem}
          variants={{
            hidden: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
            show: {
              opacity: 1,
              ...(reduced ? {} : { y: 0 }),
              transition: spring,
            },
          }}
        >
          <span
            className={cx(
              styles.timelineDot,
              entry.state === "done" && styles.timelineDotDone,
              entry.state === "active" && styles.timelineDotActive,
            )}
          >
            <Icon
              name={entry.state === "done" ? "check" : entry.icon}
              size={14}
            />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className={styles.timelineTitle}>{entry.title}</div>
            <div className={styles.timelineSub}>{entry.sub}</div>
          </div>
          <span className={styles.timelineTime}>{entry.time}</span>
        </motion.li>
      ))}
    </motion.ol>
  );
}

function OrdersVignette() {
  return (
    <GlassCard padding="md" aria-hidden="true">
      <div className={styles.vignette}>
        <div className={styles.vignetteBar}>
          <span className={styles.vignetteTitle}>
            Order #1042 · Maya Lindqvist
          </span>
          <Badge tone="accent">Placed</Badge>
        </div>
        <Timeline
          entries={[
            {
              title: "Paid in Shopify",
              sub: `2 items · ${formatMoney(51.98)}`,
              time: "09:14",
              state: "done",
              icon: "cart",
            },
            {
              title: "Matched to supplier variants",
              sub: "Sage / M and Sand / L",
              time: "09:14",
              state: "done",
              icon: "link",
            },
            {
              title: "Placed with AliExpress",
              sub: "Supplier order 8173 0492 5561",
              time: "09:15",
              state: "active",
              icon: "box",
            },
            {
              title: "Awaiting shipment",
              sub: "Usually 1 to 3 days",
              time: "—",
              state: "pending",
              icon: "clock",
            },
          ]}
        />
      </div>
    </GlassCard>
  );
}

function TrackingVignette() {
  return (
    <GlassCard padding="md" aria-hidden="true">
      <div className={styles.vignette}>
        <div className={styles.vignetteBar}>
          <span className={styles.vignetteTitle}>Fulfilment · Order #1042</span>
          <Badge tone="success" dot>
            Fulfilled
          </Badge>
        </div>
        <Timeline
          entries={[
            {
              title: "Shipped by supplier",
              sub: (
                <>
                  Cainiao ·{" "}
                  <span className={styles.trackingCode}>LP00498215673CN</span>
                </>
              ),
              time: "Dec 11",
              state: "done",
              icon: "truck",
            },
            {
              title: "Fulfilment created in Shopify",
              sub: "Tracking link added to the order",
              time: "Dec 11",
              state: "done",
              icon: "refresh",
            },
            {
              title: "Customer notified",
              sub: "Shipping confirmation sent by Shopify",
              time: "Dec 11",
              state: "done",
              icon: "check",
            },
            {
              title: "In transit",
              sub: "Arrived at destination country",
              time: "Dec 14",
              state: "active",
              icon: "globe",
            },
          ]}
        />
      </div>
    </GlassCard>
  );
}

/* ========================================================================== */
/* Sections                                                                   */
/* ========================================================================== */

function Features() {
  return (
    <section
      id="features"
      className={styles.section}
      aria-labelledby="features-title"
    >
      <div className={styles.container}>
        <Reveal className={styles.sectionHead}>
          <span className="df-eyebrow">
            Everything between the link and the doorstep
          </span>
          <h2 id="features-title" className={styles.sectionTitle}>
            Built for the parts of dropshipping that eat your week.
          </h2>
          <p className={styles.sectionSub}>
            Four quiet systems that do the repetitive work, so you can spend
            your time on products and customers.
          </p>
        </Reveal>

        <div className={styles.features}>
          {FEATURES.map((feature, i) => {
            const Visual = feature.Visual;
            return (
              <article
                key={feature.id}
                id={`feature-${feature.id}`}
                className={cx(
                  styles.feature,
                  i % 2 === 1 && styles.featureFlip,
                )}
                aria-labelledby={`feature-${feature.id}-title`}
              >
                <Reveal className={styles.featureCopy}>
                  <span className={styles.featureIndex}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3
                    id={`feature-${feature.id}-title`}
                    className={styles.featureTitle}
                  >
                    {feature.title}
                  </h3>
                  <p className={styles.featureBody}>{feature.body}</p>
                  <ul className={styles.featurePoints}>
                    {feature.points.map((point) => (
                      <li key={point} className={styles.featurePoint}>
                        <span
                          className={styles.featurePointIcon}
                          aria-hidden="true"
                        >
                          <Icon name="check" size={12} />
                        </span>
                        {point}
                      </li>
                    ))}
                  </ul>
                </Reveal>
                <Reveal className={styles.featureVisual} delay={0.08} y={40}>
                  <Visual />
                </Reveal>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className={styles.section}
      aria-labelledby="how-title"
    >
      <div className={styles.container}>
        <Reveal className={styles.sectionHead}>
          <span className="df-eyebrow">How it works</span>
          <h2 id="how-title" className={styles.sectionTitle}>
            Three steps from link to live.
          </h2>
          <p className={styles.sectionSub}>
            Most stores publish their first product within ten minutes of
            installing.
          </p>
        </Reveal>
        <ol className={styles.steps}>
          {STEPS.map((step, i) => (
            <Reveal as="li" key={step.title} delay={i * 0.08}>
              <GlassCard padding="lg" interactive className={styles.stepCard}>
                <div className={styles.step}>
                  <div className="df-row df-row--between df-row--nowrap">
                    <span className={styles.stepNumber}>{i + 1}</span>
                    <span className="df-subtle">
                      <Icon name={step.icon} size={20} />
                    </span>
                  </div>
                  <h3 className={styles.stepTitle}>{step.title}</h3>
                  <p className={styles.stepBody}>{step.body}</p>
                </div>
              </GlassCard>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

function LoginSection(props: LandingViewProps) {
  return (
    <section className={styles.loginSection} aria-labelledby="login-title">
      <div className={cx(styles.container, styles.loginGrid)}>
        <Reveal className={cx(styles.sectionHead, styles.loginCopy)}>
          <span className="df-eyebrow">Get started</span>
          <h2 className={styles.sectionTitle}>
            Bring your first product over today.
          </h2>
          <p className={styles.sectionSub}>
            Connect your Shopify store and paste a link. Your import list,
            pricing rules and order flow are ready the moment you sign in.
          </p>
        </Reveal>
        <Reveal delay={0.1}>
          <LoginCard
            id="login"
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
  const year = 2026;
  return (
    <footer className={styles.footer}>
      <div className={cx(styles.container, styles.footerInner)}>
        <div className="df-row" style={{ ["--df-gap" as string]: "12px" }}>
          <Brand asLink={false} />
          <span>© {year} DropFlow. Dropshipping for Shopify, done calmly.</span>
        </div>
        <ul className={styles.footerLinks}>
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a className={styles.footerLink} href={link.href}>
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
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
    if (hasError) scrollToId("login", "input[name='shop']");
  }, [hasError]);

  return (
    <div className={styles.page}>
      <Backdrop variant="hero" />
      <LandingNav showForm={showForm} />
      <main style={{ position: "relative", zIndex: 1 }}>
        <Hero showForm={showForm} />
        <SupplierStrip />
        <Features />
        <HowItWorks />
        <LoginSection
          showForm={showForm}
          errors={errors}
          submitting={submitting}
          defaultShop={defaultShop}
          loginAction={loginAction}
        />
      </main>
      <Footer />
    </div>
  );
}

/** Standalone /auth/login screen: same backdrop and glass card as the landing page. */
export function LoginScreen({
  showForm = true,
  errors,
  submitting = false,
  defaultShop,
}: LoginScreenProps) {
  return (
    <div className={cx(styles.page, styles.authPage)}>
      <Backdrop variant="hero" />
      <header className={styles.nav}>
        <div className={cx(styles.container, styles.navInner)}>
          <Brand />
        </div>
      </header>
      <main className={styles.authMain}>
        <MotionPage className={styles.authStack}>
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
          <Link to="/" className={styles.authBack}>
            <Icon name="chevron-left" size={14} />
            What is DropFlow?
          </Link>
        </MotionPage>
      </main>
      <footer className={styles.footer}>
        <div className={cx(styles.container, styles.footerInner)}>
          <span>© 2026 DropFlow</span>
          <span>Secured by Shopify OAuth</span>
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
