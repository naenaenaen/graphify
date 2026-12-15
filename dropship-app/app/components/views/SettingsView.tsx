import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AnimatedNumber,
  Badge,
  Button,
  GlassCard,
  Icon,
  MotionPage,
  PageHeader,
  Select,
  Skeleton,
  SkeletonText,
  TextField,
  Toggle,
  cx,
  formatDate,
  formatMoney,
  formatRelative,
  gentleSpring,
  snappySpring,
  spring,
  type BadgeTone,
  type IconName,
  type SelectOption,
} from "../ui";
import { compareAtPrice, profit, sellingPrice, type PricingRules } from "../../lib/pricing";
import type { ProductStatusDefault, SettingsData } from "./types";
import { LEGAL_LINKS, SUPPORT_EMAIL, SUPPORT_MAILTO, SUPPORT_RESPONSE_TIME } from "../../config/legal";
import { mockSettings } from "./mocks";
import "../../styles/features/settings.css";

// ---------------------------------------------------------------------------
// Form contract (shared with routes/app.settings.tsx, which validates the
// same way on the server)
// ---------------------------------------------------------------------------

export const SETTINGS_LIMITS = {
  priceMultiplier: { min: 1, max: 20 },
  priceFixedAdd: { min: 0, max: 1000 },
  compareAtMultiplier: { min: 1.01, max: 10 },
  roundToCents: { min: 0, max: 99 },
  vendorMax: 255,
} as const;

/** Raw form fields as submitted (strings, like FormData). */
export interface SettingsFormInput {
  priceMultiplier: string;
  priceFixedAdd: string;
  /** "0" turns compare-at prices off. */
  compareAtMultiplier: string;
  /** "-1" turns rounding off. */
  roundToCents: string;
  defaultProductStatus: string;
  defaultVendor: string;
  shipToCountry: string;
  targetCurrency: string;
}

export type SettingsField = keyof SettingsFormInput;
export type SettingsErrors = Partial<Record<SettingsField, string>>;

export interface SettingsValues {
  priceMultiplier: number;
  priceFixedAdd: number;
  compareAtMultiplier: number;
  roundToCents: number;
  defaultProductStatus: ProductStatusDefault;
  defaultVendor: string;
  shipToCountry: string;
  targetCurrency: string;
}

export type SettingsValidation =
  | { ok: true; values: SettingsValues; errors: SettingsErrors }
  | { ok: false; values: null; errors: SettingsErrors };

const NUMBER = /^\s*-?\d+(\.\d+)?\s*$/;

