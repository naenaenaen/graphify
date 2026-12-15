// DropFlow command palette: a Spotlight-style launcher for the embedded app.
//
// Mount <CommandPaletteHost /> once inside the app layout (app/routes/app.tsx,
// inside <AppProvider>). It listens for Cmd/Ctrl+K anywhere and "/" when focus
// is not in a text field, and for `openCommandPalette()` calls (e.g. a header
// search button). Add `...commandPaletteLinks()` to the layout's `links`.
//
// Commands:
// - Navigation to every app section.
// - Actions: "Import from link…" (turns the input into a URL field and posts
//   intent=import to the import route), "Sync all products" (posts
//   intent=syncAll), "Connect AliExpress" (navigates to the OAuth start route).
// - Recent import-list items, passed in as props from the layout loader.
// - Pasting a supplier URL straight into the search offers "Import this link".
//
// Accessibility: a modal dialog with a focus trap; the input is a combobox
// that drives a listbox through aria-activedescendant. Focus returns to the
// previously focused element on close. Motion honours prefers-reduced-motion.

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useFetcher, useLocation, useNavigate } from "react-router";
import { AnimatePresence, motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

import { Icon, type IconName } from "../ui/Icon";
import { SourceBadge } from "../ui/Badge";
import { ProductThumb } from "../ui/ProductThumb";
import { cx } from "../ui/cx";
import { spring, gentleSpring } from "../ui/motion";
import { detectSource, SOURCE_LABEL } from "../../lib/sources/detect";
import { KeyCombo, KeyboardHints, keyboardHintsLinks, type KeyboardHintSpec } from "./KeyboardHints";
import commandPaletteStyles from "../../styles/features/command-palette.css?url";

export function commandPaletteLinks() {
  return [...keyboardHintsLinks(), { rel: "stylesheet", href: commandPaletteStyles }];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const OPEN_EVENT = "dropflow:command-palette";

/** Open the palette from anywhere (e.g. a search button). Optionally straight into link import. */
export function openCommandPalette(mode: "commands" | "import" = "commands") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { mode } }));
}

/** A recent import-list item. `ImportListItem` from views/types satisfies this shape. */
export interface CommandPaletteRecentItem {
  id: string;
  title: string;
  source?: string;
  image?: string | null;
  status?: "draft" | "pushed" | string;
  /** Where selecting it goes. Defaults to `productHref(id)`. */
  href?: string;
}

export interface CommandPaletteHostProps {
  /** Recent import-list items, newest first. Only the first 8 are shown without a query. */
  items?: CommandPaletteRecentItem[];
  /** Route that handles `intent=import&url=…`. `?index` targets the index route's action. */
  importAction?: string;
  /** Route that handles `intent=syncAll`. Pass `null` to hide "Sync all products". */
  syncAction?: string | null;
  /** Route that starts the AliExpress OAuth flow. Pass `null` to hide "Connect AliExpress". */
  connectAliexpressHref?: string | null;
  /** Whether AliExpress is already connected (changes the action's wording). */
  aliexpressConnected?: boolean;
  /** Editor link for an imported product. */
  productHref?: (id: string) => string;
}

// ---------------------------------------------------------------------------
// Fuzzy scorer
// ---------------------------------------------------------------------------

export interface FuzzyMatch {
  score: number;
  /** Indices in `text` that matched, for highlighting. */
  indices: number[];
}

function isBoundary(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1];
  const cur = text[i];
  if (/[\s\-_/.:,()&]/.test(prev)) return true;
  // camelCase hump
  return prev === prev.toLowerCase() && cur !== cur.toLowerCase();
}

/**
 * Score how well `query` matches `text` (case-insensitive). Returns null when
 * the query's characters do not all appear in order. Higher is better:
 * contiguous runs, word starts and an early first match are rewarded; gaps and
 * long targets are penalised a little.
 */
