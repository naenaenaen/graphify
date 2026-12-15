// DropFlow Importer popup (also served as the options page in a full tab).

"use strict";

const $ = (id) => document.getElementById(id);

const els = {
  app: document.querySelector(".app"),
  connectionLabel: $("connection-label"),
  pageSource: $("page-source"),
  pageSourceLabel: $("page-source-label"),
  pageTitle: $("page-title"),
  pageHint: $("page-hint"),
  importButton: $("import-button"),
  importLabel: $("import-label"),
  result: $("result"),
  resultThumb: $("result-thumb"),
  resultEyebrow: $("result-eyebrow"),
  resultTitle: $("result-title"),
  resultEdit: $("result-edit"),
  recent: $("recent"),
  recentList: $("recent-list"),
  connect: $("connect"),
  connectSub: $("connect-sub"),
  form: $("connect-form"),
  appUrl: $("app-url"),
  token: $("token"),
  reveal: $("reveal"),
  formMessage: $("form-message"),
  testButton: $("test-button"),
  saveButton: $("save-button"),
};

const SOURCE_LABEL = { aliexpress: "AliExpress", alibaba: "Alibaba", temu: "Temu", other: "Other site" };
const PRODUCT_PATTERNS = {
  aliexpress: { host: /(^|\.)aliexpress\.[a-z.]+$/i, path: /\/item\/[^/]*\d{6,}\.html/i },
  alibaba: { host: /(^|\.)alibaba\.com$/i, path: /\/product-detail\//i },
  temu: { host: /(^|\.)temu\.com$/i, path: /-g-\d{6,}\.html|[?&]goods_id=\d{6,}/i },
};
const BUSY_LABEL = { reading: "Reading product", sending: "Sending to DropFlow" };

let activeTab = null;
let connected = false;
let importing = false;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const send = (message) => chrome.runtime.sendMessage(message);

function setBusy(button, busy) {
  button.setAttribute("aria-busy", busy ? "true" : "false");
  button.disabled = busy;
}

function formMessage(text, tone) {
  els.formMessage.textContent = text || "";
  if (tone) els.formMessage.dataset.tone = tone;
  else delete els.formMessage.dataset.tone;
}

function setConnection(state, label) {
  els.app.dataset.connected = state;
  els.connectionLabel.textContent = label;
  connected = state === "yes";
  updateImportButton();
}

function classify(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { kind: "restricted" };
    for (const [source, p] of Object.entries(PRODUCT_PATTERNS)) {
      if (p.host.test(u.hostname)) {
        return { kind: p.path.test(u.pathname + u.search) ? "product" : "marketplace", source };
      }
    }
    return { kind: "web", source: "other" };
  } catch (_) {
    return { kind: "restricted" };
  }
}