function num(raw: string): number | null {
  if (!NUMBER.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Validate settings form input. Pure, so it runs on the client and the server. */
export function validateSettingsForm(input: Partial<Record<SettingsField, unknown>>): SettingsValidation {
  const s = (k: SettingsField) => (typeof input[k] === "string" ? (input[k] as string) : "");
  const errors: SettingsErrors = {};
  const L = SETTINGS_LIMITS;

  const multiplier = num(s("priceMultiplier"));
  if (multiplier === null || multiplier < L.priceMultiplier.min || multiplier > L.priceMultiplier.max) {
    errors.priceMultiplier = `Use a multiplier from ${L.priceMultiplier.min} to ${L.priceMultiplier.max}.`;
  }

  const fixed = num(s("priceFixedAdd"));
  if (fixed === null || fixed < L.priceFixedAdd.min || fixed > L.priceFixedAdd.max) {
    errors.priceFixedAdd = `Use an amount from ${L.priceFixedAdd.min} to ${L.priceFixedAdd.max}.`;
  } else if (Math.abs(Math.round(fixed * 100) - fixed * 100) > 1e-6) {
    errors.priceFixedAdd = "Use at most two decimal places.";
  }

  const compareAt = num(s("compareAtMultiplier"));
  if (
    compareAt === null ||
    (compareAt !== 0 && (compareAt < L.compareAtMultiplier.min || compareAt > L.compareAtMultiplier.max))
  ) {
    errors.compareAtMultiplier = `Use a multiplier from ${L.compareAtMultiplier.min} to ${L.compareAtMultiplier.max}, or turn compare-at prices off.`;
  }

  const ending = num(s("roundToCents"));
  if (ending === null || !Number.isInteger(ending) || ending < -1 || ending > L.roundToCents.max) {
    errors.roundToCents = "Use a whole number of cents from 0 to 99.";
  }

  const status = s("defaultProductStatus");
  if (status !== "DRAFT" && status !== "ACTIVE") errors.defaultProductStatus = "Choose Draft or Active.";

  const vendor = s("defaultVendor").trim();
  if (vendor.length > L.vendorMax) errors.defaultVendor = `Keep the vendor under ${L.vendorMax} characters.`;
  // eslint-disable-next-line no-control-regex
  else if (/[\u0000-\u001f\u007f<>]/.test(vendor)) errors.defaultVendor = "Remove angle brackets and control characters.";

  const country = s("shipToCountry").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) errors.shipToCountry = "Use a two-letter country code, such as US.";

  const currency = s("targetCurrency").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) errors.targetCurrency = "Use a three-letter currency code, such as USD.";

  if (Object.keys(errors).length > 0) return { ok: false, values: null, errors };
  return {
    ok: true,
    errors,
    values: {
      priceMultiplier: multiplier as number,
      priceFixedAdd: Math.round((fixed as number) * 100) / 100,
      compareAtMultiplier: compareAt as number,
      roundToCents: ending as number,
      defaultProductStatus: status as ProductStatusDefault,
      defaultVendor: vendor,
      shipToCountry: country,
      targetCurrency: currency,
    },
  };
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export type SettingsIntent = "pricing" | "regenerateToken" | "disconnectAliexpress";

export interface SettingsNotice {
  tone: "success" | "critical" | "warning";
  title: string;
  body?: string;
}

export interface SettingsViewProps {
  settings: SettingsData;
  /** ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET are set on the server. */
  aliexpressConfigured: boolean;
  /** Public app URL the browser extension talks to. */
  appUrl: string;
  /** Intent currently being submitted. */
  pending?: SettingsIntent | null;
  /** Field errors from the last save (server-side validation). */
  errors?: SettingsErrors;
  /** Banner, e.g. after returning from AliExpress. */
  notice?: SettingsNotice | null;
  onDismissNotice?: () => void;
  onSave?: (input: SettingsFormInput) => void;
  onRegenerateToken?: () => void;
  onDisconnectAliexpress?: () => void;
  /** Called after something was copied, e.g. to show a toast. */
  onCopied?: (what: string) => void;
  /** Reference time for relative dates (tests and previews). */
  now?: Date;
}

// ---------------------------------------------------------------------------
// Static options
// ---------------------------------------------------------------------------

const COUNTRIES: Array<[string, string]> = [
  ["US", "United States"],
  ["CA", "Canada"],
  ["GB", "United Kingdom"],
  ["IE", "Ireland"],
  ["AU", "Australia"],
  ["NZ", "New Zealand"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["ES", "Spain"],
  ["IT", "Italy"],
  ["NL", "Netherlands"],
  ["BE", "Belgium"],
  ["AT", "Austria"],
  ["CH", "Switzerland"],
  ["SE", "Sweden"],
  ["NO", "Norway"],
  ["DK", "Denmark"],
  ["FI", "Finland"],
  ["PL", "Poland"],
  ["PT", "Portugal"],
  ["JP", "Japan"],
  ["KR", "South Korea"],
  ["SG", "Singapore"],
  ["AE", "United Arab Emirates"],
  ["SA", "Saudi Arabia"],
  ["IL", "Israel"],
  ["BR", "Brazil"],
  ["MX", "Mexico"],
];

const CURRENCIES: Array<[string, string]> = [
  ["USD", "US dollar"],
  ["EUR", "Euro"],
  ["GBP", "British pound"],
  ["CAD", "Canadian dollar"],
  ["AUD", "Australian dollar"],
  ["NZD", "New Zealand dollar"],
  ["JPY", "Japanese yen"],
  ["CHF", "Swiss franc"],
  ["SEK", "Swedish krona"],
  ["NOK", "Norwegian krone"],
  ["DKK", "Danish krone"],
  ["PLN", "Polish zloty"],
  ["SGD", "Singapore dollar"],
  ["AED", "UAE dirham"],
  ["SAR", "Saudi riyal"],
  ["ILS", "Israeli shekel"],
  ["KRW", "South Korean won"],
  ["BRL", "Brazilian real"],
  ["MXN", "Mexican peso"],
];

function withCurrent(list: Array<[string, string]>, current: string): SelectOption[] {
  const opts = list.map(([value, name]) => ({ value, label: `${name} (${value})` }));
  if (current && !list.some(([v]) => v === current)) opts.unshift({ value: current, label: current });
  return opts;
}

const STATUS_OPTIONS: SelectOption[] = [
  { value: "DRAFT", label: "Draft: review in Shopify before selling" },
  { value: "ACTIVE", label: "Active: publish as soon as it's pushed" },
];

const QUICK_COSTS = [4.2, 12.4, 28];

const SECTIONS: Array<{ id: string; label: string; icon: IconName }> = [
  { id: "pricing", label: "Pricing rules", icon: "tag" },
  { id: "defaults", label: "Store defaults", icon: "store" },
  { id: "aliexpress", label: "AliExpress", icon: "link" },
  { id: "extension", label: "Browser extension", icon: "key" },
];

// ---------------------------------------------------------------------------
// Form state helpers
// ---------------------------------------------------------------------------

interface Draft {
  priceMultiplier: string;
  priceFixedAdd: string;
  compareAtOn: boolean;
  compareAtMultiplier: string;
  roundOn: boolean;
  roundToCents: string;
  defaultProductStatus: string;
  defaultVendor: string;
  shipToCountry: string;
  targetCurrency: string;
}

function trimNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function draftFrom(s: SettingsData): Draft {
  const p = s.pricing;
  return {
    priceMultiplier: trimNumber(p.priceMultiplier),
    priceFixedAdd: p.priceFixedAdd ? p.priceFixedAdd.toFixed(2) : "0",
    compareAtOn: p.compareAtMultiplier > 1,
    compareAtMultiplier: p.compareAtMultiplier > 1 ? trimNumber(p.compareAtMultiplier) : "1.3",
    roundOn: p.roundToCents >= 0,
    roundToCents: p.roundToCents >= 0 ? String(p.roundToCents).padStart(2, "0") : "99",
    defaultProductStatus: s.defaultProductStatus,
    defaultVendor: s.defaultVendor,
    shipToCountry: s.shipToCountry,
    targetCurrency: s.targetCurrency,
  };
}

function inputFrom(d: Draft): SettingsFormInput {
  return {
    priceMultiplier: d.priceMultiplier.trim(),
    priceFixedAdd: d.priceFixedAdd.trim() || "0",
    compareAtMultiplier: d.compareAtOn ? d.compareAtMultiplier.trim() : "0",
    roundToCents: d.roundOn ? (d.roundToCents.trim() ? String(Number(d.roundToCents.trim())) : "") : "-1",
    defaultProductStatus: d.defaultProductStatus,
    defaultVendor: d.defaultVendor,
    shipToCountry: d.shipToCountry,
    targetCurrency: d.targetCurrency,
  };
}

function sameInput(a: SettingsFormInput, b: SettingsFormInput) {
  return (Object.keys(a) as SettingsField[]).every((k) => {
    const na = num(a[k]);
    const nb = num(b[k]);
    return na !== null && nb !== null ? na === nb : a[k].trim() === b[k].trim();
  });
}

function maskToken(token: string) {
  if (token.length <= 10) return "•".repeat(token.length);
  return `${token.slice(0, 4)}${"•".repeat(18)}${token.slice(-4)}`;
}

function useCopy(onCopied?: (what: string) => void) {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const copy = useCallback(
    async (key: string, text: string, what: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const el = document.createElement("textarea");
          el.value = text;
          el.setAttribute("readonly", "");
          el.style.position = "fixed";
          el.style.opacity = "0";
          document.body.appendChild(el);
          el.select();
          document.execCommand("copy");
          el.remove();
        }
        setCopied(key);
        onCopied?.(what);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(null), 1800);
      } catch {
        setCopied(null);
      }
    },
    [onCopied],
  );
  return { copied, copy };
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function SettingsView({
  settings,
  aliexpressConfigured,
  appUrl,
  pending = null,
  errors: serverErrors,
  notice,
  onDismissNotice,
  onSave,
  onRegenerateToken,
  onDisconnectAliexpress,
  onCopied,
  now,
}: SettingsViewProps) {
  const reduced = useReducedMotion() ?? false;
  // Keyed on the saved values, so unrelated revalidations (a new extension
  // token, a disconnect) don't throw away edits in progress.
  const baselineKey = JSON.stringify(draftFrom(settings));
  const baseline = useMemo(() => JSON.parse(baselineKey) as Draft, [baselineKey]);
  const [draft, setDraft] = useState<Draft>(baseline);
  const [touched, setTouched] = useState<Partial<Record<SettingsField, boolean>>>({});
  const [attempted, setAttempted] = useState(false);

  // A saved (revalidated) settings object becomes the new baseline.
  useEffect(() => {
    setDraft(baseline);
    setTouched({});
    setAttempted(false);
  }, [baseline]);

  const input = useMemo(() => inputFrom(draft), [draft]);
  const savedInput = useMemo(() => inputFrom(baseline), [baseline]);
  const dirty = !sameInput(input, savedInput);
  const validation = useMemo(() => validateSettingsForm(input), [input]);

  const fieldError = (k: SettingsField): string | undefined => {
    if (serverErrors?.[k] && !touched[k]) return serverErrors[k];
    if (!attempted && !touched[k]) return undefined;
    return validation.errors[k];
  };

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    const field = (
      key === "compareAtOn" ? "compareAtMultiplier" : key === "roundOn" ? "roundToCents" : key
    ) as SettingsField;
    setTouched((t) => (t[field] ? t : { ...t, [field]: true }));
  };

  const saving = pending === "pricing";
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setAttempted(true);
    if (!dirty || saving || !validation.ok) return;
    onSave?.(input);
  };
  const discard = () => {
    setDraft(baseline);
    setTouched({});
    setAttempted(false);
  };

  // Cmd/Ctrl+S saves while there are changes.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    if (!dirty) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty]);

  // Rules used by the live preview: the draft when valid, else what's saved.
  const previewRules: PricingRules = validation.ok
    ? {
        priceMultiplier: validation.values.priceMultiplier,
        priceFixedAdd: validation.values.priceFixedAdd,
        compareAtMultiplier: validation.values.compareAtMultiplier,
        roundToCents: validation.values.roundToCents,
      }
    : settings.pricing;

  const currency = /^[A-Z]{3}$/.test(draft.targetCurrency) ? draft.targetCurrency : settings.targetCurrency;
  const { copied, copy } = useCopy(onCopied);
  const reference = now ?? new Date();

  return (
    <MotionPage className="df-settings">
      <PageHeader
        eyebrow="Settings"
        title="Make DropFlow yours"
        subtitle={
          <>
            Pricing, store defaults and supplier connections for{" "}
            <span className="df-settings__shop">{settings.shop}</span>.
          </>
        }
        actions={
          <span className="df-settings__saved df-muted" title={formatDate(settings.updatedAt, { time: true })}>
            <Icon name="clock" size={14} />
            Saved {formatRelative(settings.updatedAt, reference)}
          </span>
        }
      />

      <AnimatePresence initial={false}>
        {notice ? (
          <motion.div
            key={notice.title}
            className="df-settings__notice-wrap"
            initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: -6 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: -6 }}
            transition={gentleSpring}
          >
            <div className={cx("df-settings__notice", `df-settings__notice--${notice.tone}`)} role="status">
              <span className="df-settings__notice-icon">
                <Icon name={notice.tone === "success" ? "check" : "alert"} size={16} />
              </span>
              <div className="df-settings__notice-text">
                <strong>{notice.title}</strong>
                {notice.body ? <span>{notice.body}</span> : null}
              </div>
              {onDismissNotice ? (
                <Button variant="ghost" size="sm" icon="x" aria-label="Dismiss" onClick={onDismissNotice} />
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="df-settings__layout">
        <SectionNav />

        <form className="df-settings__sections" onSubmit={submit} noValidate>
          {/* Pricing ------------------------------------------------------- */}
          <Section
            id="pricing"
            title="Pricing rules"
            description="Applied to every imported variant. Change them any time; products you've already pushed keep their prices."
          >
            <GlassCard padding="lg" className="df-settings__card">
              <div className="df-settings__pricing">
                <div className="df-stack" style={{ ["--df-gap" as string]: "20px" }}>
                  <div className="df-grid df-grid--2">
                    <TextField
                      label="Markup multiplier"
                      name="priceMultiplier"
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft.priceMultiplier}
                      onChange={(e) => set("priceMultiplier", e.currentTarget.value)}
                      suffix="×"
                      hint="Supplier cost times this."
                      error={fieldError("priceMultiplier")}
                    />
                    <TextField
                      label="Fixed amount added"
                      name="priceFixedAdd"
                      inputMode="decimal"
                      autoComplete="off"
                      value={draft.priceFixedAdd}
                      onChange={(e) => set("priceFixedAdd", e.currentTarget.value)}
                      prefix={currency}
                      hint="Covers fees or shipping."
                      error={fieldError("priceFixedAdd")}
                    />
                  </div>

                  <hr className="df-divider" />

                  <div className="df-settings__option">
                    <Toggle
                      label="Round prices to a fixed ending"
                      name="roundOn"
                      checked={draft.roundOn}
                      onChange={(on) => set("roundOn", on)}
                      hint="Prices only ever round up, so margins never shrink."
                    />
                    <Reveal open={draft.roundOn}>
                      <div className="df-settings__endings">
                        {["99", "95", "90", "00"].map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={cx(
                              "df-settings__chip",
                              Number(draft.roundToCents) === Number(c) && "df-settings__chip--on",
                            )}
                            aria-pressed={Number(draft.roundToCents) === Number(c)}
                            onClick={() => set("roundToCents", c)}
                          >
                            .{c}
                          </button>
                        ))}
                        <TextField
                          label="Custom ending"
                          labelHidden
                          name="roundToCents"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={2}
                          value={draft.roundToCents}
                          onChange={(e) => set("roundToCents", e.currentTarget.value.replace(/[^\d]/g, ""))}
                          prefix="."
                          className="df-settings__ending-field"
                          error={fieldError("roundToCents")}
                        />
                      </div>
                    </Reveal>
                  </div>

                  <div className="df-settings__option">
                    <Toggle
                      label="Show a compare-at price"
                      name="compareAtOn"
                      checked={draft.compareAtOn}
                      onChange={(on) => set("compareAtOn", on)}
                      hint="Displays a struck-through original price next to yours."
                    />
                    <Reveal open={draft.compareAtOn}>
                      <TextField
                        label="Compare-at multiplier"
                        name="compareAtMultiplier"
                        inputMode="decimal"
                        autoComplete="off"
                        value={draft.compareAtMultiplier}
                        onChange={(e) => set("compareAtMultiplier", e.currentTarget.value)}
                        suffix="× price"
                        hint="1.3 shows $25.99 as $33.99."
                        error={fieldError("compareAtMultiplier")}
                        className="df-settings__narrow"
                      />
                    </Reveal>
                  </div>
                </div>

                <PricingPreview rules={previewRules} currency={currency} draftValid={validation.ok} />
              </div>
            </GlassCard>
          </Section>

          {/* Store defaults ------------------------------------------------ */}
          <Section
            id="defaults"
            title="Store defaults"
            description="How new products land in Shopify, and where supplier prices and shipping are quoted for."
          >
            <GlassCard padding="lg" className="df-settings__card">
              <div className="df-grid df-grid--2" style={{ ["--df-gap" as string]: "20px" }}>
                <Select
                  label="Status for pushed products"
                  name="defaultProductStatus"
                  options={STATUS_OPTIONS}
                  value={draft.defaultProductStatus}
                  onChange={(e) => set("defaultProductStatus", e.currentTarget.value)}
                  error={fieldError("defaultProductStatus")}
                />
                <TextField
                  label="Default vendor"
                  name="defaultVendor"
                  autoComplete="organization"
                  maxLength={SETTINGS_LIMITS.vendorMax}
                  placeholder="Your brand name"
                  value={draft.defaultVendor}
                  onChange={(e) => set("defaultVendor", e.currentTarget.value)}
                  hint="Leave empty to keep the supplier's store name."
                  error={fieldError("defaultVendor")}
                />
                <Select
                  label="Ship-to country"
                  name="shipToCountry"
                  options={withCurrent(COUNTRIES, draft.shipToCountry)}
                  value={draft.shipToCountry}
                  onChange={(e) => set("shipToCountry", e.currentTarget.value)}
                  hint="Supplier stock and shipping are checked for this country."
                  error={fieldError("shipToCountry")}
                />
                <Select
                  label="Store currency"
                  name="targetCurrency"
                  options={withCurrent(CURRENCIES, draft.targetCurrency)}
                  value={draft.targetCurrency}
                  onChange={(e) => set("targetCurrency", e.currentTarget.value)}
                  hint="Supplier prices are requested in this currency."
                  error={fieldError("targetCurrency")}
                />
              </div>
            </GlassCard>
          </Section>

          {/* AliExpress ---------------------------------------------------- */}
          <Section
            id="aliexpress"
            title="AliExpress"
            description="Connect your AliExpress buyer account to import with full variant data and place supplier orders automatically."
          >
            <AliexpressCard
              connection={settings.aliexpress}
              configured={aliexpressConfigured}
              disconnecting={pending === "disconnectAliexpress"}
              onDisconnect={onDisconnectAliexpress}
              now={reference}
            />
          </Section>

          {/* Extension ----------------------------------------------------- */}
          <Section
            id="extension"
            title="Browser extension"
            description="Send products to DropFlow from any AliExpress, Alibaba or Temu page in Chrome or Edge."
          >
            <ExtensionCard
              token={settings.extensionToken}
              appUrl={appUrl}
              regenerating={pending === "regenerateToken"}
              onRegenerate={onRegenerateToken}
              copied={copied}
              copy={copy}
            />
          </Section>
        </form>
      </div>

      <SettingsFooter />

      <SaveBar
        visible={dirty || saving}
        saving={saving}
        invalid={attempted && !validation.ok}
        onSave={() => submit()}
        onDiscard={discard}
      />
    </MotionPage>
  );
}

