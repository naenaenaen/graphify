// Shared pieces for the listing feature images: icon sprite, app window
// chrome and sidebar nav. Plain script so the pages open straight from disk.
(function () {
  var ICONS = {
    import: '<path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5"/><path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/>',
    home: '<path d="M4 10.5 12 4l8 6.5V19a2 2 0 0 1-2 2h-3.5v-6h-5v6H6a2 2 0 0 1-2-2z"/>',
    box: '<path d="M4 7.5 12 3.5l8 4v9l-8 4-8-4z"/><path d="m4 7.5 8 4 8-4M12 11.5v9"/>',
    cart: '<path d="M3 4h2.2l2.1 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.2L20.5 8H6"/><circle cx="9.5" cy="20" r="1.1"/><circle cx="17" cy="20" r="1.1"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="m7.5 15 3.5-4 3 2.5 5-6.5"/>',
    sparkle: '<path d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5z"/><path d="M18.5 16.5c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    truck: '<path d="M3 6.5h11v9H3zM14 10h4l3 3v2.5h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.4L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.6 4.4L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
    arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    bulk: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h8M8 15h5"/>',
  };

  function icon(name, extra) {
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"' +
      (extra || "") + ">" + (ICONS[name] || "") + "</svg>"
    );
  }
  window.dfIcon = icon;

  var NAV = [
    ["home", "home", "Dashboard"],
    ["sparkle", "discover", "Discover"],
    ["import", "import", "Import list"],
    ["box", "products", "Products"],
    ["cart", "orders", "Orders"],
    ["chart", "analytics", "Analytics"],
    ["settings", "settings", "Settings"],
  ];

  function render() {
    document.querySelectorAll("[data-icon]").forEach(function (el) {
      el.outerHTML = icon(el.getAttribute("data-icon"), el.getAttribute("data-attrs") || "");
    });
    document.querySelectorAll(".df-l-window[data-active]").forEach(function (win) {
      var active = win.getAttribute("data-active");
      var crumb = win.getAttribute("data-crumb") || "";
      var main = win.innerHTML;
      var nav = NAV.map(function (n) {
        return '<a class="' + (n[1] === active ? "on" : "") + '">' + icon(n[0]) + n[2] + "</a>";
      }).join("");
      win.innerHTML =
        '<div class="df-l-chrome"><div class="df-l-dots"><span></span><span></span><span></span></div>' +
        '<div class="df-l-crumb"><img src="../../../public/brand/icon.svg" alt=""><b>DropFlow</b>' +
        (crumb ? '<span class="faint">/</span>' + crumb : "") + "</div></div>" +
        '<div class="df-l-body"><nav class="df-l-nav">' + nav + '</nav><div class="df-l-main">' + main + "</div></div>";
    });
    document.querySelectorAll(".df-l-points li").forEach(function (li) {
      li.insertAdjacentHTML(
        "afterbegin",
        '<svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="13" fill="#D97757" fill-opacity=".14"/><path d="m8.2 13.3 3.2 3.2 6.4-7" fill="none" stroke="#C4673F" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      );
    });
    document.querySelectorAll(".df-l-bg").forEach(function (bg) {
      bg.innerHTML =
        '<div class="df-l-bg__aurora"></div><div class="df-l-bg__wash"></div><div class="df-l-bg__contours"></div><div class="df-l-bg__grain"></div>';
    });
    document.documentElement.setAttribute("data-ready", "1");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render);
  else render();
})();
