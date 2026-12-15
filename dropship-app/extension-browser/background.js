// DropFlow Importer: service worker.
//
// Owns everything that talks to the network or holds the token:
//   - reads the product from the current tab (MAIN-world extractors, on demand)
//   - POSTs it to <appUrl>/api/extension/import with the Bearer token
//   - tests the connection (GET on the same endpoint)
//   - reports progress to the tab's floating button and to the popup
// The page never sees the token: requests are made from the extension origin,
// which the DropFlow server allows through CORS.

"use strict";

const ENDPOINT = "/api/extension/import";
const TOKEN_PATTERN = /^dfx_[A-Za-z0-9_-]{32}$/;
const REQUEST_TIMEOUT_MS = 25000;
const EXTRACTOR_FILES = [
  "extractors/common.js",
  "extractors/generic.js",
  "extractors/aliexpress.js",
  "extractors/alibaba.js",
  "extractors/temu.js",
  "extractors/run.js",
];
const RECENT_LIMIT = 6;

const inFlight = new Set();

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Normalise an app URL: https only (http allowed for localhost), no trailing slash. */
function normalizeAppUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return { ok: false, error: "Add your DropFlow app URL." };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch (_) {
    return { ok: false, error: "That app URL isn't valid. Copy it from DropFlow Settings." };
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    return { ok: false, error: "The app URL must start with https://." };
  }
  if (url.username || url.password) return { ok: false, error: "Remove the username and password from the app URL." };
  const path = url.pathname.replace(/\/+$/, "");
  return { ok: true, value: `${url.origin}${path}` };
}

function normalizeToken(raw) {
  const value = String(raw || "").trim().replace(/^Bearer\s+/i, "");
  if (!value) return { ok: false, error: "Add your extension token." };
  if (!TOKEN_PATTERN.test(value)) {
    return { ok: false, error: "That token doesn't look right. It starts with dfx_ and is 36 characters long." };
  }
  return { ok: true, value };
}

async function getConfig() {
  const { appUrl = "", token = "" } = await chrome.storage.sync.get(["appUrl", "token"]);
  return { appUrl, token };
}

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

async function callDropflow(appUrl, token, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  let host = appUrl;
  try {
    host = new URL(appUrl).host;
  } catch (_) {
    /* keep raw */
  }
  let res;
  try {
    res = await fetch(appUrl + ENDPOINT, {
      ...init,
      headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) },
      credentials: "omit",
      cache: "no-store",
      signal: ctrl.signal,
    });
  } catch (e) {
    const timedOut = e && e.name === "AbortError";
    return {
      ok: false,
      code: timedOut ? "timeout" : "network",
      error: timedOut
        ? `DropFlow at ${host} took too long to answer. Try again in a moment.`
        : `Couldn't reach DropFlow at ${host}. Check the app URL and your connection.`,
    };
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  const type = res.headers.get("Content-Type") || "";
  if (type.includes("application/json")) {
    try {
      body = await res.json();
    } catch (_) {
      body = null;
    }
  }
  if (!body || typeof body !== "object") {
    return {
      ok: false,
      code: "not_dropflow",
      status: res.status,
      error: `${host} answered, but not like DropFlow. Check that the app URL is the one shown in DropFlow Settings.`,
    };
  }
  if (!res.ok || body.ok !== true) {
    const code =
      res.status === 401 ? "auth" : res.status === 429 ? "rate_limited" : res.status === 402 ? "plan_limit" : "server";
    // 402: the shop's monthly import allowance is used up; the app sends where to upgrade.
    const upgradeUrl =
      code === "plan_limit" && /^https:\/\//i.test(String(body.upgradeUrl || "")) ? String(body.upgradeUrl) : "";
    return {
      ok: false,
      code,
      status: res.status,
      upgradeUrl,
      error: typeof body.error === "string" && body.error ? body.error.slice(0, 300) : `DropFlow answered HTTP ${res.status}.`,
    };
  }
  return { ok: true, status: res.status, body };
}