export function fuzzyScore(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, indices: [] };
  const t = text.toLowerCase();
  if (q.length > t.length) return null;

  // Fast path: contiguous substring, preferring one that starts a word.
  let best: FuzzyMatch | null = null;
  let from = t.indexOf(q);
  while (from !== -1) {
    const boundary = isBoundary(text, from);
    const score =
      q.length * 10 + (from === 0 ? 30 : boundary ? 18 : 0) + (q.length === t.length ? 25 : 0) - from * 0.5;
    if (!best || score > best.score) {
      best = { score, indices: Array.from({ length: q.length }, (_, k) => from + k) };
    }
    from = t.indexOf(q, from + 1);
  }
  if (best) return { ...best, score: best.score - t.length * 0.05 };

  // Subsequence: for each query char, prefer the next word-start occurrence
  // when it is close, otherwise the next occurrence.
  const indices: number[] = [];
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (let qi = 0; qi < q.length; qi++) {
    const ch = q[qi];
    if (ch === " ") continue;
    const next = t.indexOf(ch, ti);
    if (next === -1) return null;
    let pick = next;
    if (next !== prev + 1 && !isBoundary(text, next)) {
      for (let j = next + 1; j < t.length && j - next <= 12; j++) {
        if (t[j] === ch && isBoundary(text, j)) {
          pick = j;
          break;
        }
      }
    }
    score += 4;
    if (pick === prev + 1) score += 6;
    if (isBoundary(text, pick)) score += 8;
    if (qi === 0) score -= Math.min(pick, 10) * 0.8;
    else score -= Math.min(pick - prev - 1, 8) * 0.6;
    indices.push(pick);
    prev = pick;
    ti = pick + 1;
  }
  return { score: score - t.length * 0.05, indices };
}

interface Searchable {
  title: string;
  keywords?: string[];
}

/** Every whitespace-separated token must match the title or a keyword. */
function scoreCommand(query: string, c: Searchable): FuzzyMatch | null {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { score: 0, indices: [] };
  let total = 0;
  const indices = new Set<number>();
  for (const tok of tokens) {
    const inTitle = fuzzyScore(tok, c.title);
    let inKeywords = -Infinity;
    for (const k of c.keywords ?? []) {
      const m = fuzzyScore(tok, k);
      if (m && m.score * 0.7 > inKeywords) inKeywords = m.score * 0.7;
    }
    if (!inTitle && inKeywords === -Infinity) return null;
    if (inTitle && inTitle.score >= inKeywords) {
      total += inTitle.score;
      inTitle.indices.forEach((i) => indices.add(i));
    } else {
      total += inKeywords;
    }
  }
  return { score: total, indices: [...indices].sort((a, b) => a - b) };
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

type SectionId = "suggested" | "recent" | "navigate" | "actions";

const SECTION_LABEL: Record<SectionId, string> = {
  suggested: "Suggested",
  recent: "Recent imports",
  navigate: "Go to",
  actions: "Actions",
};

interface Command extends Searchable {
  id: string;
  section: SectionId;
  subtitle?: string;
  icon?: IconName;
  image?: string | null;
  source?: string;
  /** Short right-aligned verb shown on the active row. */
  verb: string;
  disabled?: boolean;
  run: () => void;
}

interface NavTarget {
  id: string;
  title: string;
  href: string;
  icon: IconName;
  keywords: string[];
}

const NAV: NavTarget[] = [
  { id: "dashboard", title: "Dashboard", href: "/app", icon: "home", keywords: ["home", "overview", "stats"] },
  { id: "import", title: "Import", href: "/app/import", icon: "import", keywords: ["import list", "add product", "link"] },
  { id: "discover", title: "Discover", href: "/app/discover", icon: "sparkle", keywords: ["find", "winning products", "trending", "search"] },
  { id: "products", title: "Products", href: "/app/products", icon: "box", keywords: ["catalog", "pushed", "shopify", "inventory"] },
  { id: "orders", title: "Orders", href: "/app/orders", icon: "truck", keywords: ["fulfil", "fulfill", "tracking", "shipping", "supplier orders"] },
  { id: "analytics", title: "Analytics", href: "/app/analytics", icon: "eye", keywords: ["reports", "profit", "revenue", "charts"] },
  { id: "bulk", title: "Bulk", href: "/app/bulk", icon: "copy", keywords: ["bulk edit", "csv", "export", "batch"] },
  { id: "settings", title: "Settings", href: "/app/settings", icon: "settings", keywords: ["pricing rules", "preferences", "extension token"] },
  { id: "billing", title: "Billing", href: "/app/billing", icon: "tag", keywords: ["plan", "subscription", "upgrade", "pricing"] },
];

const MAX_URL_LENGTH = 2048;
const RECENT_LIMIT = 8;
const RESULT_LIMIT = 40;

/** Does free text look like something the user wants to import? */
function looksLikeLink(text: string): boolean {
  const s = text.trim();
  if (!s || /\s/.test(s)) return false;
  return /^https?:\/\//i.test(s) || /(^|\.)(aliexpress|alibaba|temu)\.[a-z]{2,}/i.test(s);
}

function normaliseLink(text: string): string {
  const s = text.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

type LinkCheck = { ok: true; url: string; source: string; host: string } | { ok: false; error: string };

function checkLink(raw: string): LinkCheck {
  const s = raw.trim();
  if (!s) return { ok: false, error: "Paste a product link from AliExpress, Alibaba or Temu." };
  if (s.length > MAX_URL_LENGTH) return { ok: false, error: "That link is too long. Copy it again from the product page." };
  try {
    const d = detectSource(normaliseLink(s));
    return { ok: true, url: d.url, source: d.source, host: new URL(d.url).hostname.replace(/^www\./, "") };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That doesn't look like a product link." };
  }
}

// ---------------------------------------------------------------------------
// Feedback helpers
// ---------------------------------------------------------------------------

type ToastFn = (message: string, opts?: { isError?: boolean; duration?: number }) => void;

/** App Bridge toast when available (embedded admin); silently skipped in previews. */
function toast(message: string, isError = false) {
  if (typeof window === "undefined") return;
  const shopify = (window as unknown as { shopify?: { toast?: { show?: ToastFn } } }).shopify;
  try {
    shopify?.toast?.show?.(message, { isError, duration: isError ? 6000 : 4000 });
  } catch {
    // App Bridge not ready; the palette shows its own status where it matters.
  }
}

type ImportResult =
  | { kind: "ok"; id: string; title: string; source: string }
  | { kind: "error"; message: string };

function readImportResult(data: unknown): ImportResult | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.ok === true && typeof d.id === "string") {
    return {
      kind: "ok",
      id: d.id,
      title: typeof d.title === "string" && d.title ? d.title : "Untitled product",
      source: typeof d.source === "string" ? d.source : "other",
    };
  }
  if (d.ok === false) {
    return { kind: "error", message: typeof d.error === "string" && d.error ? d.error : "The import failed. Try again." };
  }
  return null;
}

