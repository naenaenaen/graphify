// AI copywriter panel for the product editor.
//
// Asks /app/api/ai for a rewrite or translation of the current (possibly
// unsaved) title and description, then shows an animated before/after diff.
// Nothing is saved here: the editor receives the patch through onApply.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Button, GlassCard, Icon, Select, TextField } from "../ui";
import type { AiActionResult } from "../../routes/app.api.ai";
import aiCopywriterStyles from "../../styles/features/ai-copywriter.css?url";

/** Add to the editor route's `links` export: `...aiRewritePanelLinks()`. */
export function aiRewritePanelLinks() {
  return [{ rel: "stylesheet", href: aiCopywriterStyles }];
}

export type AiTone = "premium" | "playful" | "minimal" | "technical";

export interface AiCopyPatch {
  title?: string;
  descriptionHtml?: string;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
}

export interface AiRewritePanelProps {
  productId: string;
  title: string;
  descriptionHtml: string;
  onApply: (patch: AiCopyPatch) => void;
  /** Optional: defaults shown when the panel opens. */
  defaultTone?: AiTone;
  defaultLanguage?: string;
  defaultAudience?: string;
  className?: string;
}

const TONES: { value: AiTone; label: string; hint: string }[] = [
  { value: "premium", label: "Premium", hint: "Refined, assured, sensory" },
  { value: "playful", label: "Playful", hint: "Warm, upbeat, a little witty" },
  { value: "minimal", label: "Minimal", hint: "Sparse and calm" },
  { value: "technical", label: "Technical", hint: "Spec-forward and precise" },
];

// Keep in sync with AI_LANGUAGES in app/lib/ai.server.ts (validated server-side).
const LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Portuguese",
  "Dutch",
  "Swedish",
  "Danish",
  "Norwegian",
  "Finnish",
  "Polish",
  "Czech",
  "Turkish",
  "Japanese",
  "Korean",
  "Chinese (Simplified)",
  "Arabic",
];

const spring = { type: "spring", stiffness: 380, damping: 32, mass: 0.8 } as const;
const gentle = { type: "spring", stiffness: 220, damping: 28 } as const;

type Mode = "rewrite" | "translate";

