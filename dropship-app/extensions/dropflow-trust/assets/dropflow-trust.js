/* DropFlow delivery estimate: recomputes the Liquid-rendered range with the
   shopper's own date (pages are cached) and formats it in the store language.
   Loaded once, deferred, by the delivery-estimate app block. */
(function () {
  "use strict";
  var FORMATS = {
    short: { month: "short", day: "numeric" },
    weekday: { weekday: "short", month: "short", day: "numeric" },
    long: { month: "long", day: "numeric" }
  };

  function addDays(from, days, skipWeekends) {
    var d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    if (!skipWeekends) {
      d.setDate(d.getDate() + days);
      return d;
    }
    var left = days;
    while (left > 0) {
      d.setDate(d.getDate() + 1);
      var dow = d.getDay();
      if (dow !== 0 && dow !== 6) left--;
    }
    return d;
  }

  function iso(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }

  function toInt(v) {
    var n = parseInt(v, 10);
    return isFinite(n) && n >= 0 && n <= 180 ? n : null;
  }

  function render(root) {
    var min = toInt(root.getAttribute("data-min"));
    var max = toInt(root.getAttribute("data-max"));
    if (min === null || max === null) return;
    if (max < min) max = min;
    var skip = root.getAttribute("data-skip-weekends") === "true";
    var opts = FORMATS[root.getAttribute("data-format")] || FORMATS.short;
    var lang = document.documentElement.lang || undefined;
    var fmt;
    try {
      fmt = new Intl.DateTimeFormat(lang, opts);
    } catch (e) {
      fmt = new Intl.DateTimeFormat(undefined, opts);
    }

    var today = new Date();
    var start = addDays(today, min, skip);
    var end = addDays(today, max, skip);
    var same = iso(start) === iso(end);

    var startEl = root.querySelector("[data-dft-start]");
    var endEl = root.querySelector("[data-dft-end]");
    var sepEl = root.querySelector("[data-dft-sep]");
    if (startEl) {
      startEl.textContent = fmt.format(start);
      startEl.setAttribute("datetime", iso(start));
    }
    if (endEl) {
      endEl.textContent = fmt.format(end);
      endEl.setAttribute("datetime", iso(end));
      endEl.hidden = same;
    }
    if (sepEl) sepEl.hidden = same;
    root.setAttribute("data-dft-ready", "");
  }

  function renderAll(scope) {
    var nodes = (scope || document).querySelectorAll("[data-dft-delivery]");
    for (var i = 0; i < nodes.length; i++) render(nodes[i]);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { renderAll(); });
  } else {
    renderAll();
  }
  // Theme editor re-renders sections in place.
  document.addEventListener("shopify:section:load", function (e) { renderAll(e.target); });
  document.addEventListener("shopify:block:select", function (e) { renderAll(e.target.parentNode || document); });
})();