async function testConnection(override) {
  const stored = await getConfig();
  const url = normalizeAppUrl(override && override.appUrl != null ? override.appUrl : stored.appUrl);
  if (!url.ok) return { ok: false, code: "not_configured", error: url.error };
  const token = normalizeToken(override && override.token != null ? override.token : stored.token);
  if (!token.ok) return { ok: false, code: "not_configured", error: token.error };
  const result = await callDropflow(url.value, token.value, { method: "GET" });
  if (!result.ok) return result;
  const shop = typeof result.body.shop === "string" ? result.body.shop.slice(0, 255) : "";
  return { ok: true, shop };
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function notifyTab(tabId, message) {
  chrome.tabs.sendMessage(tabId, { type: "dropflow:state", ...message }).catch(() => {
    // No floating button on this page (popup import on a non-marketplace site).
  });
  chrome.runtime.sendMessage({ type: "dropflow:popup-state", tabId, ...message }).catch(() => {
    // Popup closed.
  });
}

async function extractFromTab(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", files: EXTRACTOR_FILES });
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: () => {
        const api = window.__dropflowImporter;
        return api && typeof api.run === "function"
          ? api.run()
          : { ok: false, error: "Couldn't start the product reader. Reload the page and try again." };
      },
    });
    const result = injection && injection.result;
    if (!result || typeof result !== "object") {
      return { ok: false, code: "extract", error: "Couldn't read this page. Reload it and try again." };
    }
    return result.ok ? { ok: true, payload: result.payload } : { ok: false, code: "extract", error: String(result.error || "") };
  } catch (e) {
    return {
      ok: false,
      code: "restricted",
      error: "DropFlow can't read this page. Open a product on AliExpress, Alibaba or Temu and try again.",
    };
  }
}

async function rememberImport(entry) {
  const { recent = [] } = await chrome.storage.local.get("recent");
  const next = [entry, ...recent.filter((r) => r && r.id !== entry.id)].slice(0, RECENT_LIMIT);
  await chrome.storage.local.set({ recent: next });
}

async function importTab(tabId) {
  if (inFlight.has(tabId)) return { ok: false, code: "busy", error: "Already importing this page." };
  inFlight.add(tabId);
  try {
    const config = await getConfig();
    const url = normalizeAppUrl(config.appUrl);
    const token = normalizeToken(config.token);
    if (!url.ok || !token.ok) {
      const result = {
        ok: false,
        code: "not_configured",
        error: "Connect your store first: add the app URL and token from DropFlow Settings.",
      };
      notifyTab(tabId, { state: "error", ...result });
      return result;
    }

    notifyTab(tabId, { state: "reading" });
    const extracted = await extractFromTab(tabId);
    if (!extracted.ok) {
      notifyTab(tabId, { state: "error", ...extracted });
      return extracted;
    }

    const payload = extracted.payload;
    notifyTab(tabId, { state: "sending", title: payload.title });
    const body = JSON.stringify(payload);
    const result = await callDropflow(url.value, token.value, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!result.ok) {
      notifyTab(tabId, { state: "error", ...result });
      return result;
    }

    const id = String(result.body.id || "");
    const editUrl = /^https:\/\//i.test(String(result.body.editUrl || "")) ? String(result.body.editUrl) : "";
    const done = {
      ok: true,
      id,
      editUrl,
      title: payload.title,
      image: payload.images[0] || null,
      source: payload.source,
      variants: payload.variants.length,
    };
    await rememberImport({ ...done, at: Date.now() });
    notifyTab(tabId, { state: "done", ...done });
    return done;
  } finally {
    inFlight.delete(tabId);
  }
}

// ---------------------------------------------------------------------------
// Messaging
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only accept messages from this extension's own pages and content scripts.
  if (sender.id !== chrome.runtime.id || !message || typeof message !== "object") return false;

  // Popup and options page (the options page runs in a tab, so sender.tab
  // alone doesn't tell content scripts apart from our own pages).
  const fromExtensionPage = typeof sender.url === "string" && sender.url.startsWith(chrome.runtime.getURL(""));
  const contentTabId = !fromExtensionPage && sender.tab ? sender.tab.id : null;

  const reply = (promise) => {
    promise.then(sendResponse, () =>
      sendResponse({ ok: false, code: "unexpected", error: "Something went wrong. Try again." }),
    );
    return true; // keep the channel open for the async answer
  };

  switch (message.type) {
    case "dropflow:import": {
      const tabId = contentTabId != null ? contentTabId : Number(message.tabId);
      if (!Number.isInteger(tabId)) {
        sendResponse({ ok: false, code: "no_tab", error: "Open a product page first." });
        return false;
      }
      return reply(importTab(tabId));
    }
    case "dropflow:test":
      if (!fromExtensionPage) return false; // only the popup/options page may test with new values
      return reply(testConnection(message.config));
    case "dropflow:normalize":
      if (!fromExtensionPage) return false;
      sendResponse({ appUrl: normalizeAppUrl(message.appUrl), token: normalizeToken(message.token) });
      return false;
    case "dropflow:open-settings":
      chrome.runtime.openOptionsPage().catch(() => undefined);
      sendResponse({ ok: true });
      return false;
    case "dropflow:status":
      return reply(
        getConfig().then((c) => ({
          configured: normalizeAppUrl(c.appUrl).ok && normalizeToken(c.token).ok,
          busy: contentTabId != null ? inFlight.has(contentTabId) : false,
        })),
      );
    default:
      return false;
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== "install") return;
  const { appUrl, token } = await getConfig();
  if (!appUrl || !token) chrome.runtime.openOptionsPage().catch(() => undefined);
});
