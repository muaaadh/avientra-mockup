/* ==========================================================================
   Avientra — shared UI: floating nav, mobile menu, footer, icons, reveal.
   Usage on every page:
     <header data-site-nav data-active="home|track|console"></header>
     ...
     <footer data-site-footer></footer>
     <script src="assets/js/common.js"></script>
   ========================================================================== */
(function (global) {
  "use strict";

  var CONTACT = {
    phoneDisplay: "+960 786 2534",
    phoneHref: "tel:+9607862534",
    instagram: "https://www.instagram.com/avientra_maldives/",
    igHandle: "@avientra_maldives",
    city: "Malé, Maldives"
  };

  /* ---------- logo ---------- */
  /** Inline logo mark. a = first two strokes, b = third stroke. */
  function mark(opts) {
    opts = opts || {};
    var a = opts.a || "currentColor", b = opts.b || "#FF5B1F", cls = opts.className ? ' class="' + opts.className + '"' : "";
    return '<svg' + cls + ' viewBox="0 0 370 158" aria-hidden="true" focusable="false">' +
      '<path fill="' + a + '" d="M0 158h48L143 0H95z"/>' +
      '<path fill="' + a + '" d="M120 68h46l54 90h-46z"/>' +
      '<path fill="' + b + '" d="M226 158h48L369 0h-48z"/></svg>';
  }

  /* ---------- icons (24px, stroke) ---------- */
  var ICONS = {
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/>',
    message: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
    ship: '<path d="M3 14h18l-2.6 5.2a1.5 1.5 0 0 1-1.3.8H6.9a1.5 1.5 0 0 1-1.3-.8z"/><path d="M6 14V9h9v5M9 9V5h3"/><path d="M17 11h2"/>',
    package: '<path d="M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7z"/><path d="M3.3 7 12 12l8.7-5M12 22V12M7.5 4.2l9 5.2"/>',
    container: '<rect x="2.5" y="6" width="19" height="12" rx="1"/><path d="M6 9v6M9.5 9v6M13 9v6M16.5 9v6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
    truck: '<rect x="1.5" y="4" width="14" height="12" rx="1"/><path d="M15.5 8.5h4l3 3.5V16h-7z"/><circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="18.5" r="2"/>',
    anchor: '<circle cx="12" cy="5" r="2.5"/><path d="M12 22V7.5M5 12H2a10 10 0 0 0 20 0h-3"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
    grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'
  };
  /** icon("arrow", "arrow") -> inline SVG string */
  function icon(name, className) {
    var body = ICONS[name] || "";
    return '<svg' + (className ? ' class="' + className + '"' : "") + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + "</svg>";
  }

  /* ---------- nav ---------- */
  function navLinks(onHome) {
    var p = onHome ? "" : "index.html";
    return [
      { href: p + "#services", label: "Services" },
      { href: p + "#routes", label: "Routes" },
      { href: p + "#tracking", label: "Live tracking" },
      { href: p + "#process", label: "Process" },
      { href: p + "#faq", label: "FAQ" }
    ];
  }

  function renderNav(host) {
    var active = host.getAttribute("data-active") || "home";
    var onHome = active === "home";
    var links = navLinks(onHome);
    var trackCurrent = active === "track" ? ' aria-current="page"' : "";

    host.innerHTML =
      '<nav class="site-nav" aria-label="Main">' +
        '<a class="site-nav__brand" href="' + (onHome ? "#top" : "index.html") + '" aria-label="Avientra home">' +
          mark({ a: "#F4F2EC" }) + '<span class="site-nav__word">AVIENTRA</span>' +
        "</a>" +
        '<div class="site-nav__links">' +
          links.map(function (l) { return '<a href="' + l.href + '">' + l.label + "</a>"; }).join("") +
        "</div>" +
        '<div class="site-nav__actions">' +
          '<a class="btn btn--sm btn--ghost is-dark site-nav__track" href="track.html"' + trackCurrent + ">" + icon("search") + "<span>Track</span></a>" +
          '<a class="btn btn--sm btn--quote" href="' + (onHome ? "" : "index.html") + '#contact">Get a quote</a>' +
          '<button class="site-nav__menu" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu"><span></span></button>' +
        "</div>" +
      "</nav>" +
      '<div class="mobile-menu" id="mobile-menu" aria-hidden="true">' +
        "<div>" +
          links.map(function (l) { return '<a class="mm-link" href="' + l.href + '">' + l.label + "</a>"; }).join("") +
          '<a class="mm-link" href="track.html">Track a shipment</a>' +
        "</div>" +
        '<div class="mobile-menu__foot">' +
          '<a class="btn" href="' + (onHome ? "" : "index.html") + '#contact">Get a quote ' + icon("arrow", "arrow") + "</a>" +
          '<a class="btn btn--ghost is-dark" href="' + CONTACT.phoneHref + '">' + icon("phone") + " " + CONTACT.phoneDisplay + "</a>" +
        "</div>" +
      "</div>";

    var btn = host.querySelector(".site-nav__menu");
    var menu = host.querySelector(".mobile-menu");
    function setOpen(open) {
      document.documentElement.classList.toggle("nav-open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      menu.setAttribute("aria-hidden", String(!open));
      document.body.style.overflow = open ? "hidden" : "";
    }
    btn.addEventListener("click", function () { setOpen(!document.documentElement.classList.contains("nav-open")); });
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) setOpen(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
    global.matchMedia("(min-width: 901px)").addEventListener("change", function (e) { if (e.matches) setOpen(false); });
  }

  /* ---------- footer ---------- */
  function renderFooter(host) {
    var onHome = !!document.querySelector('[data-site-nav][data-active="home"]');
    var p = onHome ? "" : "index.html";
    var year = new Date().getFullYear();
    host.className = (host.className + " site-footer").trim();
    host.innerHTML =
      '<div class="wrap">' +
        '<div class="site-footer__top">' +
          '<div class="site-footer__brand">' +
            '<a href="' + (onHome ? "#top" : "index.html") + '" style="display:inline-flex;align-items:center;gap:14px" aria-label="Avientra home">' + mark({ a: "#F4F2EC" }) + '<span class="site-nav__word" style="font-size:18px">AVIENTRA</span></a>' +
            "<p>Your cargo partner into the Maldives. Bulk containers from China, India, Indonesia and beyond. Freight, customs and delivery under one roof.</p>" +
          "</div>" +
          "<div><h4>Services</h4><ul>" +
            '<li><a href="' + p + '#services">Sea freight</a></li>' +
            '<li><a href="' + p + '#services">Customs clearance</a></li>' +
            '<li><a href="' + p + '#services">Door-to-door delivery</a></li>' +
            '<li><a href="track.html">Track a shipment</a></li>' +
          "</ul></div>" +
          "<div><h4>Company</h4><ul>" +
            '<li><a href="' + p + '#routes">Routes</a></li>' +
            '<li><a href="' + p + '#process">How it works</a></li>' +
            '<li><a href="' + p + '#faq">FAQ</a></li>' +
            '<li><a href="console.html">Staff console</a></li>' +
          "</ul></div>" +
          "<div><h4>Talk to us</h4><ul>" +
            '<li><a href="' + CONTACT.phoneHref + '">' + CONTACT.phoneDisplay + "</a></li>" +
            '<li><a href="' + CONTACT.instagram + '" target="_blank" rel="noopener">' + CONTACT.igHandle + '<span class="sr-only"> (opens in a new tab)</span></a></li>' +
            "<li>" + CONTACT.city + "</li>" +
          "</ul></div>" +
        "</div>" +
        '<div class="site-footer__bottom"><span>© ' + year + ' Avientra. All rights reserved.</span><span>Demo build by Dheemi</span></div>' +
      "</div>" +
      '<div class="site-footer__word" aria-hidden="true">Avientra</div>';
  }

  /* ---------- reveal on scroll ---------- */
  function initReveal(root) {
    var els = (root || document).querySelectorAll("[data-reveal]:not(.is-in)");
    if (!("IntersectionObserver" in global)) { els.forEach(function (el) { el.classList.add("is-in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- tiny DOM helpers ---------- */
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  /** toast("Saved") — small confirmation bubble, bottom centre. */
  function toast(message) {
    var t = document.createElement("div");
    t.className = "av-toast";
    t.setAttribute("role", "status");
    t.textContent = message;
    Object.assign(t.style, {
      position: "fixed", left: "50%", bottom: "24px", transform: "translate(-50%, 20px)", zIndex: 300,
      background: "#06122a", color: "#f4f2ec", padding: "12px 18px", borderRadius: "999px",
      font: "500 14px/1.2 Geist, sans-serif", boxShadow: "0 10px 30px rgba(6,18,42,.25), inset 0 0 0 1px rgba(244,242,236,.12)",
      opacity: "0", transition: "opacity .3s, transform .3s"
    });
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.style.opacity = "1"; t.style.transform = "translate(-50%, 0)"; });
    setTimeout(function () { t.style.opacity = "0"; t.style.transform = "translate(-50%, 20px)"; setTimeout(function () { t.remove(); }, 350); }, 2400);
  }

  function boot() {
    qsa("[data-site-nav]").forEach(renderNav);
    qsa("[data-site-footer]").forEach(renderFooter);
    qsa("[data-icon]").forEach(function (el) { el.innerHTML = icon(el.getAttribute("data-icon"), el.getAttribute("data-icon-class")); });
    initReveal();
  }

  global.Avientra = { CONTACT: CONTACT, mark: mark, icon: icon, initReveal: initReveal, qs: qs, qsa: qsa, toast: toast };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
