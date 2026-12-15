// DropFlow Importer: floating "Import to DropFlow" button.
//
// Runs as an isolated content script on supplier product pages. The UI lives
// in a closed Shadow DOM so the marketplace's CSS can't reach it, and every
// dynamic value is written with textContent / validated attributes, never
// innerHTML. The button only asks the service worker to import; the worker
// reads the page and talks to DropFlow, so the token never enters this page.

(() => {
  "use strict";

  if (window.__dropflowPillMounted) return;
  window.__dropflowPillMounted = true;

  const PRODUCT_PATTERNS = [
    { host: /(^|\.)aliexpress\.(com|us)$/i, path: /\/item\/[^/]*\d{6,}\.html/i },
    { host: /(^|\.)alibaba\.com$/i, path: /\/product-detail\//i },
    { host: /(^|\.)temu\.com$/i, path: /-g-\d{6,}\.html|[?&]goods_id=\d{6,}/i },
  ];

  const isProductPage = () =>
    PRODUCT_PATTERNS.some((p) => p.host.test(location.hostname) && p.path.test(location.pathname + location.search));

  const LABELS = {
    idle: "Import to DropFlow",
    reading: "Reading product",
    sending: "Sending to DropFlow",
    done: "Added to import list",
    error: "Couldn't import",
  };

  const ERROR_TITLES = {
    not_configured: "Connect your store",
    auth: "Your token needs updating",
    network: "Couldn't reach DropFlow",
    timeout: "DropFlow is taking too long",
    rate_limited: "Too many imports at once",
    plan_limit: "Monthly import limit reached",
    not_dropflow: "Check your app URL",
    extract: "No product found here",
    restricted: "This page can't be read",
    default: "Couldn't import this product",
  };

  const MARK_SVG = `
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="dfg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#E8896A"/><stop offset="1" stop-color="#C4673F"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="24" height="24" rx="7" fill="url(#dfg)"/>
      <path d="M12 5.6v7.4M8.9 10.1 12 13.2l3.1-3.1" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M6.6 13.6v2.6c0 .9.7 1.6 1.6 1.6h7.6c.9 0 1.6-.7 1.6-1.6v-2.6" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

  const ICON = {
    check: '<path d="M5 12.5 9.5 17 19 7.5" />',
    alert: '<path d="M12 8v5M12 16.5v.01" /><circle cx="12" cy="12" r="9" />',
    close: '<path d="M7 7l10 10M17 7 7 17" />',
    arrow: '<path d="M7 17 17 7M9 7h8v8" />',
    chevron: '<path d="m9 6 6 6-6 6" />',
  };
  const icon = (name, size = 16) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON[name]}</svg>`;

  const STYLES = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .df {
      --clay: #D97757; --clay-deep: #C4673F; --ink: #1F1E1B; --ink-2: #6B6860; --ink-3: #9A968C;
      --line: rgba(31,30,27,.08); --glass: rgba(255,253,249,.74); --success: #2F8F6B; --critical: #C2463D;
      --shadow: 0 1px 1px rgba(31,30,27,.05), 0 10px 30px -10px rgba(31,30,27,.28), 0 2px 6px -2px rgba(31,30,27,.08);
      --shadow-lift: 0 1px 1px rgba(31,30,27,.05), 0 18px 40px -12px rgba(31,30,27,.34), 0 4px 10px -4px rgba(31,30,27,.10);
      --spring: cubic-bezier(.34,1.36,.52,1);
      --ease: cubic-bezier(.22,.8,.28,1);
      position: fixed; right: 24px; bottom: 24px; z-index: 2147483646;
      display: flex; flex-direction: column; align-items: flex-end; gap: 10px;
      font: 500 14px/1.35 "Inter var", Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
      color: var(--ink); -webkit-font-smoothing: antialiased; letter-spacing: -0.006em;
      opacity: 0; transform: translateY(14px) scale(.96);
      transition: opacity 260ms var(--ease), transform 620ms var(--spring);
      pointer-events: none;
    }
    .df[data-visible="true"] { opacity: 1; transform: none; pointer-events: auto; }

    .row { display: flex; align-items: center; gap: 6px; }

    .pill {
      position: relative; overflow: hidden; isolation: isolate;
      display: inline-flex; align-items: center; gap: 10px;
      height: 48px; padding: 0 18px 0 12px; border-radius: 999px;
      border: 1px solid rgba(255,255,255,.7);
      background: var(--glass);
      -webkit-backdrop-filter: saturate(180%) blur(22px); backdrop-filter: saturate(180%) blur(22px);
      box-shadow: var(--shadow), inset 0 1px 0 rgba(255,255,255,.75);
      color: var(--ink); font: inherit; font-weight: 600; cursor: pointer;
      transition: transform 420ms var(--spring), box-shadow 320ms var(--ease), background-color 200ms var(--ease), padding 420ms var(--spring);
      -webkit-tap-highlight-color: transparent;
    }
    .pill::before {
      content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit;
      background:
        radial-gradient(120% 140% at 0% 0%, rgba(232,137,106,.22), transparent 55%),
        radial-gradient(90% 120% at 100% 100%, rgba(59,63,143,.10), transparent 60%);
    }
    .pill:hover { transform: translateY(-2px); box-shadow: var(--shadow-lift), inset 0 1px 0 rgba(255,255,255,.75); }
    .pill:active { transform: translateY(0) scale(.97); transition-duration: 120ms; }
    .pill:focus-visible { outline: none; box-shadow: var(--shadow), 0 0 0 3px rgba(217,119,87,.45); }
    .pill[aria-busy="true"] { cursor: progress; }
    .pill[disabled] { cursor: default; }

    .mark { display: inline-flex; width: 26px; height: 26px; flex: none; border-radius: 8px;
      box-shadow: 0 2px 6px -1px rgba(196,103,63,.45), inset 0 0 0 .5px rgba(255,255,255,.3);
      transition: transform 520ms var(--spring); }
    .mark svg { width: 26px; height: 26px; display: block; }
    .pill:hover .mark { transform: rotate(-6deg) scale(1.04); }

    .label { white-space: nowrap; font-size: 14px; }
    .label-wrap { position: relative; display: inline-grid; }
    .label-wrap > span { grid-area: 1 / 1; transition: opacity 200ms var(--ease), transform 460ms var(--spring); }
    .label-wrap > .out { opacity: 0; transform: translateY(-8px); }

    .status-dot { width: 18px; height: 18px; display: none; align-items: center; justify-content: center;
      border-radius: 999px; color: #fff; flex: none; }
    .status-dot svg { width: 12px; height: 12px; stroke-width: 2.4; }
    [data-state="done"] .status-dot { display: inline-flex; background: var(--success); animation: pop 520ms var(--spring); }
    [data-state="error"] .status-dot { display: inline-flex; background: var(--critical); animation: pop 520ms var(--spring); }
    [data-state="done"] .mark, [data-state="error"] .mark { display: none; }

    /* Progress: a soft clay sheen sweeping the pill, never a bare spinner. */
    .sheen { position: absolute; inset: 0; z-index: -1; opacity: 0; transition: opacity 200ms var(--ease); border-radius: inherit;
      background: linear-gradient(100deg, transparent 20%, rgba(217,119,87,.20) 45%, rgba(255,255,255,.55) 52%, rgba(217,119,87,.16) 60%, transparent 80%);
      background-size: 220% 100%; }
    [data-state="reading"] .sheen, [data-state="sending"] .sheen { opacity: 1; animation: sweep 1.3s linear infinite; }
    .bar { position: absolute; left: 14px; right: 14px; bottom: 5px; height: 2px; border-radius: 2px; overflow: hidden; opacity: 0;
      background: rgba(217,119,87,.16); transition: opacity 200ms var(--ease); }
    .bar::after { content: ""; position: absolute; inset: 0; transform-origin: left; transform: scaleX(0);
      background: linear-gradient(90deg, var(--clay), #E8896A); border-radius: inherit; transition: transform 900ms var(--ease); }
    [data-state="reading"] .bar, [data-state="sending"] .bar { opacity: 1; }
    [data-state="reading"] .bar::after { transform: scaleX(.38); }
    [data-state="sending"] .bar::after { transform: scaleX(.82); }

    .close {
      width: 30px; height: 30px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center;
      border: 1px solid rgba(255,255,255,.7); background: var(--glass); color: var(--ink-2); cursor: pointer; padding: 0;
      -webkit-backdrop-filter: saturate(180%) blur(22px); backdrop-filter: saturate(180%) blur(22px);
      box-shadow: var(--shadow); opacity: 0; transform: scale(.8);
      transition: opacity 200ms var(--ease), transform 420ms var(--spring), color 160ms var(--ease);
    }
    .df:hover .close, .close:focus-visible { opacity: 1; transform: none; }
    .close:hover { color: var(--ink); }
    .close:focus-visible { outline: none; box-shadow: var(--shadow), 0 0 0 3px rgba(217,119,87,.45); }

    /* Collapsed: just the mark, tucked at the edge. */
    .df[data-collapsed="true"] .label-wrap, .df[data-collapsed="true"] .close { display: none; }
    .df[data-collapsed="true"] .pill { padding: 0 10px; width: 48px; justify-content: center; }

    .card {
      width: 320px; padding: 16px; border-radius: 18px; position: relative; overflow: hidden;
      border: 1px solid rgba(255,255,255,.7); background: rgba(255,253,249,.82);
      -webkit-backdrop-filter: saturate(180%) blur(24px); backdrop-filter: saturate(180%) blur(24px);
      box-shadow: var(--shadow-lift), inset 0 1px 0 rgba(255,255,255,.8);
      transform-origin: bottom right; opacity: 0; transform: translateY(10px) scale(.94); pointer-events: none;
      transition: opacity 220ms var(--ease), transform 560ms var(--spring);
    }
    .card::before { content: ""; position: absolute; inset: 0; pointer-events: none;
      background: radial-gradient(80% 60% at 100% 0%, rgba(232,137,106,.16), transparent 70%),
                  radial-gradient(60% 50% at 0% 100%, rgba(59,63,143,.07), transparent 70%); }
    .card[data-open="true"] { opacity: 1; transform: none; pointer-events: auto; }
    .card[hidden] { display: none; }
    .card-body { position: relative; display: flex; gap: 12px; align-items: flex-start; }
    .thumb { width: 52px; height: 52px; flex: none; border-radius: 12px; object-fit: cover; background: #EFE8DC;
      box-shadow: inset 0 0 0 1px var(--line); }
    .thumb[hidden] { display: none; }
    .eyebrow { font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--success); margin: 0 0 2px; }
    .card[data-tone="error"] .eyebrow { color: var(--critical); }
    .title { margin: 0; font-size: 14px; font-weight: 600; color: var(--ink); line-height: 1.35;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .meta { margin: 4px 0 0; font-size: 13px; color: var(--ink-2); font-weight: 450; overflow-wrap: anywhere; }
    .actions { position: relative; display: flex; gap: 8px; margin-top: 14px; }
    .btn { flex: 1; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 14px;
      border-radius: 10px; border: 1px solid var(--line); background: rgba(255,255,255,.7); color: var(--ink);
      font: inherit; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer;
      transition: transform 360ms var(--spring), background-color 160ms var(--ease), box-shadow 200ms var(--ease); }
    .btn:hover { background: #fff; }
    .btn:active { transform: scale(.97); transition-duration: 100ms; }
    .btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(217,119,87,.45); }
    .btn.primary { flex: 1.6; background: linear-gradient(180deg, #DE8262, var(--clay)); border-color: transparent; color: #fff;
      box-shadow: 0 1px 0 rgba(255,255,255,.25) inset, 0 6px 14px -6px rgba(196,103,63,.7); }
    .btn.primary:hover { background: linear-gradient(180deg, #D97757, var(--clay-deep)); }
    .btn[hidden] { display: none; }

    @keyframes sweep { from { background-position: 120% 0; } to { background-position: -120% 0; } }
    @keyframes pop { 0% { transform: scale(.4); } 100% { transform: scale(1); } }

    @media (prefers-color-scheme: dark) {
      .df { --ink: #F2EFE8; --ink-2: #B8B3A8; --ink-3: #8C877D; --line: rgba(242,239,232,.10); --glass: rgba(38,36,33,.72);
        --shadow: 0 1px 1px rgba(0,0,0,.3), 0 12px 32px -10px rgba(0,0,0,.6); --shadow-lift: 0 1px 1px rgba(0,0,0,.3), 0 20px 44px -12px rgba(0,0,0,.7); }
      .pill, .close { border-color: rgba(255,255,255,.08); box-shadow: var(--shadow), inset 0 1px 0 rgba(255,255,255,.06); }
      .card { background: rgba(38,36,33,.86); border-color: rgba(255,255,255,.08); box-shadow: var(--shadow-lift), inset 0 1px 0 rgba(255,255,255,.06); }
      .thumb { background: #2A2825; }
      .btn { background: rgba(255,255,255,.06); }
      .btn:hover { background: rgba(255,255,255,.12); }
      .eyebrow { color: #5BC29A; }
      .card[data-tone="error"] .eyebrow { color: #E77B72; }
    }
    @media (prefers-reduced-motion: reduce) {
      .df, .pill, .mark, .close, .card, .btn, .label-wrap > span, .bar::after { transition-property: opacity, background-color, box-shadow, color !important; }
      .df, .card, .close { transform: none !important; }
      .pill:hover, .pill:active, .pill:hover .mark, .btn:active { transform: none !important; }
      .label-wrap > .out { transform: none; }
      [data-state] .sheen { animation: none !important; opacity: .6; background-position: 50% 0; }
      .status-dot { animation: none !important; }
    }
    @media (max-width: 520px) { .df { right: 12px; bottom: 12px; } .card { width: calc(100vw - 24px); } }
    @media print { .df { display: none; } }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `;

  // --- DOM ------------------------------------------------------------------

  const host = document.createElement("dropflow-importer");
  // CSSOM writes (not style attributes or <style> text) so strict page CSPs
  // that forbid inline styles can't strip the button's design.
  host.style.cssText = "all: initial; position: fixed; z-index: 2147483646;";
  const shadow = host.attachShadow({ mode: "closed" });
  let adopted = false;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLES);
    shadow.adoptedStyleSheets = [sheet];
    adopted = true;
  } catch (_) {
    adopted = false;
  }
  shadow.innerHTML = `
    ${adopted ? "" : `<style>${STYLES}</style>`}
    <div class="df" data-state="idle" data-visible="false" data-collapsed="false">
      <section class="card" hidden role="dialog" aria-labelledby="df-card-title" aria-describedby="df-card-meta">
        <div class="card-body">
          <img class="thumb" alt="" hidden referrerpolicy="no-referrer" />
          <div>
            <p class="eyebrow"></p>
            <p class="title" id="df-card-title"></p>
            <p class="meta" id="df-card-meta"></p>
          </div>
        </div>
        <div class="actions">
          <button class="btn secondary" type="button" data-action="dismiss">Done</button>
          <a class="btn primary" data-action="edit" target="_blank" rel="noopener noreferrer" hidden><span data-label>Edit in DropFlow</span> ${icon("arrow", 14)}</a>
          <button class="btn primary" type="button" data-action="settings" hidden>Connect store</button>
          <button class="btn primary" type="button" data-action="retry" hidden>Try again</button>
        </div>
      </section>
      <div class="row">
        <button class="close" type="button" aria-label="Minimise DropFlow button">${icon("close", 14)}</button>
        <button class="pill" type="button" aria-describedby="df-live">
          <span class="sheen" aria-hidden="true"></span>
          <span class="mark">${MARK_SVG}</span>
          <span class="status-dot" aria-hidden="true"></span>
          <span class="label-wrap"><span class="label in">${LABELS.idle}</span></span>
          <span class="bar" aria-hidden="true"></span>
        </button>
      </div>
      <span id="df-live" class="sr" role="status" aria-live="polite"></span>
    </div>`;

  const $ = (sel) => shadow.querySelector(sel);
  const dock = $(".df");
  const pill = $(".pill");
  const closeBtn = $(".close");
  const labelWrap = $(".label-wrap");
  const statusDot = $(".status-dot");
  const live = $("#df-live");
  const card = $(".card");
  const thumb = $(".thumb");
  const eyebrow = $(".eyebrow");
  const cardTitle = $(".title");
  const cardMeta = $(".meta");
  const editLink = $('[data-action="edit"]');
  const editLabel = editLink.querySelector("[data-label]");
  const settingsBtn = $('[data-action="settings"]');
  const retryBtn = $('[data-action="retry"]');
  const dismissBtn = $('[data-action="dismiss"]');

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let state = "idle";

  function setLabel(text) {
    const current = labelWrap.querySelector(".in");
    if (current && current.textContent === text) return;
    const next = document.createElement("span");
    next.className = "label out";
    next.textContent = text;
    labelWrap.appendChild(next);
    // Force layout so the transition runs from the "out" position.
    void next.offsetWidth;
    next.className = "label in";
    if (current) {
      current.className = "label out";
      setTimeout(() => current.remove(), reducedMotion.matches ? 0 : 420);
    }
  }

  function setState(next, detail = {}) {
    state = next;
    dock.dataset.state = next;
    const busy = next === "reading" || next === "sending";
    pill.setAttribute("aria-busy", busy ? "true" : "false");
    statusDot.innerHTML = next === "done" ? icon("check", 12) : next === "error" ? icon("alert", 12) : "";
    setLabel(LABELS[next] || LABELS.idle);
    live.textContent =
      next === "done"
        ? `Added ${detail.title || "product"} to your DropFlow import list.`
        : next === "error"
          ? detail.error || LABELS.error
          : busy
            ? `${LABELS[next]}…`
            : "";
    if (next === "done" || next === "error") {
      if (dock.dataset.collapsed === "true") dock.dataset.collapsed = "false";
      openCard(next, detail);
    } else {
      closeCard();
    }
  }

  function openCard(kind, detail) {
    card.dataset.tone = kind;
    eyebrow.textContent = kind === "done" ? "Added to import list" : "Import didn't finish";
    cardTitle.textContent = kind === "done" ? String(detail.title || "Product") : ERROR_TITLES[detail.code] || ERROR_TITLES.default;

    if (kind === "done") {
      const count = Number(detail.variants) || 0;
      cardMeta.textContent =
        count > 1 ? `${count} variants ready to price and push.` : "Ready to price and push to your store.";
      const img = String(detail.image || "");
      if (/^https:\/\//i.test(img)) {
        thumb.src = img;
        thumb.hidden = false;
      } else {
        thumb.hidden = true;
        thumb.removeAttribute("src");
      }
    } else {
      cardMeta.textContent = String(detail.error || "Nothing was added. You can try again.");
      thumb.hidden = true;
    }

    // Done: link to the product in DropFlow. Plan limit: link to the Plan page instead.
    const upgradeUrl = kind === "error" && detail.code === "plan_limit" ? String(detail.upgradeUrl || "") : "";
    const linkUrl = kind === "done" ? String(detail.editUrl || "") : upgradeUrl;
    const canEdit = /^https:\/\//i.test(linkUrl);
    editLink.hidden = !canEdit;
    if (canEdit) editLink.href = linkUrl;
    else editLink.removeAttribute("href");
    editLabel.textContent = kind === "done" ? "Edit in DropFlow" : "See plans";
    const needsSettings = kind === "error" && (detail.code === "not_configured" || detail.code === "auth");
    settingsBtn.hidden = !needsSettings;
    retryBtn.hidden =
      kind !== "error" || needsSettings || detail.code === "busy" || detail.code === "plan_limit";

    card.hidden = false;
    requestAnimationFrame(() => {
      card.dataset.open = "true";
      const focusTarget = canEdit ? editLink : needsSettings ? settingsBtn : !retryBtn.hidden ? retryBtn : dismissBtn;
      if (document.activeElement === host) focusTarget.focus({ preventScroll: true });
    });
  }

  function closeCard() {
    if (card.hidden) return;
    card.dataset.open = "false";
    setTimeout(() => {
      if (card.dataset.open !== "true") card.hidden = true;
    }, reducedMotion.matches ? 0 : 260);
  }

  function startImport() {
    if (state === "reading" || state === "sending") return;
    if (dock.dataset.collapsed === "true") {
      setCollapsed(false);
      return;
    }
    setState("reading");
    chrome.runtime
      .sendMessage({ type: "dropflow:import" })
      .then((result) => {
        if (!result) return setState("error", { error: "DropFlow didn't answer. Reload the page and try again." });
        // The worker also pushes progress messages; the final answer wins.
        if (result.ok) setState("done", result);
        else if (result.code !== "busy") setState("error", result);
      })
      .catch(() => setState("error", { error: "The extension was updated. Reload this page to keep importing." }));
  }

  function setCollapsed(collapsed) {
    dock.dataset.collapsed = collapsed ? "true" : "false";
    pill.setAttribute("aria-label", collapsed ? "Show DropFlow import button" : LABELS.idle);
    if (!collapsed) pill.removeAttribute("aria-label");
    chrome.storage.local.set({ pillCollapsed: collapsed }).catch(() => undefined);
    if (collapsed) closeCard();
  }

  pill.addEventListener("click", startImport);
  retryBtn.addEventListener("click", startImport);
  closeBtn.addEventListener("click", () => setCollapsed(true));
  dismissBtn.addEventListener("click", () => {
    closeCard();
    if (state !== "reading" && state !== "sending") setState("idle");
    pill.focus({ preventScroll: true });
  });
  settingsBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "dropflow:open-settings" }).catch(() => undefined);
  });
  editLink.addEventListener("click", () => setTimeout(closeCard, 150));
  shadow.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && card.dataset.open === "true") {
      e.stopPropagation();
      dismissBtn.click();
    }
  });

  // Progress pushed by the service worker (also covers imports started from the popup).
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== chrome.runtime.id || !message || message.type !== "dropflow:state") return;
    if (!["reading", "sending", "done", "error"].includes(message.state)) return;
    if (message.state === "error" && message.code === "busy") return;
    setState(message.state, message);
  });

  // --- Visibility (Temu is a single-page app, so the URL changes in place) --

  let mounted = false;
  function sync() {
    const show = isProductPage();
    if (show && !mounted) {
      (document.body || document.documentElement).appendChild(host);
      mounted = true;
      requestAnimationFrame(() => requestAnimationFrame(() => (dock.dataset.visible = "true")));
    } else if (!show && mounted) {
      dock.dataset.visible = "false";
      host.remove();
      mounted = false;
      setState("idle");
    }
  }

  let lastHref = location.href;
  const watch = () => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    if (state === "done" || state === "error") setState("idle");
    sync();
  };
  window.addEventListener("popstate", watch);
  setInterval(watch, 1000);

  chrome.storage.local
    .get("pillCollapsed")
    .then(({ pillCollapsed }) => setCollapsed(Boolean(pillCollapsed)))
    .catch(() => undefined)
    .finally(sync);
})();