export default SettingsView;

/** Help and legal links. Opened in a new tab: they are public pages outside Shopify admin. */
function SettingsFooter() {
  return (
    <footer className="df-settings__footer" aria-label="Help and legal">
      <a className="df-link df-settings__footer-support" href={SUPPORT_MAILTO} target="_blank" rel="noopener noreferrer">
        <Icon name="info" size={14} />
        Contact support
      </a>
      <span className="df-settings__footer-email">
        {SUPPORT_EMAIL} · we reply {SUPPORT_RESPONSE_TIME}
      </span>
      <ul className="df-settings__footer-links">
        {LEGAL_LINKS.map((link) => (
          <li key={link.href}>
            <a className="df-link" href={link.href} target="_blank" rel="noopener noreferrer">
              {link.longLabel}
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="df-settings__section" aria-labelledby={`settings-${id}-title`}>
      <div className="df-settings__section-intro">
        <h2 id={`settings-${id}-title`} className="df-h4">
          {title}
        </h2>
        <p className="df-muted">{description}</p>
      </div>
      <div className="df-settings__section-body">{children}</div>
    </section>
  );
}

function SectionNav() {
  const [active, setActive] = useState(SECTIONS[0].id);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const els = SECTIONS.map((s) => document.getElementById(`settings-${s.id}`)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    const visible = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id.replace("settings-", ""), e.intersectionRatio);
        let best = active;
        let bestRatio = 0;
        for (const s of SECTIONS) {
          const r = visible.get(s.id) ?? 0;
          if (r > bestRatio + 0.01) {
            best = s.id;
            bestRatio = r;
          }
        }
        if (bestRatio > 0) setActive(best);
      },
      { rootMargin: "-15% 0px -45% 0px", threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
    // Observe once; `active` is only a starting point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <nav className="df-settings__nav" aria-label="Settings sections">
      <ul>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a
              href={`#settings-${s.id}`}
              className={cx("df-settings__nav-link", active === s.id && "df-settings__nav-link--on")}
              aria-current={active === s.id ? "true" : undefined}
              onClick={(e) => {
                const el = document.getElementById(`settings-${s.id}`);
                if (!el) return;
                e.preventDefault();
                setActive(s.id);
                el.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              {active === s.id ? (
                <motion.span layoutId="df-settings-nav-pill" className="df-settings__nav-pill" transition={snappySpring} />
              ) : null}
              <Icon name={s.icon} size={15} />
              <span>{s.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Height-animated disclosure for a toggle's dependent fields. */
function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="reveal"
          className="df-settings__reveal"
          initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
          transition={spring}
        >
          <div className="df-settings__reveal-inner">{children}</div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function PricingPreview({
  rules,
  currency,
  draftValid,
}: {
  rules: PricingRules;
  currency: string;
  draftValid: boolean;
}) {
  const reduced = useReducedMotion() ?? false;
  const [costText, setCostText] = useState("12.40");
  const parsed = num(costText.replace(",", "."));
  const cost = parsed !== null && parsed > 0 && parsed < 1_000_000 ? parsed : 0;

  const price = sellingPrice(cost, rules);
  const compareAt = price > 0 ? compareAtPrice(price, rules) : null;
  const gain = price > 0 ? profit({ price, cost }) : 0;
  const margin = price > 0 ? gain / price : 0;
  const costShare = price > 0 ? Math.min(1, cost / price) : 0;
  const raw = cost * rules.priceMultiplier + rules.priceFixedAdd;

  return (
    <aside className="df-settings__preview" aria-label="Live price preview">
      <div className="df-row df-row--between df-row--nowrap">
        <span className="df-eyebrow">Live preview</span>
        <AnimatePresence initial={false}>
          {!draftValid ? (
            <motion.span key="saved-rules" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Badge tone="warning">Using saved rules</Badge>
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>

      <TextField
        label="Supplier cost"
        name="previewCost"
        inputMode="decimal"
        autoComplete="off"
        prefix={currency}
        value={costText}
        onChange={(e) => setCostText(e.currentTarget.value)}
        onKeyDown={(e) => {
          // Enter here shouldn't submit the settings form.
          if (e.key === "Enter") e.preventDefault();
        }}
      />
      <div className="df-settings__quick" role="group" aria-label="Example costs">
        {QUICK_COSTS.map((c) => (
          <button
            key={c}
            type="button"
            className={cx("df-settings__chip", "df-settings__chip--sm", cost === c && "df-settings__chip--on")}
            onClick={() => setCostText(c.toFixed(2))}
          >
            {formatMoney(c, currency)}
          </button>
        ))}
      </div>

      {cost > 0 ? (
        <div className="df-settings__result">
          <div className="df-settings__price">
            <span className="df-subtle">Selling price</span>
            <div className="df-row df-row--nowrap" style={{ ["--df-gap" as string]: "10px", alignItems: "baseline" }}>
              <AnimatedNumber value={price} format="currency" currency={currency} decimals={2} className="df-settings__price-value" />
              <AnimatePresence initial={false}>
                {compareAt ? (
                  <motion.s
                    key="compare"
                    className="df-settings__compare df-num"
                    initial={{ opacity: 0, x: -4 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -4 }}
                    transition={spring}
                  >
                    {formatMoney(compareAt, currency)}
                  </motion.s>
                ) : null}
              </AnimatePresence>
            </div>
            <span className="df-settings__math df-num">
              {formatMoney(cost, currency)} × {rules.priceMultiplier}
              {rules.priceFixedAdd ? ` + ${formatMoney(rules.priceFixedAdd, currency)}` : ""} ={" "}
              {formatMoney(raw, currency)}
              {rules.roundToCents >= 0 && Math.abs(price - raw) >= 0.005 ? `, rounded up` : ""}
            </span>
          </div>

          <div className="df-settings__bar" aria-hidden>
            <motion.span
              className="df-settings__bar-cost"
              initial={false}
              animate={{ width: `${costShare * 100}%` }}
              transition={reduced ? { duration: 0 } : gentleSpring}
            />
            <motion.span
              className="df-settings__bar-profit"
              initial={false}
              animate={{ width: `${(1 - costShare) * 100}%` }}
              transition={reduced ? { duration: 0 } : gentleSpring}
            />
          </div>

          <dl className="df-settings__figures">
            <div>
              <dt>
                <i className="df-settings__key df-settings__key--cost" /> Cost
              </dt>
              <dd className="df-num">{formatMoney(cost, currency)}</dd>
            </div>
            <div>
              <dt>
                <i className="df-settings__key df-settings__key--profit" /> Profit
              </dt>
              <dd className="df-num">
                <AnimatedNumber value={gain} format="currency" currency={currency} decimals={2} />
              </dd>
            </div>
            <div>
              <dt>Margin</dt>
              <dd className="df-num">
                <AnimatedNumber value={margin} format="percent" decimals={1} />
              </dd>
            </div>
            <div>
              <dt>Compare-at</dt>
              <dd className="df-num">{compareAt ? formatMoney(compareAt, currency) : <span className="df-subtle">Off</span>}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="df-settings__result df-settings__result--empty">
          <Icon name="tag" size={20} />
          <p className="df-muted">Enter a supplier cost to see the price, profit and margin your rules produce.</p>
        </div>
      )}
    </aside>
  );
}

function connectionState(
  configured: boolean,
  c: SettingsData["aliexpress"],
  now: Date,
): { tone: BadgeTone; label: string; expiresSoon: boolean; expired: boolean } {
  if (!configured) return { tone: "neutral", label: "Unavailable", expiresSoon: false, expired: false };
  if (!c.connected) return { tone: "neutral", label: "Not connected", expiresSoon: false, expired: false };
  const t = c.expiresAt ? new Date(c.expiresAt).getTime() : null;
  if (t !== null && t < now.getTime()) return { tone: "critical", label: "Expired", expiresSoon: false, expired: true };
  if (t !== null && t - now.getTime() < 3 * 86_400_000)
    return { tone: "warning", label: "Expires soon", expiresSoon: true, expired: false };
  return { tone: "success", label: "Connected", expiresSoon: false, expired: false };
}

function AliexpressCard({
  connection,
  configured,
  disconnecting,
  onDisconnect,
  now,
}: {
  connection: SettingsData["aliexpress"];
  configured: boolean;
  disconnecting: boolean;
  onDisconnect?: () => void;
  now: Date;
}) {
  const [confirming, setConfirming] = useState(false);
  const state = connectionState(configured, connection, now);
  useEffect(() => {
    if (!connection.connected) setConfirming(false);
  }, [connection.connected]);

  return (
    <GlassCard padding="lg" className="df-settings__card">
      <div className="df-settings__connection">
        <div className={cx("df-settings__supplier-mark", connection.connected && configured && "df-settings__supplier-mark--live")}>
          <span>AE</span>
        </div>
        <div className="df-settings__connection-text">
          <div className="df-row" style={{ ["--df-gap" as string]: "8px" }}>
            <h3 className="df-card__title">AliExpress Dropshipping</h3>
            <Badge tone={state.tone} dot>
              {state.label}
            </Badge>
          </div>
          {connection.connected && configured ? (
            <p className="df-muted">
              Signed in as <strong className="df-settings__account">{connection.account ?? "your AliExpress account"}</strong>
              {connection.expiresAt ? (
                <>
                  {" · "}
                  {state.expired ? "access expired " : "access renews before "}
                  <time dateTime={connection.expiresAt} title={formatDate(connection.expiresAt, { time: true })}>
                    {state.expired ? formatRelative(connection.expiresAt, now) : formatDate(connection.expiresAt)}
                  </time>
                </>
              ) : null}
            </p>
          ) : (
            <p className="df-muted">
              Without a connection DropFlow reads public product pages, and you place supplier orders yourself.
            </p>
          )}
        </div>
        <div className="df-settings__connection-actions">
          {!configured ? null : connection.connected ? (
            <>
              {state.expired || state.expiresSoon ? (
                <Button href={connection.connectUrl} variant="primary" size="sm" icon="refresh">
                  Reconnect
                </Button>
              ) : null}
              {!confirming ? (
                <Button variant="secondary" size="sm" onClick={() => setConfirming(true)} disabled={disconnecting}>
                  Disconnect
                </Button>
              ) : null}
            </>
          ) : (
            <Button href={connection.connectUrl} variant="primary" icon="link" iconEnd="external">
              Connect AliExpress
            </Button>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {confirming && connection.connected ? (
          <Confirm
            key="confirm-disconnect"
            tone="critical"
            title="Disconnect AliExpress?"
            body="Automatic supplier orders and full-variant imports stop until you connect again. Products you've imported stay as they are."
            confirmLabel="Disconnect"
            loading={disconnecting}
            onCancel={() => setConfirming(false)}
            onConfirm={() => onDisconnect?.()}
          />
        ) : null}
      </AnimatePresence>

      {!configured ? (
        <div className="df-settings__callout df-settings__callout--warning">
          <Icon name="info" size={16} />
          <div>
            <strong>API keys aren't set on the server.</strong>
            <span>
              Add <code className="df-kbd">ALIEXPRESS_APP_KEY</code> and <code className="df-kbd">ALIEXPRESS_APP_SECRET</code>{" "}
              from your AliExpress Open Platform app (Dropshipping API group), then restart DropFlow.
            </span>
          </div>
        </div>
      ) : (
        <ul className="df-settings__benefits">
          {[
            ["box", "Every variant, image and stock level from the official API"],
            ["truck", "Supplier orders placed for you, with tracking synced back"],
            ["refresh", "Prices and stock re-checked on every sync"],
          ].map(([icon, text]) => (
            <li key={text}>
              <Icon name={icon as IconName} size={15} />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

function ExtensionCard({
  token,
  appUrl,
  regenerating,
  onRegenerate,
  copied,
  copy,
}: {
  token: string;
  appUrl: string;
  regenerating: boolean;
  onRegenerate?: () => void;
  copied: string | null;
  copy: (key: string, text: string, what: string) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [revealed, setRevealed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const previous = useRef(token);

  // A fresh token: close the confirm and show it, since it must be re-entered.
  useEffect(() => {
    if (previous.current !== token) {
      previous.current = token;
      setConfirming(false);
      setRevealed(true);
    }
  }, [token]);

  const shown = revealed ? token : maskToken(token);

  return (
    <GlassCard padding="lg" className="df-settings__card">
      <div className="df-stack" style={{ ["--df-gap" as string]: "20px" }}>
        <div className="df-settings__secret">
          <span className="df-field__label">App URL</span>
          <div className="df-settings__secret-row">
            <code className="df-settings__secret-value df-truncate">{appUrl || "Set SHOPIFY_APP_URL on the server"}</code>
            <CopyButton
              done={copied === "url"}
              disabled={!appUrl}
              label="Copy app URL"
              onClick={() => copy("url", appUrl, "App URL")}
            />
          </div>
        </div>

        <div className="df-settings__secret">
          <span className="df-field__label" id="df-extension-token-label">
            Access token
          </span>
          <div className="df-settings__secret-row">
            <code
              className="df-settings__secret-value df-settings__secret-value--token"
              aria-labelledby="df-extension-token-label"
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={`${revealed}-${token}`}
                  className="df-truncate"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, filter: "blur(4px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, filter: "blur(4px)" }}
                  transition={{ duration: 0.18 }}
                >
                  {shown}
                </motion.span>
              </AnimatePresence>
            </code>
            <Button
              variant="ghost"
              size="sm"
              icon="eye"
              aria-pressed={revealed}
              aria-label={revealed ? "Hide token" : "Show token"}
              onClick={() => setRevealed((r) => !r)}
            >
              {revealed ? "Hide" : "Show"}
            </Button>
            <CopyButton done={copied === "token"} label="Copy token" onClick={() => copy("token", token, "Token")} />
          </div>
          <span className="df-field__hint">
            Anyone with this token can add products to your import list. Keep it private.
          </span>
        </div>

        <AnimatePresence initial={false} mode="wait">
          {confirming ? (
            <Confirm
              key="confirm-regenerate"
              tone="warning"
              title="Regenerate the token?"
              body="The current token stops working right away. Paste the new one into the extension on every browser you use."
              confirmLabel="Regenerate"
              loading={regenerating}
              onCancel={() => setConfirming(false)}
              onConfirm={() => onRegenerate?.()}
            />
          ) : (
            <motion.div
              key="regen"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <Button variant="secondary" size="sm" icon="refresh" onClick={() => setConfirming(true)}>
                Regenerate token
              </Button>
            </motion.div>
          )}
        </AnimatePresence>

        <hr className="df-divider" />

        <div>
          <h3 className="df-settings__steps-title">Set up in three steps</h3>
          <ol className="df-settings__steps">
            <li>
              <span className="df-settings__step-n">1</span>
              <div>
                <strong>Install DropFlow Importer</strong>
                <span className="df-muted">Add the extension to Chrome or Microsoft Edge and pin it to the toolbar.</span>
              </div>
            </li>
            <li>
              <span className="df-settings__step-n">2</span>
              <div>
                <strong>Paste your app URL and token</strong>
                <span className="df-muted">Open the extension, choose Connect store, and paste both values from above.</span>
              </div>
            </li>
            <li>
              <span className="df-settings__step-n">3</span>
              <div>
                <strong>Click Import to DropFlow on a product page</strong>
                <span className="df-muted">
                  On any AliExpress, Alibaba or Temu product, click the <b>Import to DropFlow</b> button. The product
                  lands in your Import list, ready to edit and push to Shopify.
                </span>
              </div>
            </li>
          </ol>
        </div>
      </div>
    </GlassCard>
  );
}

function CopyButton({
  done,
  label,
  onClick,
  disabled,
}: {
  done: boolean;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      icon={
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={done ? "done" : "copy"}
            className="df-settings__copy-icon"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={snappySpring}
          >
            <Icon name={done ? "check" : "copy"} size={15} />
          </motion.span>
        </AnimatePresence>
      }
    >
      {done ? "Copied" : "Copy"}
    </Button>
  );
}

function Confirm({
  tone,
  title,
  body,
  confirmLabel,
  loading,
  onCancel,
  onConfirm,
}: {
  tone: "warning" | "critical";
  title: string;
  body: string;
  confirmLabel: string;
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    confirmRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <motion.div
      className="df-settings__confirm-wrap"
      initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
      transition={spring}
    >
      {/* Escape cancels the inline confirm; its buttons remain the interactive controls. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        className={cx("df-settings__confirm", `df-settings__confirm--${tone}`)}
        role="alertdialog"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      >
        <div className="df-settings__confirm-text">
          <strong>{title}</strong>
          <span>{body}</span>
        </div>
        <div className="df-row df-row--end df-row--nowrap" style={{ ["--df-gap" as string]: "8px" }}>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            ref={confirmRef}
            variant={tone === "critical" ? "danger" : "primary"}
            size="sm"
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

function SaveBar({
  visible,
  saving,
  invalid,
  onSave,
  onDiscard,
}: {
  visible: boolean;
  saving: boolean;
  invalid: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const [mac, setMac] = useState(true);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);
  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          key="savebar"
          className="df-settings__savebar"
          role="region"
          aria-label="Unsaved changes"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.96 }}
          transition={gentleSpring}
        >
          <span className={cx("df-settings__savebar-dot", invalid && "df-settings__savebar-dot--invalid")} />
          <span className="df-settings__savebar-text">
            {invalid ? "Fix the highlighted fields to save" : saving ? "Saving changes" : "Unsaved changes"}
          </span>
          <span className="df-settings__savebar-kbd df-subtle" aria-hidden>
            <kbd className="df-kbd">{mac ? "⌘" : "Ctrl"}</kbd>
            <kbd className="df-kbd">S</kbd>
          </span>
          <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
            Discard
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={onSave} icon="check">
            Save
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// Loading state
// ---------------------------------------------------------------------------

export function SettingsViewSkeleton() {
  return (
    <div className="df-page df-settings" aria-busy="true" aria-label="Loading settings">
      <div className="df-stack" style={{ ["--df-gap" as string]: "10px" }}>
        <Skeleton width={70} height={12} />
        <Skeleton width="38%" height={34} radius={10} />
        <Skeleton width="52%" height={16} />
      </div>
      <div className="df-settings__layout">
        <div className="df-settings__nav">
          <div className="df-stack" style={{ ["--df-gap" as string]: "8px" }}>
            {SECTIONS.map((s) => (
              <Skeleton key={s.id} height={34} radius={10} />
            ))}
          </div>
        </div>
        <div className="df-settings__sections">
          {[0, 1].map((i) => (
            <div key={i} className="df-settings__section">
              <div className="df-settings__section-intro">
                <Skeleton width="60%" height={18} />
                <SkeletonText lines={3} />
              </div>
              <GlassCard padding="lg">
                <div className="df-grid df-grid--2">
                  {Array.from({ length: 4 }, (_, j) => (
                    <div key={j} className="df-stack" style={{ ["--df-gap" as string]: "8px" }}>
                      <Skeleton width="40%" height={12} />
                      <Skeleton height={40} radius={10} />
                    </div>
                  ))}
                </div>
              </GlassCard>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export const previewProps: SettingsViewProps = {
  settings: mockSettings,
  aliexpressConfigured: true,
  appUrl: "https://dropflow.app",
  pending: null,
  notice: {
    tone: "success",
    title: "AliExpress is connected",
    body: "New imports use the official API, and orders can be placed with your supplier automatically.",
  },
  now: new Date("2026-12-14T15:00:00.000Z"),
};
