// DropFlow Importer: extraction entry point.
//
// The service worker injects common.js, generic.js, the marketplace
// extractors and this file into the page's MAIN world, then calls
// window.__dropflowImporter.run(). The result is plain JSON:
//   { ok: true, payload }  or  { ok: false, error }

(function () {
  "use strict";

  const root = window.__dropflowImporter;
  if (!root || !root.util) return;
  const u = root.util;

  function sourceForHost(host) {
    if (/(^|\.)aliexpress\.[a-z.]+$/i.test(host)) return "aliexpress";
    if (/(^|\.)alibaba\.com$/i.test(host)) return "alibaba";
    if (/(^|\.)temu\.com$/i.test(host)) return "temu";
    return "other";
  }

  root.run = async function run() {
    try {
      const source = sourceForHost(location.hostname);
      const extractor = root.extractors[source] || root.extractors.generic;
      let raw = null;
      try {
        raw = await extractor(source);
      } catch (_) {
        // Fall back to structured data if the marketplace state has changed shape.
        raw = root.extractors.generic(source);
      }
      const payload = u.finalize({ ...raw, source });
      if (!payload.title) {
        return { ok: false, error: "No product found on this page. Open a single product page and try again." };
      }
      if (!payload.images.length && !(payload.price > 0)) {
        return {
          ok: false,
          error: "This page doesn't look like a product page. Open the product itself, wait for it to load, and try again.",
        };
      }
      return { ok: true, payload };
    } catch (e) {
      return { ok: false, error: "Couldn't read this page. Reload it and try again." };
    }
  };
})();