function readSyncMessage(data: unknown): { ok: boolean; message: string } {
  if (!data || typeof data !== "object") return { ok: true, message: "Sync finished." };
  const d = data as Record<string, unknown>;
  if (d.ok === false || typeof d.error === "string") {
    return { ok: false, message: typeof d.error === "string" && d.error ? d.error : "Sync failed. Try again in a minute." };
  }
  if (typeof d.message === "string" && d.message) return { ok: true, message: d.message };
  const n = typeof d.synced === "number" ? d.synced : typeof d.checked === "number" ? d.checked : null;
  return { ok: true, message: n === null ? "Sync finished." : `Synced ${n} product${n === 1 ? "" : "s"}.` };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(type);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

type Mode = "commands" | "import";

export function CommandPaletteHost({
  items = [],
  importAction = "/app/import?index",
  // No route implements intent=syncAll yet (app.products.tsx only handles
  // per-product "sync"), so the command is hidden until one is passed in.
  syncAction = null,
  connectAliexpressHref = "/app/aliexpress/connect",
  aliexpressConnected = false,
  productHref = (id: string) => `/app/import/${encodeURIComponent(id)}`,
}: CommandPaletteHostProps) {
  const [open, setOpen] = useState(false);
  const [initialMode, setInitialMode] = useState<Mode>("commands");
  const [mounted, setMounted] = useState(false);
  const navigate = useNavigate();

  // Fetchers live in the host so their results survive the panel closing.
  const importFetcher = useFetcher({ key: "df-command-palette-import" });
  const syncFetcher = useFetcher({ key: "df-command-palette-sync" });

  // Portal target only exists in the browser.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const importPending = useRef(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  // Global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setInitialMode("commands");
        if (!importPending.current) setImportResult(null);
        setOpen((o) => !o);
        return;
      }
      if (e.key === "/" && !mod && !e.altKey && !isEditableTarget(e.target)) {
        e.preventDefault();
        setInitialMode("commands");
        if (!importPending.current) setImportResult(null);
        setOpen(true);
      }
    };
    const onOpen = (e: Event) => {
      const mode = (e as CustomEvent<{ mode?: Mode }>).detail?.mode;
      setInitialMode(mode === "import" ? "import" : "commands");
      if (!importPending.current) setImportResult(null);
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  // Sync result: the palette has closed by then, so report through a toast.
  const syncPending = useRef(false);
  useEffect(() => {
    if (syncFetcher.state !== "idle" || !syncPending.current) return;
    syncPending.current = false;
    const r = readSyncMessage(syncFetcher.data);
    toast(r.message, !r.ok);
  }, [syncFetcher.state, syncFetcher.data]);

  // Import result: toast as well, in case the palette was closed mid-import.
  useEffect(() => {
    if (importFetcher.state !== "idle" || !importPending.current) return;
    importPending.current = false;
    const r = readImportResult(importFetcher.data) ?? {
      kind: "error" as const,
      message: "The import didn't return a result. Check the import list and try again.",
    };
    setImportResult(r);
    if (r.kind === "ok") toast(`Imported “${r.title}”`);
    else toast(r.message, true);
  }, [importFetcher.state, importFetcher.data]);

  const submitImport = useCallback(
    (url: string) => {
      setImportResult(null);
      importPending.current = true;
      importFetcher.submit({ intent: "import", url }, { method: "post", action: importAction });
    },
    [importFetcher, importAction],
  );

  const startSync = useCallback(() => {
    if (!syncAction) return;
    if (syncFetcher.state !== "idle") {
      toast("A sync is already running.");
      return;
    }
    syncPending.current = true;
    syncFetcher.submit({ intent: "syncAll" }, { method: "post", action: syncAction });
    toast("Syncing products with suppliers…");
  }, [syncFetcher, syncAction]);

  const close = useCallback(() => setOpen(false), []);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <CommandPalette
          key="palette"
          initialMode={initialMode}
          onClose={close}
          items={items}
          navigate={navigate}
          productHref={productHref}
          connectAliexpressHref={connectAliexpressHref}
          aliexpressConnected={aliexpressConnected}
          canSync={Boolean(syncAction)}
          syncing={syncFetcher.state !== "idle"}
          onSync={startSync}
          importing={importFetcher.state !== "idle"}
          importResult={importResult}
          onImport={submitImport}
          onResetImport={() => setImportResult(null)}
        />
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

interface CommandPaletteProps {
  initialMode: Mode;
  onClose: () => void;
  items: CommandPaletteRecentItem[];
  navigate: ReturnType<typeof useNavigate>;
  productHref: (id: string) => string;
  connectAliexpressHref: string | null;
  aliexpressConnected: boolean;
  canSync: boolean;
  syncing: boolean;
  onSync: () => void;
  importing: boolean;
  importResult: ImportResult | null;
  onImport: (url: string) => void;
  onResetImport: () => void;
}

interface Group {
  id: SectionId;
  commands: Array<{ cmd: Command; indices: number[] }>;
}

function CommandPalette({
  initialMode,
  onClose,
  items,
  navigate,
  productHref,
  connectAliexpressHref,
  aliexpressConnected,
  canSync,
  syncing,
  onSync,
  importing,
  importResult,
  onImport,
  onResetImport,
}: CommandPaletteProps) {
  const reduced = useReducedMotion() ?? false;
  const location = useLocation();
  const uid = useId();
  const listboxId = `${uid}-listbox`;
  const inputId = `${uid}-input`;
  const errorId = `${uid}-error`;
  const optionId = (i: number) => `${uid}-opt-${i}`;

  const [mode, setMode] = useState<Mode>(initialMode);
  const [query, setQuery] = useState("");
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [rawActive, setActive] = useState(0);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Remember and restore focus; lock page scroll while open.
  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = prevOverflow;
      const opener = openerRef.current;
      if (opener && opener.isConnected) {
        // After the exit animation starts, so the panel is not refocused.
        requestAnimationFrame(() => opener.focus({ preventScroll: true }));
      }
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, [mode]);

  const pathname = location.pathname.replace(/\/+$/, "") || "/";

  const enterImportMode = useCallback(
    (prefill = "") => {
      onResetImport();
      setUrl(prefill);
      setUrlError(null);
      setMode("import");
    },
    [onResetImport],
  );

  const go = useCallback(
    (href: string) => {
      onClose();
      const target = href.replace(/\/+$/, "") || "/";
      if (target !== pathname) navigate(href);
    },
    [navigate, onClose, pathname],
  );

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];

    for (const item of items.slice(0, 50)) {
      const sourceLabel =
        item.source && item.source in SOURCE_LABEL ? SOURCE_LABEL[item.source as keyof typeof SOURCE_LABEL] : undefined;
      list.push({
        id: `recent:${item.id}`,
        section: "recent",
        title: item.title || "Untitled product",
        subtitle: [sourceLabel, item.status === "pushed" ? "In Shopify" : item.status === "draft" ? "Draft" : undefined].filter(Boolean).join(" · "),
        keywords: sourceLabel ? [sourceLabel] : undefined,
        image: item.image ?? null,
        source: item.source,
        verb: "Open",
        run: () => go(item.href ?? productHref(item.id)),
      });
    }

    for (const n of NAV) {
      const here = pathname === n.href || (n.href !== "/app" && pathname.startsWith(`${n.href}/`));
      list.push({
        id: `nav:${n.id}`,
        section: "navigate",
        title: n.title,
        subtitle: here ? "Current page" : undefined,
        keywords: n.keywords,
        icon: n.icon,
        verb: "Go to",
        run: () => go(n.href),
      });
    }

    list.push({
      id: "action:import-link",
      section: "actions",
      title: "Import from link…",
      subtitle: "AliExpress, Alibaba or Temu",
      keywords: ["paste", "url", "add product", "new import"],
      icon: "link",
      verb: "Start",
      run: () => enterImportMode(),
    });
    if (canSync) {
      list.push({
        id: "action:sync",
        section: "actions",
        title: syncing ? "Syncing products…" : "Sync all products",
        subtitle: "Refresh supplier costs and stock",
        keywords: ["refresh", "update", "prices", "stock", "inventory"],
        icon: "refresh",
        verb: syncing ? "Running" : "Run",
        disabled: syncing,
        run: () => {
          onClose();
          onSync();
        },
      });
    }
    if (connectAliexpressHref) {
      list.push({
        id: "action:aliexpress",
        section: "actions",
        title: aliexpressConnected ? "Reconnect AliExpress" : "Connect AliExpress",
        subtitle: aliexpressConnected ? "Refresh the dropshipping API connection" : "Place supplier orders automatically",
        keywords: ["aliexpress", "oauth", "account", "login", "authorize", "connect"],
        icon: "key",
        verb: "Connect",
        run: () => go(connectAliexpressHref),
      });
    }
    return list;
  }, [
    items,
    pathname,
    canSync,
    syncing,
    connectAliexpressHref,
    aliexpressConnected,
    go,
    productHref,
    enterImportMode,
    onClose,
    onSync,
  ]);

  const groups = useMemo<Group[]>(() => {
    const q = query.trim();
    const order: SectionId[] = ["recent", "navigate", "actions"];

    if (!q) {
      return order
        .map((id) => ({
          id,
          commands: commands
            .filter((c) => c.section === id)
            .slice(0, id === "recent" ? RECENT_LIMIT : undefined)
            .map((cmd) => ({ cmd, indices: [] as number[] })),
        }))
        .filter((g) => g.commands.length > 0);
    }

    const out: Group[] = [];
    if (looksLikeLink(q)) {
      const check = checkLink(q);
      out.push({
        id: "suggested",
        commands: [
          {
            cmd: {
              id: "suggested:import",
              section: "suggested",
              title: "Import this link",
              subtitle: check.ok ? check.host : check.error,
              source: check.ok ? check.source : undefined,
              icon: "import",
              verb: "Import",
              disabled: !check.ok,
              run: () => {
                if (!check.ok) return;
                enterImportMode(check.url);
                onImport(check.url);
              },
            },
            indices: [],
          },
        ],
      });
    }

    const scored = commands
      .map((cmd) => ({ cmd, m: scoreCommand(q, cmd) }))
      .filter((x): x is { cmd: Command; m: FuzzyMatch } => x.m !== null)
      .sort((a, b) => b.m.score - a.m.score)
      .slice(0, RESULT_LIMIT);

    // Sections appear in the order of their best hit.
    const seen: SectionId[] = [];
    for (const s of scored) if (!seen.includes(s.cmd.section)) seen.push(s.cmd.section);
    for (const id of seen) {
      out.push({
        id,
        commands: scored.filter((s) => s.cmd.section === id).map((s) => ({ cmd: s.cmd, indices: s.m.indices })),
      });
    }
    return out;
  }, [commands, query, enterImportMode, onImport]);

  const flat = useMemo(() => groups.flatMap((g) => g.commands.map((c) => c.cmd)), [groups]);

  // Clamp rather than sync in an effect, so a shrinking list never points past its end.
  const active = Math.min(rawActive, Math.max(0, flat.length - 1));

  const changeQuery = (next: string) => {
    setQuery(next);
    setActive(0);
  };

  // Keep the active row in view.
  useEffect(() => {
    if (mode !== "commands") return;
    const el = document.getElementById(optionId(active));
    el?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode]);

  const runAt = (i: number) => {
    const cmd = flat[i];
    if (!cmd || cmd.disabled) return;
    cmd.run();
  };

  const submitUrl = () => {
    if (importing) return;
    const check = checkLink(url);
    if (!check.ok) {
      setUrlError(check.error);
      return;
    }
    setUrlError(null);
    onImport(check.url);
  };

  const backToCommands = () => {
    setMode("commands");
    setUrlError(null);
    onResetImport();
  };

  const openImported = () => {
    if (importResult?.kind === "ok") go(productHref(importResult.id));
  };

  const trapFocus = (e: ReactKeyboardEvent) => {
    if (e.key !== "Tab" || !panelRef.current) return;
    const focusables = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab") {
      trapFocus(e);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (mode === "import") {
        if (url && !importing && importResult?.kind !== "ok") {
          setUrl("");
          setUrlError(null);
          onResetImport();
        } else backToCommands();
      } else if (query) changeQuery("");
      else onClose();
      return;
    }

    if (mode === "import") {
      if (e.key === "Enter" && e.target === inputRef.current) {
        e.preventDefault();
        if (importResult?.kind === "ok") openImported();
        else submitUrl();
      } else if (e.key === "Backspace" && !url && e.target === inputRef.current && !importing) {
        e.preventDefault();
        backToCommands();
      }
      return;
    }

    if (e.target !== inputRef.current) return;
    const n = flat.length;
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      if (n) setActive((active + 1) % n);
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      if (n) setActive((active - 1 + n) % n);
    } else if (e.key === "Home" && n && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && n && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      setActive(n - 1);
    } else if (e.key === "PageDown" && n) {
      e.preventDefault();
      setActive(Math.min(n - 1, active + 5));
    } else if (e.key === "PageUp" && n) {
      e.preventDefault();
      setActive(Math.max(0, active - 5));
    } else if (e.key === "Enter") {
      e.preventDefault();
      runAt(active);
    }
  };

  // Server-side failures show like local validation errors; editing the link clears both.
  const shownError = urlError ?? (importResult?.kind === "error" ? importResult.message : null);

  const panelMotion: Pick<HTMLMotionProps<"div">, "initial" | "animate" | "exit"> = reduced
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1, transition: { duration: 0.16 } },
        exit: { opacity: 0, transition: { duration: 0.12 } },
      }
    : {
        initial: { opacity: 0, scale: 0.96, y: -10, filter: "blur(6px)" },
        animate: {
          opacity: 1,
          scale: 1,
          y: 0,
          filter: "blur(0px)",
          transitionEnd: { filter: "none" },
          transition: { ...spring, opacity: { duration: 0.18, ease: [0.16, 1, 0.3, 1] } },
        },
        exit: {
          opacity: 0,
          scale: 0.98,
          y: -4,
          transition: { duration: 0.14, ease: [0.4, 0, 1, 1] },
        },
      };

  const activeCmd = mode === "commands" ? flat[active] : undefined;
  const linkPreview = mode === "import" && url.trim() ? checkLink(url) : null;

  const hints: KeyboardHintSpec[] =
    mode === "commands"
      ? [
          { keys: [["up"], ["down"]], label: "Navigate" },
          { keys: ["enter"], label: activeCmd?.verb ?? "Open" },
          { keys: ["esc"], label: query ? "Clear" : "Close" },
        ]
      : [
          { keys: ["enter"], label: importResult?.kind === "ok" ? "Open product" : "Import" },
          { keys: ["backspace"], label: "Back" },
          { keys: ["esc"], label: "Back" },
        ];

  let optionIndex = 0;

  return (
    <motion.div
      className="df-cmdk"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.18 } }}
      exit={{ opacity: 0, transition: { duration: 0.16 } }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={panelRef}
        className="df-cmdk__panel"
        role="dialog"
        aria-modal="true"
        aria-label={mode === "import" ? "Import from link" : "Command palette"}
        onKeyDown={onPanelKeyDown}
        {...panelMotion}
      >
        <div className={cx("df-cmdk__bar", mode === "import" && "df-cmdk__bar--import")}>
          <AnimatePresence mode="popLayout" initial={false}>
            {mode === "import" ? (
              <motion.button
                key="chip"
                type="button"
                className="df-cmdk__mode"
                onClick={backToCommands}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, x: -6 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, x: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, x: -6 }}
                transition={spring}
                aria-label="Back to all commands"
                title="Back to all commands"
              >
                <Icon name="link" size={14} />
                <span>Import from link</span>
                <Icon name="x" size={12} className="df-cmdk__mode-x" />
              </motion.button>
            ) : (
              <motion.span
                key="search"
                className="df-cmdk__lead"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
                transition={spring}
              >
                <Icon name="search" size={18} />
              </motion.span>
            )}
          </AnimatePresence>

          {mode === "commands" ? (
            <input
              ref={inputRef}
              id={inputId}
              className="df-cmdk__input"
              type="text"
              role="combobox"
              aria-expanded={flat.length > 0}
              aria-controls={listboxId}
              aria-autocomplete="list"
              aria-activedescendant={flat.length > 0 ? optionId(active) : undefined}
              aria-label="Search commands, pages and imports"
              placeholder="Search or paste a product link"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={query}
              onChange={(e) => changeQuery(e.target.value)}
            />
          ) : (
            <input
              ref={inputRef}
              id={inputId}
              className="df-cmdk__input"
              type="url"
              inputMode="url"
              aria-label="Product link"
              aria-invalid={shownError ? true : undefined}
              aria-describedby={shownError ? errorId : undefined}
              placeholder="https://www.aliexpress.com/item/…"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={MAX_URL_LENGTH + 64}
              value={url}
              readOnly={importing}
              onChange={(e) => {
                setUrl(e.target.value);
                setUrlError(null);
                if (importResult) onResetImport();
              }}
            />
          )}

          {mode === "import" && linkPreview?.ok ? <SourceBadge source={linkPreview.source} className="df-cmdk__src" /> : null}
          <span className="df-cmdk__esc" aria-hidden="true">
            <KeyCombo keys={["esc"]} size="sm" />
          </span>
        </div>

        {mode === "import" && importing ? <div className="df-cmdk__progress" aria-hidden="true" /> : null}

        <div className="df-cmdk__body">
          {mode === "commands" ? (
            <div
              ref={listRef}
              id={listboxId}
              className="df-cmdk__list"
              role="listbox"
              aria-label="Results"
            >
              {flat.length === 0 ? (
                <div className="df-cmdk__empty" role="presentation">
                  <p className="df-cmdk__empty-title">No results for “{query.trim()}”</p>
                  <p className="df-cmdk__empty-body">
                    Try a page name like “Orders”, or paste a product link to import it.
                  </p>
                </div>
              ) : (
                groups.map((g) => {
                  const headingId = `${uid}-group-${g.id}`;
                  return (
                    <div key={g.id} role="group" aria-labelledby={headingId} className="df-cmdk__group">
                      <div id={headingId} className="df-cmdk__heading" role="presentation">
                        {SECTION_LABEL[g.id]}
                      </div>
                      {g.commands.map(({ cmd, indices }) => {
                        const i = optionIndex++;
                        const isActive = i === active;
                        return (
                          // Options are driven by the combobox input through
                          // aria-activedescendant, so they take no focus or key events.
                          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                          <div
                            key={cmd.id}
                            id={optionId(i)}
                            role="option"
                            tabIndex={-1}
                            aria-selected={isActive}
                            aria-disabled={cmd.disabled || undefined}
                            className={cx(
                              "df-cmdk__option",
                              isActive && "df-cmdk__option--active",
                              cmd.disabled && "df-cmdk__option--disabled",
                            )}
                            onMouseMove={() => {
                              if (!isActive) setActive(i);
                            }}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => runAt(i)}
                          >
                            {isActive ? (
                              <motion.span
                                layoutId={`${uid}-active`}
                                className="df-cmdk__highlight"
                                transition={reduced ? { duration: 0 } : spring}
                                aria-hidden="true"
                              />
                            ) : null}
                            <span className="df-cmdk__icon" aria-hidden="true">
                              {cmd.section === "recent" ? (
                                <ProductThumb src={cmd.image ?? null} alt="" size={28} radius={8} />
                              ) : (
                                <Icon name={cmd.icon ?? "arrow-right"} size={16} />
                              )}
                            </span>
                            <span className="df-cmdk__text">
                              <span className="df-cmdk__title">
                                <Highlighted text={cmd.title} indices={indices} />
                              </span>
                              {cmd.subtitle ? <span className="df-cmdk__subtitle">{cmd.subtitle}</span> : null}
                            </span>
                            {cmd.source && cmd.section === "suggested" ? <SourceBadge source={cmd.source} /> : null}
                            <span className="df-cmdk__verb" aria-hidden="true">
                              {cmd.verb}
                              <Icon name="arrow-right" size={12} />
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <ImportPane
              importing={importing}
              result={importResult}
              error={shownError}
              errorId={errorId}
              preview={linkPreview}
              onOpen={openImported}
              onAnother={() => {
                onResetImport();
                setUrl("");
                setUrlError(null);
                inputRef.current?.focus();
              }}
              reduced={reduced}
            />
          )}
        </div>

        <div className="df-cmdk__footer">
          <KeyboardHints hints={hints} />
          <span className="df-cmdk__brand" aria-hidden="true">
            <Icon name="sparkle" size={12} />
            DropFlow
          </span>
        </div>

        <div className="df-visually-hidden df-cmdk__sr" aria-live="polite" role="status">
          {mode === "commands"
            ? query.trim()
              ? `${flat.length} result${flat.length === 1 ? "" : "s"}`
              : ""
            : importing
              ? "Importing product"
              : importResult?.kind === "ok"
                ? `Imported ${importResult.title}`
                : ""}
        </div>
      </motion.div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function Highlighted({ text, indices }: { text: string; indices: number[] }) {
  if (indices.length === 0) return <>{text}</>;
  const set = new Set(indices);
  const parts: ReactNode[] = [];
  let buf = "";
  let inMark = false;
  const flush = (key: number) => {
    if (!buf) return;
    parts.push(inMark ? <mark key={key} className="df-cmdk__hl">{buf}</mark> : <span key={key}>{buf}</span>);
    buf = "";
  };
  for (let i = 0; i < text.length; i++) {
    const m = set.has(i);
    if (m !== inMark) {
      flush(i);
      inMark = m;
    }
    buf += text[i];
  }
  flush(text.length);
  return <>{parts}</>;
}

interface ImportPaneProps {
  importing: boolean;
  result: ImportResult | null;
  error: string | null;
  errorId: string;
  preview: LinkCheck | null;
  onOpen: () => void;
  onAnother: () => void;
  reduced: boolean;
}

function ImportPane({ importing, result, error, errorId, preview, onOpen, onAnother, reduced }: ImportPaneProps) {
  const enter = reduced ? { opacity: 0 } : { opacity: 0, y: 6 };
  const shown = reduced ? { opacity: 1 } : { opacity: 1, y: 0 };

  let key: string;
  let content: ReactNode;

  if (importing) {
    key = "importing";
    content = (
      <div className="df-cmdk__pane-row">
        <span className="df-cmdk__pane-icon df-cmdk__pane-icon--busy" aria-hidden="true">
          <Icon name="import" size={18} />
        </span>
        <div>
          <p className="df-cmdk__pane-title">Importing product…</p>
          <p className="df-cmdk__pane-body">Fetching title, images and variants from the supplier.</p>
        </div>
      </div>
    );
  } else if (result?.kind === "ok") {
    key = `ok-${result.id}`;
    content = (
      <div className="df-cmdk__pane-row">
        <span className="df-cmdk__pane-icon df-cmdk__pane-icon--ok" aria-hidden="true">
          <Icon name="check" size={18} />
        </span>
        <div className="df-cmdk__pane-main">
          <p className="df-cmdk__pane-title">Added to your import list</p>
          <p className="df-cmdk__pane-body df-cmdk__pane-body--clip">{result.title}</p>
          <div className="df-cmdk__pane-actions">
            <button type="button" className="df-cmdk__btn df-cmdk__btn--primary" onClick={onOpen}>
              Open product
              <Icon name="arrow-right" size={14} />
            </button>
            <button type="button" className="df-cmdk__btn" onClick={onAnother}>
              Import another
            </button>
          </div>
        </div>
        <SourceBadge source={result.source} />
      </div>
    );
  } else if (error) {
    key = "error";
    content = (
      <div className="df-cmdk__pane-row" id={errorId} role="alert">
        <span className="df-cmdk__pane-icon df-cmdk__pane-icon--error" aria-hidden="true">
          <Icon name="alert" size={18} />
        </span>
        <div>
          <p className="df-cmdk__pane-title">Couldn’t import that link</p>
          <p className="df-cmdk__pane-body">{error}</p>
        </div>
      </div>
    );
  } else if (preview?.ok) {
    key = "ready";
    content = (
      <div className="df-cmdk__pane-row">
        <span className="df-cmdk__pane-icon" aria-hidden="true">
          <Icon name="globe" size={18} />
        </span>
        <div>
          <p className="df-cmdk__pane-title">
            {preview.source === "other"
              ? `Import from ${preview.host}`
              : `Import from ${SOURCE_LABEL[preview.source as keyof typeof SOURCE_LABEL] ?? preview.host}`}
          </p>
          <p className="df-cmdk__pane-body">
            {preview.source === "other"
              ? "DropFlow will read the product page. Supported suppliers give the most complete data."
              : "Press Enter to add it to your import list as a draft."}
          </p>
        </div>
      </div>
    );
  } else {
    key = "idle";
    content = (
      <div className="df-cmdk__pane-row">
        <span className="df-cmdk__pane-icon" aria-hidden="true">
          <Icon name="link" size={18} />
        </span>
        <div>
          <p className="df-cmdk__pane-title">Paste a product link</p>
          <p className="df-cmdk__pane-body">
            AliExpress, Alibaba and Temu product pages work best. The product lands in your import list as a draft.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="df-cmdk__pane">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={key}
          initial={enter}
          animate={shown}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={reduced ? { duration: 0.12 } : gentleSpring}
        >
          {content}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