function relativeTime(ts) {
  const diff = Math.max(0, Date.now() - Number(ts || 0));
  const min = Math.round(diff / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

/** "Product name - AliExpress 44" -> "Product name" */
const cleanTitle = (t) =>
  String(t)
    .replace(/\s*[-|–]\s*(AliExpress|Alibaba(\.com)?|Temu)\b.*$/i, "")
    .replace(/^(Temu|Alibaba\.com)\s*[-|]\s*/i, "")
    .trim();

const httpsOnly = (v) => (/^https:\/\//i.test(String(v || "")) ? String(v) : "");

// ---------------------------------------------------------------------------
// Page card
// ---------------------------------------------------------------------------

function updateImportButton() {
  const info = activeTab ? classify(activeTab.url || "") : { kind: "restricted" };
  const importable = info.kind === "product" || info.kind === "web" || info.kind === "marketplace";
  els.importButton.disabled = importing || !connected || !importable;
}

function renderPage() {
  const info = activeTab ? classify(activeTab.url || "") : { kind: "restricted" };
  const source = info.source || "other";
  els.pageSource.dataset.source = source;
  els.pageSourceLabel.textContent = info.kind === "restricted" ? "Unavailable" : SOURCE_LABEL[source];

  const title = activeTab && activeTab.title ? cleanTitle(activeTab.title) : "";
  els.pageTitle.textContent = info.kind === "restricted" ? "No product page open" : title || "Untitled page";

  if (info.kind === "restricted") {
    els.pageHint.textContent = "Open a product on AliExpress, Alibaba or Temu, then open DropFlow again.";
  } else if (info.kind === "marketplace") {
    els.pageHint.textContent = "This looks like a search or store page. Open a single product to import it.";
  } else if (info.kind === "web") {
    els.pageHint.textContent = "DropFlow reads the product details this site publishes. Check them before you push.";
  } else {
    els.pageHint.textContent = "";
  }
  updateImportButton();
}

function showResult(kind, detail) {
  els.result.hidden = false;
  els.result.dataset.tone = kind;
  // Restart the entrance animation.
  els.result.style.animation = "none";
  void els.result.offsetWidth;
  els.result.style.animation = "";

  if (kind === "done") {
    els.resultEyebrow.textContent = "Added to import list";
    els.resultTitle.textContent = detail.title || "Product";
    const img = httpsOnly(detail.image);
    els.resultThumb.hidden = !img;
    if (img) els.resultThumb.src = img;
    const edit = httpsOnly(detail.editUrl);
    els.resultEdit.hidden = !edit;
    if (edit) els.resultEdit.href = edit;
  } else {
    els.resultEyebrow.textContent = "Import didn't finish";
    els.resultTitle.textContent = detail.error || "Something went wrong. Try again.";
    els.resultThumb.hidden = true;
    els.resultEdit.hidden = true;
    if (detail.code === "not_configured" || detail.code === "auth") els.connect.open = true;
  }
}

function setImportProgress(state) {
  importing = state === "reading" || state === "sending";
  setBusy(els.importButton, importing);
  els.importLabel.textContent = importing ? BUSY_LABEL[state] : "Import this page";
  if (importing) els.result.hidden = true;
  updateImportButton();
}

async function importPage() {
  if (!activeTab || importing) return;
  setImportProgress("reading");
  try {
    const result = await send({ type: "dropflow:import", tabId: activeTab.id });
    setImportProgress("idle");
    if (!result) return showResult("error", { error: "The extension didn't answer. Try again." });
    if (result.ok) {
      showResult("done", result);
      loadRecent();
    } else if (result.code !== "busy") {
      showResult("error", result);
    }
  } catch (_) {
    setImportProgress("idle");
    showResult("error", { error: "Something went wrong. Try again." });
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || !message || message.type !== "dropflow:popup-state") return;
  if (!activeTab || message.tabId !== activeTab.id) return;
  if (message.state === "reading" || message.state === "sending") setImportProgress(message.state);
});

// ---------------------------------------------------------------------------
// Recent imports
// ---------------------------------------------------------------------------

async function loadRecent() {
  const { recent = [] } = await chrome.storage.local.get("recent");
  const items = Array.isArray(recent) ? recent.filter((r) => r && r.title).slice(0, 4) : [];
  els.recentList.replaceChildren();
  els.recent.hidden = items.length === 0;
  for (const item of items) {
    const li = document.createElement("li");
    li.className = "recent__item";
    const edit = httpsOnly(item.editUrl);
    const row = document.createElement(edit ? "a" : "div");
    if (edit) {
      row.href = edit;
      row.target = "_blank";
      row.rel = "noopener noreferrer";
    } else {
      row.className = "recent__row";
    }
    const thumb = document.createElement("img");
    thumb.className = "recent__thumb";
    thumb.alt = "";
    thumb.referrerPolicy = "no-referrer";
    const img = httpsOnly(item.image);
    if (img) thumb.src = img;
    const title = document.createElement("span");
    title.className = "recent__title";
    title.textContent = String(item.title);
    const time = document.createElement("span");
    time.className = "recent__time";
    time.textContent = relativeTime(item.at);
    row.append(thumb, title, time);
    li.append(row);
    els.recentList.append(li);
  }
}

// ---------------------------------------------------------------------------
// Connection form
// ---------------------------------------------------------------------------

async function validateForm() {
  const answer = await send({ type: "dropflow:normalize", appUrl: els.appUrl.value, token: els.token.value });
  els.appUrl.setAttribute("aria-invalid", answer.appUrl.ok ? "false" : "true");
  els.token.setAttribute("aria-invalid", answer.token.ok ? "false" : "true");
  if (!answer.appUrl.ok) return { ok: false, error: answer.appUrl.error, focus: els.appUrl };
  if (!answer.token.ok) return { ok: false, error: answer.token.error, focus: els.token };
  return { ok: true, appUrl: answer.appUrl.value, token: answer.token.value };
}

async function runTest(button, { save }) {
  const valid = await validateForm();
  if (!valid.ok) {
    formMessage(valid.error, "error");
    valid.focus.focus();
    return;
  }
  setBusy(button, true);
  formMessage(save ? "Saving and checking" : "Checking connection", null);
  try {
    if (save) {
      await chrome.storage.sync.set({ appUrl: valid.appUrl, token: valid.token });
      els.appUrl.value = valid.appUrl;
    }
    const result = await send({ type: "dropflow:test", config: { appUrl: valid.appUrl, token: valid.token } });
    if (result && result.ok) {
      formMessage(
        save ? `Saved. Connected to ${result.shop || "your store"}.` : `Connected to ${result.shop || "your store"}.`,
        "success",
      );
      if (save) {
        setConnection("yes", `Connected to ${result.shop || "your store"}`);
        els.connectSub.textContent = result.shop || "Connected";
        setTimeout(() => (els.connect.open = false), 900);
      }
    } else {
      formMessage((result && result.error) || "Couldn't connect. Check both values.", "error");
      if (save) setConnection("no", "Not connected");
    }
  } catch (_) {
    formMessage("Couldn't run the check. Try again.", "error");
  } finally {
    setBusy(button, false);
  }
}

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  runTest(els.saveButton, { save: true });
});
els.testButton.addEventListener("click", () => runTest(els.testButton, { save: false }));
els.reveal.addEventListener("click", () => {
  const show = els.token.type === "password";
  els.token.type = show ? "text" : "password";
  els.reveal.textContent = show ? "Hide" : "Show";
  els.reveal.setAttribute("aria-pressed", show ? "true" : "false");
  els.reveal.setAttribute("aria-label", show ? "Hide token" : "Show token");
});
for (const input of [els.appUrl, els.token]) {
  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    if (els.formMessage.dataset.tone === "error") formMessage("", null);
  });
}
els.importButton.addEventListener("click", importPage);

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
  // The options page runs in a tab; the toolbar popup has no tab of its own.
  const isPage = await isTabPage();
  if (isPage) document.body.classList.add("is-page");

  const { appUrl = "", token = "" } = await chrome.storage.sync.get(["appUrl", "token"]);
  els.appUrl.value = appUrl;
  els.token.value = token;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  activeTab = tab && !String(tab.url || "").startsWith(chrome.runtime.getURL("")) ? tab : null;
  renderPage();
  loadRecent();

  if (!appUrl || !token) {
    setConnection("no", "Not connected");
    els.connectSub.textContent = "Paste the values from DropFlow Settings.";
    els.connect.open = true;
    return;
  }
  const result = await send({ type: "dropflow:test" }).catch(() => null);
  if (result && result.ok) {
    setConnection("yes", `Connected to ${result.shop || "your store"}`);
    els.connectSub.textContent = result.shop || "Connected";
  } else {
    setConnection("no", result && result.code === "auth" ? "Token needs updating" : "Can't reach DropFlow");
    els.connectSub.textContent = (result && result.error) || "Check the app URL and token.";
    els.connect.open = true;
  }
}

async function isTabPage() {
  try {
    const current = await chrome.tabs.getCurrent();
    return Boolean(current);
  } catch (_) {
    return false;
  }
}

boot();