export function AiRewritePanel({
  productId,
  title,
  descriptionHtml,
  onApply,
  defaultTone = "premium",
  defaultLanguage = "English",
  defaultAudience = "",
  className,
}: AiRewritePanelProps) {
  const fetcher = useFetcher<AiActionResult>();
  const reduce = useReducedMotion() ?? false;
  const uid = useId();

  const [tone, setTone] = useState<AiTone>(defaultTone);
  const [audience, setAudience] = useState(defaultAudience);
  const [language, setLanguage] = useState(
    LANGUAGES.includes(defaultLanguage) ? defaultLanguage : "English",
  );
  const [mode, setMode] = useState<Mode>("rewrite");
  const [applied, setApplied] = useState<{ title: boolean; description: boolean }>({
    title: false,
    description: false,
  });
  const [dismissed, setDismissed] = useState(false);

  // Snapshot of what was sent, so the "before" column stays stable even if the
  // merchant keeps typing or applies the suggestion.
  const sentRef = useRef<{ title: string; descriptionHtml: string } | null>(null);

  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  const suggestion = result && result.ok && result.productId === productId ? result.suggestion : null;
  const error = result && !result.ok ? result.error : null;
  // 402 from /app/api/ai: the plan doesn't include AI copy, or this month's AI
  // allowance is used up. Offer the Plan page, not a retry.
  const upgradeHref =
    result && !result.ok && (result.code === "plan_required" || result.code === "ai_quota")
      ? result.upgradeHref ?? "/app/billing"
      : null;

  useEffect(() => {
    if (fetcher.state === "idle" && suggestion) {
      setApplied({ title: false, description: false });
      setDismissed(false);
    }
  }, [fetcher.state, suggestion]);

  const canSubmit = Boolean(title.trim() || stripHtml(descriptionHtml));

  function submit(nextMode: Mode) {
    if (busy || !canSubmit) return;
    setMode(nextMode);
    sentRef.current = { title, descriptionHtml };
    const payload: Record<string, string> = {
      intent: nextMode,
      productId,
      language,
      title,
      descriptionHtml,
    };
    if (nextMode === "rewrite") {
      payload.tone = tone;
      if (audience.trim()) payload.audience = audience.trim();
    }
    fetcher.submit(payload, { method: "post", action: "/app/api/ai" });
  }

  function applyTitle() {
    if (!suggestion) return;
    onApply({ title: suggestion.title });
    setApplied((a) => ({ ...a, title: true }));
  }
  function applyDescription() {
    if (!suggestion) return;
    onApply({ descriptionHtml: suggestion.descriptionHtml });
    setApplied((a) => ({ ...a, description: true }));
  }
  function applyAll() {
    if (!suggestion) return;
    onApply({
      title: suggestion.title,
      descriptionHtml: suggestion.descriptionHtml,
      seoTitle: suggestion.seoTitle,
      seoDescription: suggestion.seoDescription,
      tags: suggestion.tags,
    });
    setApplied({ title: true, description: true });
  }

  const before = sentRef.current ?? { title, descriptionHtml };
  const showResult = Boolean(suggestion) && !dismissed && !busy;

  return (
    <GlassCard padding="lg" className={cx("df-ai", className)}>

      <header className="df-ai__head">
        <span className="df-ai__mark" aria-hidden="true">
          <Icon name="sparkle" />
        </span>
        <div>
          <h3 className="df-ai__title">AI copywriter</h3>
          <p className="df-ai__subtitle">
            Turn the supplier listing into clean, honest copy. Nothing changes until you apply it.
          </p>
        </div>
      </header>

      <div className="df-ai__controls">
        <div className="df-ai__field">
          <span className="df-ai__label" id={`${uid}-tone`}>
            Tone
          </span>
          <div className="df-ai__tones" role="radiogroup" aria-labelledby={`${uid}-tone`}>
            {TONES.map((t) => {
              const active = t.value === tone;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={t.hint}
                  className={cx("df-ai__tone", active && "is-active")}
                  onClick={() => setTone(t.value)}
                  disabled={busy}
                >
                  {active && (
                    <motion.span
                      layoutId={`${uid}-tone-pill`}
                      className="df-ai__tone-pill"
                      transition={reduce ? { duration: 0 } : spring}
                    />
                  )}
                  <span className="df-ai__tone-text">{t.label}</span>
                </button>
              );
            })}
          </div>
          <span className="df-ai__hint">{TONES.find((t) => t.value === tone)?.hint}</span>
        </div>

        <div className="df-ai__row">
          <TextField
            label="Audience"
            name="ai-audience"
            hint="Optional. Who is this for?"
            placeholder="e.g. home baristas, new parents"
            value={audience}
            maxLength={160}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAudience(e.target.value)}
            disabled={busy}
          />
          <Select
            label="Language"
            name="ai-language"
            options={LANGUAGES.map((l) => ({ label: l, value: l }))}
            value={language}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLanguage(e.target.value)}
            disabled={busy}
          />
        </div>

        <div className="df-ai__actions">
          <SparkleButton
            loading={busy && mode === "rewrite"}
            disabled={busy || !canSubmit}
            reduce={reduce}
            onClick={() => submit("rewrite")}
          >
            {busy && mode === "rewrite" ? "Writing…" : "Rewrite with Claude"}
          </SparkleButton>
          <Button
            variant="ghost"
            size="md"
            onClick={() => submit("translate")}
            disabled={busy || !canSubmit}
            loading={busy && mode === "translate"}
          >
            {language === "English" ? "Translate to English" : `Translate to ${language}`}
          </Button>
        </div>
        {!canSubmit && (
          <p className="df-ai__note">Add a title or description first.</p>
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {busy && (
          <motion.div
            key="loading"
            className="df-ai__loading"
            initial={{ opacity: 0, y: reduce ? 0 : 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduce ? 0 : -4 }}
            transition={gentle}
            aria-live="polite"
          >
            <span className="df-visually-hidden">
              {mode === "rewrite" ? "Claude is rewriting this product." : "Claude is translating this product."}
            </span>
            <div className="df-ai__shimmer df-ai__shimmer--title" />
            <div className="df-ai__shimmer" style={{ width: "92%" }} />
            <div className="df-ai__shimmer" style={{ width: "84%" }} />
            <div className="df-ai__shimmer" style={{ width: "66%" }} />
          </motion.div>
        )}

        {!busy && error && (
          <motion.div
            key="error"
            role="alert"
            className="df-ai__error"
            initial={{ opacity: 0, y: reduce ? 0 : 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={spring}
          >
            <Icon name="x" />
            <span>{error}</span>
            {upgradeHref && (
              <Button variant="outline" size="sm" href={upgradeHref}>
                See plans
              </Button>
            )}
          </motion.div>
        )}

        {showResult && suggestion && (
          <motion.section
            key={`result-${suggestion.title}`}
            className="df-ai__result"
            aria-label="Suggested copy"
            initial={{ opacity: 0, y: reduce ? 0 : 10, filter: reduce ? "none" : "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: reduce ? 0 : -6 }}
            transition={gentle}
          >
            <motion.div
              className="df-ai__stack"
              initial="hidden"
              animate="show"
              variants={{ show: { transition: { staggerChildren: reduce ? 0 : 0.06 } } }}
            >
              <DiffBlock
                reduce={reduce}
                label="Title"
                meta={`${suggestion.title.length}/70`}
                applied={applied.title}
                onApply={applyTitle}
                applyLabel="Apply title"
              >
                <TitleDiff before={before.title} after={suggestion.title} />
              </DiffBlock>

              <DiffBlock
                reduce={reduce}
                label="Description"
                applied={applied.description}
                onApply={applyDescription}
                applyLabel="Apply description"
              >
                <div className="df-ai__compare">
                  <div className="df-ai__pane df-ai__pane--before">
                    <span className="df-ai__pane-label">Before</span>
                    <p className="df-ai__before-text">
                      {excerpt(stripHtml(before.descriptionHtml), 600) || "No description."}
                    </p>
                  </div>
                  <div className="df-ai__pane df-ai__pane--after">
                    <span className="df-ai__pane-label">After</span>
                    {/* Server output is whitelisted to p/ul/li/strong/h3 with no attributes. */}
                    <div
                      className="df-ai__copy"
                      dangerouslySetInnerHTML={{ __html: suggestion.descriptionHtml }}
                    />
                  </div>
                </div>
              </DiffBlock>

              <motion.div className="df-ai__seo" variants={itemVariants(reduce)}>
                <span className="df-ai__pane-label">Search preview</span>
                <div className="df-ai__serp">
                  <span className="df-ai__serp-title">{suggestion.seoTitle}</span>
                  <span className="df-ai__serp-desc">{suggestion.seoDescription}</span>
                </div>
                {suggestion.tags.length > 0 && (
                  <ul className="df-ai__tags" aria-label="Suggested tags">
                    {suggestion.tags.map((tag) => (
                      <li key={tag} className="df-ai__tag">
                        {tag}
                      </li>
                    ))}
                  </ul>
                )}
              </motion.div>
            </motion.div>

            <div className="df-ai__footer">
              <Button variant="ghost" size="sm" onClick={() => setDismissed(true)}>
                Discard
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={applyAll}
                disabled={applied.title && applied.description}
              >
                {applied.title && applied.description ? "Applied" : "Apply all"}
              </Button>
            </div>
            <p className="df-ai__note">
              "Apply all" also fills the SEO title, SEO description and tags. Review the copy before
              you push: Claude only uses facts from the supplier listing, but suppliers aren't always right.
            </p>
          </motion.section>
        )}
      </AnimatePresence>
    </GlassCard>
  );
}

export default AiRewritePanel;

// ---------------------------------------------------------------------------
// Pieces

function itemVariants(reduce: boolean) {
  return {
    hidden: { opacity: 0, y: reduce ? 0 : 8 },
    show: { opacity: 1, y: 0, transition: spring },
  };
}

function DiffBlock({
  label,
  meta,
  applied,
  onApply,
  applyLabel,
  reduce,
  children,
}: {
  label: string;
  meta?: string;
  applied: boolean;
  onApply: () => void;
  applyLabel: string;
  reduce: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.div className="df-ai__block" variants={itemVariants(reduce)}>
      <div className="df-ai__block-head">
        <span className="df-ai__block-label">{label}</span>
        {meta && <span className="df-ai__meta">{meta}</span>}
        <span className="df-ai__spacer" />
        <AnimatePresence mode="popLayout" initial={false}>
          {applied ? (
            <motion.span
              key="done"
              className="df-ai__applied"
              initial={{ opacity: 0, scale: reduce ? 1 : 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <Icon name="check" /> Applied
            </motion.span>
          ) : (
            <motion.span key="apply" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Button variant="secondary" size="sm" onClick={onApply}>
                {applyLabel}
              </Button>
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      {children}
    </motion.div>
  );
}

function TitleDiff({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => wordDiff(before, after), [before, after]);
  return (
    <div className="df-ai__title-diff">
      <p className="df-ai__diff-line df-ai__diff-line--before" aria-label="Before">
        {parts
          .filter((p) => p.kind !== "add")
          .map((p, i) =>
            p.kind === "remove" ? (
              <del key={i} className="df-ai__del">
                {p.text}
              </del>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
      </p>
      <p className="df-ai__diff-line df-ai__diff-line--after" aria-label="After">
        {parts
          .filter((p) => p.kind !== "remove")
          .map((p, i) =>
            p.kind === "add" ? (
              <ins key={i} className="df-ai__ins">
                {p.text}
              </ins>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
      </p>
    </div>
  );
}

function SparkleButton({
  loading,
  disabled,
  reduce,
  onClick,
  children,
}: {
  loading: boolean;
  disabled: boolean;
  reduce: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const sparks = [
    { x: "12%", y: "-30%", d: 0 },
    { x: "82%", y: "-24%", d: 0.35 },
    { x: "94%", y: "70%", d: 0.7 },
    { x: "4%", y: "78%", d: 1.05 },
    { x: "48%", y: "-40%", d: 1.4 },
  ];
  return (
    <motion.button
      type="button"
      className={cx("df-ai__cta", loading && "is-loading")}
      onClick={onClick}
      disabled={disabled}
      aria-busy={loading}
      whileHover={disabled || reduce ? undefined : { y: -1 }}
      whileTap={disabled || reduce ? undefined : { scale: 0.98 }}
      transition={spring}
    >
      <span className="df-ai__cta-sheen" aria-hidden="true" />
      <motion.span
        className="df-ai__cta-icon"
        aria-hidden="true"
        animate={loading && !reduce ? { rotate: [0, 18, -12, 0], scale: [1, 1.18, 0.94, 1] } : { rotate: 0, scale: 1 }}
        transition={loading && !reduce ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" } : spring}
      >
        <Icon name="sparkle" />
      </motion.span>
      <span className="df-ai__cta-text">{children}</span>
      <AnimatePresence>
        {loading &&
          !reduce &&
          sparks.map((s, i) => (
            <motion.span
              key={i}
              className="df-ai__spark"
              aria-hidden="true"
              style={{ left: s.x, top: s.y }}
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: [0, 1, 0], scale: [0, 1, 0.2], rotate: [0, 90] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.4, repeat: Infinity, delay: s.d, ease: "easeOut" }}
            />
          ))}
      </AnimatePresence>
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// Helpers

function cx(...names: Array<string | false | null | undefined>) {
  return names.filter(Boolean).join(" ");
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function excerpt(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.7 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

type DiffPart = { kind: "same" | "add" | "remove"; text: string };

/** Word-level LCS diff; tokens keep their trailing whitespace. */
function wordDiff(a: string, b: string): DiffPart[] {
  const tokenize = (s: string) => s.match(/\S+\s*/g) ?? [];
  const A = tokenize(a);
  const B = tokenize(b);
  // Titles are short; guard against pathological input anyway.
  if (A.length * B.length > 40_000) {
    return [
      { kind: "remove", text: a },
      { kind: "add", text: b },
    ];
  }
  const norm = (t: string) => t.trim().toLowerCase().replace(/[.,;:!|/-]+$/, "");
  const dp: number[][] = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) {
    for (let j = B.length - 1; j >= 0; j--) {
      dp[i][j] = norm(A[i]) === norm(B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    if (norm(A[i]) === norm(B[j])) {
      push("same", B[j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push("remove", A[i++]);
    } else {
      push("add", B[j++]);
    }
  }
  while (i < A.length) push("remove", A[i++]);
  while (j < B.length) push("add", B[j++]);
  return out;
}
