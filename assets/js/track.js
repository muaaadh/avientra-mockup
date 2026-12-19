/* ==========================================================================
   Avientra — Track page (customer-facing shipment tracking)
   Needs store.js (window.AvientraStore) and common.js (window.Avientra),
   loaded before this file.

   States rendered into [data-results]:
     intro      static "How tracking works" strip (in the HTML)
     skeleton   brief placeholder while a found shipment renders (240ms)
     not found  unknown or malformed tracking number
     found      summary, route band, milestones, details, help
   Every value that comes from a shipment goes through escapeHtml.
   ========================================================================== */
(function () {
  "use strict";

  var root = document.documentElement;
  var S = window.AvientraStore;
  var A = window.Avientra;

  var form = document.getElementById("track-form");
  var input = document.getElementById("track-id");
  var hint = document.getElementById("track-hint");
  var section = document.getElementById("results");
  var results = document.querySelector("[data-results]");
  var chipsHost = document.querySelector("[data-chips]");
  var demoRow = document.querySelector("[data-demo-row]");

  if (!S || !A || !form || !input || !section || !results) {
    root.classList.remove("t-has-query");
    return;
  }

  var esc = S.escapeHtml;
  var icon = A.icon;
  var CONTACT = A.CONTACT;
  var STAGES = S.STAGES;
  var LAST = STAGES.length - 1;
  var ARRIVED = S.stageIndex("arrived");
  var DELIVERED = S.stageIndex("delivered");
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SKELETON_MS = 240;
  var HINT_DEFAULT = hint ? hint.textContent : "";

  var mqReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  var mqMobile = window.matchMedia("(max-width: 900px)");

  var state = {
    query: "",       // what the visitor typed, trimmed
    id: "",          // normalized tracking number, "" when the input is not one
    snapshot: null,  // JSON of the shipment on screen, for change detection
    progress: 0,     // 0..1 position of the route band on screen
    pending: false,  // skeleton is showing
    token: 0,        // drops stale timers when searches overlap
    chips: null      // last chip markup, to skip needless DOM work
  };

  /* ==========================================================================
     Small helpers
     ========================================================================== */
  function reduced() { return mqReduce.matches; }
  function timeOf(iso) { var t = new Date(iso).getTime(); return isNaN(t) ? 0 : t; }
  function validIso(iso) { return !!iso && !isNaN(new Date(iso).getTime()); }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function pct(f) { return (Math.round(f * 10000) / 100) + "%"; }
  function clip(str, max) { str = String(str || ""); return str.length > max ? str.slice(0, max - 1) + "\u2026" : str; }
  function cssEsc(v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, "\\$&"); }
  function focusQuiet(el) {
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }

  function stageIdxOf(s) {
    var i = S.stageIndex(s && s.status);
    return i < 0 ? 0 : i;
  }

  /** Events oldest first, tolerant of missing or unsorted data. */
  function sortedEvents(s) {
    var list = Array.isArray(s && s.events) ? s.events : [];
    return list
      .map(function (e, i) { return { e: e, i: i }; })
      .filter(function (x) { return x.e && typeof x.e === "object"; })
      .sort(function (a, b) { return (timeOf(a.e.at) - timeOf(b.e.at)) || (a.i - b.i); })
      .map(function (x) { return x.e; });
  }
  function latestEvent(events, code) {
    var found = null;
    events.forEach(function (e) { if (e.code === code) found = e; });
    return found;
  }
  function firstEventFrom(events, minIdx) {
    for (var i = 0; i < events.length; i++) if (S.stageIndex(events[i].code) >= minIdx) return events[i];
    return null;
  }

  /**
   * <span data-rel> keeps "2 hours ago" fresh while the page stays open.
   * aria-live="off" stops the polite results region from announcing every tick.
   */
  function relHTML(iso, tag) {
    tag = tag || "span";
    return "<" + tag + ' data-rel="' + esc(iso) + '" aria-live="off">' + esc(S.relative(iso)) + "</" + tag + ">";
  }

  /* An ETA is a calendar day, not a moment: count whole days so a date four days
     out reads "in 4 days" (not "in 3 days" after 08:00), and an ETA of today
     never reads "was due 3 hours ago". */
  function dayStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayDiff(iso) { return Math.round((dayStart(timeOf(iso)) - dayStart(Date.now())) / 864e5); }
  function relDay(iso) {
    var n = dayDiff(iso);
    if (n === 0) return "today";
    if (n === 1) return "tomorrow";
    if (n === -1) return "yesterday";
    return n > 0 ? "in " + n + " days" : (-n) + " days ago";
  }
  function relDayHTML(iso) {
    return '<span data-rel-day="' + esc(iso) + '" aria-live="off">' + esc(relDay(iso)) + "</span>";
  }
  function emptyHTML(text) { return '<span class="t-dl__empty">' + esc(text || "To be confirmed") + "</span>"; }
  function textHTML(v, fallback) {
    var t = v == null ? "" : String(v).trim();
    return t ? esc(t) : emptyHTML(fallback);
  }
  function codeHTML(code) { return code ? '<span class="t-code">' + esc(code) + "</span>" : ""; }

  /** "23 Dec", plus the year when it is not this year. */
  function bigDateHTML(iso) {
    var d = new Date(iso);
    var html = d.getDate() + " " + MONTHS[d.getMonth()];
    if (d.getFullYear() !== new Date().getFullYear()) html += ' <span class="t-eta__year">' + d.getFullYear() + "</span>";
    return html;
  }

  function shareUrl(id) {
    var loc = window.location;
    var base = loc.protocol === "file:" ? loc.href.split(/[?#]/)[0] : loc.origin + loc.pathname;
    return base + "?id=" + encodeURIComponent(id);
  }

  function setUrl(value) {
    if (!window.history || !history.replaceState) return;
    try {
      var params = new URLSearchParams(window.location.search);
      if (value) params.set("id", value); else params.delete("id");
      var q = params.toString();
      history.replaceState(history.state, "", window.location.pathname + (q ? "?" + q : "") + window.location.hash);
    } catch (e) { /* URL stays as is */ }
  }

  function readParam() {
    try { return (new URLSearchParams(window.location.search).get("id") || "").trim(); }
    catch (e) { return ""; }
  }

  /* ==========================================================================
     Demo chips
     ========================================================================== */
  function chipsHTML() {
    return S.DEMO_IDS.map(function (demoId) {
      var s = S.get(demoId);
      if (!s) return "";
      var st = S.stage(s.status) || STAGES[0];
      return '<li><button class="t-chip" type="button" data-track="' + esc(s.id) + '" data-status="' + esc(st.code) + '"' +
        (s.id === state.id ? ' aria-current="true"' : "") + ">" +
        '<span class="sr-only">Track </span>' +
        '<span class="t-chip__id">' + esc(s.id) + "</span>" +
        '<span class="t-chip__stage">' + esc(st.short) + "</span>" +
      "</button></li>";
    }).join("");
  }

  function fillChipList(ul, html) {
    ul.innerHTML = html;
    var wrap = ul.closest("[data-chips-wrap]");
    if (wrap) wrap.hidden = !html;
  }

  /** Re-renders every chip list on the page, keeping keyboard focus on the same chip. */
  function renderChips(force) {
    var html = chipsHTML();
    if (!force && html === state.chips) return;
    state.chips = html;

    var active = document.activeElement;
    var refocus = active && active.classList && active.classList.contains("t-chip")
      ? { id: active.getAttribute("data-track"), inHero: !!(chipsHost && chipsHost.contains(active)) }
      : null;

    if (chipsHost) {
      chipsHost.innerHTML = html;
      if (demoRow) demoRow.hidden = !html;
    }
    A.qsa("[data-chips-inline]", results).forEach(function (ul) { fillChipList(ul, html); });

    if (refocus) {
      var scope = refocus.inHero ? chipsHost : results;
      focusQuiet(scope && scope.querySelector('.t-chip[data-track="' + cssEsc(refocus.id) + '"]'));
    }
  }

  /* ==========================================================================
     Markup: skeleton, not found, found
     ========================================================================== */
  function skeletonHTML(id) {
    return '<div class="t-skel">' +
      '<p class="sr-only">Looking up ' + esc(id) + "</p>" +
      '<div class="t-card t-skel__summary" aria-hidden="true">' +
        '<span class="t-skel__bar t-skel__bar--sm"></span>' +
        '<span class="t-skel__bar t-skel__bar--xl"></span>' +
        '<span class="t-skel__bar t-skel__bar--md"></span>' +
      "</div>" +
      '<div class="t-skel__route" aria-hidden="true"></div>' +
      '<div class="t-grid" aria-hidden="true"><div class="t-card t-skel__block"></div><div class="t-card t-skel__block"></div></div>' +
    "</div>";
  }

  function notFoundHTML(raw, id) {
    var title = id
      ? "We couldn\u2019t find " + esc(id)
      : "That doesn\u2019t look like a tracking number";
    var lead = id
      ? "No shipment matches that number. Here is what usually sorts it out."
      : 'You entered <span class="t-mono t-miss__raw">' + esc(clip(raw, 32)) + "</span>. Here is what usually sorts it out.";

    return '<div class="t-result t-miss">' +
      '<div class="t-card t-miss__card">' +
        "<div>" +
          '<div class="t-miss__head"><span class="t-miss__icon">' + icon("search") + '</span><p class="t-label">No match</p></div>' +
          '<h2 class="t-miss__title" id="results-title" tabindex="-1">' + title + "</h2>" +
          '<p class="t-miss__lead">' + lead + "</p>" +
        "</div>" +
        '<ol class="t-tips">' +
          '<li><span class="t-tips__n">01</span><div><strong>Check the format</strong>' +
            '<p>AVT- followed by 6 digits, for example <span class="t-mono">AVT-240117</span>.</p></div></li>' +
          '<li><span class="t-tips__n">02</span><div><strong>Check your booking confirmation</strong>' +
            "<p>Your tracking number is on the booking confirmation from Avientra.</p></div></li>" +
          '<li><span class="t-tips__n">03</span><div><strong>Ask us</strong>' +
            '<p>Call <a href="' + esc(CONTACT.phoneHref) + '">' + esc(CONTACT.phoneDisplay) + "</a> or message " +
            '<a href="' + esc(CONTACT.instagram) + '" target="_blank" rel="noopener">' + esc(CONTACT.igHandle) +
            '<span class="sr-only"> (opens in a new tab)</span></a> on Instagram.</p></div></li>' +
        "</ol>" +
        '<div class="t-miss__demo" data-chips-wrap>' +
          '<p class="t-label" id="t-miss-demo">Or try a demo shipment</p>' +
          '<ul class="t-chips t-chips--light" data-chips-inline aria-labelledby="t-miss-demo"></ul>' +
        "</div>" +
      "</div>" +
    "</div>";
  }

  /* a) summary card ------------------------------------------------------- */
  function etaHTML(s, idx, events) {
    var label, iso, tone, isEstimate = false;
    if (idx === DELIVERED) {
      var dv = latestEvent(events, "delivered");
      label = "Delivered"; tone = "ok"; iso = dv ? dv.at : s.updatedAt;
    } else if (idx >= ARRIVED) {
      var ar = latestEvent(events, "arrived") || firstEventFrom(events, ARRIVED);
      label = "Arrived in Mal\u00e9"; tone = "done"; iso = ar ? ar.at : s.eta;
    } else {
      label = "Estimated arrival, Mal\u00e9"; tone = "eta"; iso = s.eta; isEstimate = true;
    }

    var has = validIso(iso);
    var sub;
    if (!has) sub = "Date to be confirmed";
    else if (isEstimate && dayDiff(iso) < 0) sub = "Was due " + relDayHTML(iso) + ". New date to follow.";
    else if (isEstimate) sub = relDayHTML(iso);
    else sub = relHTML(iso);

    return '<div class="t-eta t-eta--' + tone + '">' +
      '<p class="t-label t-eta__label">' + (tone === "ok" ? icon("check") : "") + esc(label) + "</p>" +
      '<p class="t-eta__date">' + (has ? bigDateHTML(iso) : "TBC") + "</p>" +
      '<p class="t-eta__rel">' + sub + "</p>" +
      '<p class="t-eta__foot"><span>Last update</span>' + (validIso(s.updatedAt) ? relHTML(s.updatedAt, "strong") : "<strong>Not yet</strong>") + "</p>" +
    "</div>";
  }

  function summaryHTML(s, idx, events) {
    var st = STAGES[idx];
    var name = s.customer ? S.maskName(s.customer) : "";
    return '<article class="t-card t-summary">' +
      '<div class="t-summary__main">' +
        '<p class="t-label">Tracking number</p>' +
        '<h2 class="t-summary__id" id="results-title" tabindex="-1"><span class="sr-only">Shipment </span>' + esc(s.id) + "</h2>" +
        '<div class="t-summary__status">' +
          '<span class="pill pill--' + esc(st.code) + '">' + esc(st.short) + "</span>" +
          '<span class="t-summary__stage">' + esc(st.label) + "</span>" +
        "</div>" +
        (name
          ? '<p class="t-summary__consignee"><span class="t-label">Consignee</span><span class="t-summary__name">' + esc(name) + "</span></p>"
          : "") +
        '<div class="t-summary__actions">' +
          '<button class="btn btn--sm btn--dark" type="button" data-copy data-fk="copy">' +
            icon("copy", "t-btn-icon t-copy__a") + icon("check", "t-btn-icon t-copy__b") +
            '<span data-copy-label aria-live="off">Copy link</span>' +
          "</button>" +
          '<a class="btn btn--sm btn--ghost" href="' + esc(CONTACT.phoneHref) + '" data-fk="call">' +
            icon("phone", "t-btn-icon") + "<span>Call about this shipment</span>" +
          "</a>" +
        "</div>" +
        '<div class="t-copyfield" data-copyfield hidden>' +
          '<label class="t-label" for="t-share-url">Tracking link</label>' +
          '<input class="input t-copyfield__input" id="t-share-url" type="text" readonly value="' + esc(shareUrl(s.id)) + '">' +
        "</div>" +
      "</div>" +
      etaHTML(s, idx, events) +
    "</article>";
  }

  /* b) route band ---------------------------------------------------------- */
  function routeHTML(s, idx, from) {
    var o = s.origin || {};
    var d = s.destination || S.DESTINATION;
    var to = S.progress(s);
    var fromIdx = Math.round(from * LAST);
    var delivered = idx === DELIVERED;

    var ticks = STAGES.map(function (stg, i) {
      var done = i < idx || (delivered && i === idx);
      var cls = done ? "is-done" : (i === idx ? "is-current" : "is-pending");
      if (i === idx && done) cls += " is-current";
      if (i === 0) cls += " is-first";
      if (i === LAST) cls += " is-last";
      if (i === LAST - 1) cls += " is-near-end";
      /* ticks that become done in this render light up as the fill passes them */
      var arm = done && i > fromIdx && to > from;
      var style = "left:" + pct(i / LAST);
      if (arm) {
        cls += " is-arm";
        style += ";--d:" + (0.3 + ((i / LAST) - from) / (to - from) * 0.75).toFixed(2) + "s";
      }
      return '<li class="t-route__tick ' + cls + '" style="' + style + '">' +
        '<span class="t-route__dot"></span><span class="t-route__label">' + esc(stg.short) + "</span></li>";
    }).join("");

    return '<section class="t-route on-navy gridbg" aria-labelledby="t-route-title">' +
      '<h3 class="sr-only" id="t-route-title">Route</h3>' +
      '<div class="t-route__head">' +
        '<div class="t-route__end">' +
          '<p class="t-label">Origin</p>' +
          '<p class="t-route__city">' + esc(o.city || "Origin") + "</p>" +
          '<p class="t-route__sub">' + (o.country ? "<span>" + esc(o.country) + "</span>" : "") + codeHTML(o.code) + "</p>" +
        "</div>" +
        '<div class="t-route__mid" aria-hidden="true">' +
          '<p class="t-label">Stage</p>' +
          '<p class="t-route__count"><span>' + pad2(idx + 1) + "</span>/" + pad2(STAGES.length) + "</p>" +
        "</div>" +
        '<div class="t-route__end t-route__end--to">' +
          '<p class="t-label">Destination</p>' +
          '<p class="t-route__city">' + esc(d.city) + "</p>" +
          '<p class="t-route__sub"><span>' + esc(d.country) + "</span>" + codeHTML(d.code) + "</p>" +
        "</div>" +
      "</div>" +
      '<p class="sr-only">Stage ' + (idx + 1) + " of " + STAGES.length + ": " + esc(STAGES[idx].label) + ".</p>" +
      '<div class="t-route__track" aria-hidden="true">' +
        '<span class="t-route__rail"></span>' +
        '<span class="t-route__fill" style="transform:scaleX(' + from + ')"></span>' +
        '<ol class="t-route__ticks">' + ticks + "</ol>" +
        '<span class="t-route__ship" style="left:' + pct(from) + '">' + icon("ship") + "</span>" +
      "</div>" +
    "</section>";
  }

  /** Moves the fill and ship from their rendered start position to `to`. */
  function playRoute(scope, to) {
    var track = scope.querySelector(".t-route__track");
    if (!track) return;
    var fill = track.querySelector(".t-route__fill");
    var ship = track.querySelector(".t-route__ship");
    void track.offsetWidth; // commit the start position so the transition runs
    requestAnimationFrame(function () {
      fill.style.transform = "scaleX(" + to + ")";
      ship.style.left = pct(to);
      A.qsa(".is-arm", track).forEach(function (t) { t.classList.remove("is-arm"); });
    });
  }

  /* c) milestones + details ------------------------------------------------ */
  function timelineHTML(s, idx, events) {
    var delivered = idx === DELIVERED;

    var items = STAGES.map(function (stg, i) {
      var st = (delivered || i < idx) ? "done" : (i === idx ? "current" : "pending");
      var ev = st === "pending" ? null : latestEvent(events, stg.code);
      var srState = st === "done" ? "completed" : (st === "current" ? "current stage" : "pending");
      var tag = "";
      if (st === "current") tag = '<span class="t-ms__tag" aria-hidden="true">Current</span>';
      else if (delivered && i === LAST) tag = '<span class="t-ms__tag t-ms__tag--ok" aria-hidden="true">Complete</span>';

      var meta = "", body = "";
      if (ev) {
        if (validIso(ev.at)) meta = '<time class="t-ms__time" datetime="' + esc(ev.at) + '">' + esc(S.fmtDateTime(ev.at)) + "</time>";
        if (ev.location) body += '<p class="t-ms__loc">' + icon("pin") + "<span>" + esc(ev.location) + "</span></p>";
        if (ev.note) body += '<p class="t-ms__note">' + esc(ev.note) + "</p>";
      } else if (st === "done") {
        meta = '<span class="t-ms__time">Completed</span>';
      } else if (st === "current") {
        meta = '<span class="t-ms__time">In progress</span>';
      } else {
        /* a planned date only helps while it is still ahead; a missed one reads as plain Pending */
        var expected = stg.code === "departed" ? s.etd : (stg.code === "arrived" ? s.eta : "");
        var ahead = validIso(expected) && dayDiff(expected) >= 0;
        meta = '<span class="t-ms__time">' + (ahead ? "Expected " + esc(S.fmtDate(expected)) : "Pending") + "</span>";
      }

      return '<li class="t-ms is-' + st + '">' +
        '<span class="t-ms__marker" aria-hidden="true">' + (st === "done" ? icon("check") : "") + "</span>" +
        '<div class="t-ms__body">' +
          '<div class="t-ms__head">' +
            '<h4 class="t-ms__title">' + esc(stg.label) + '<span class="sr-only">, ' + srState + "</span>" + tag + "</h4>" +
            meta +
          "</div>" +
          body +
        "</div>" +
      "</li>";
    }).join("");

    return '<section class="t-card t-timeline" aria-labelledby="t-ms-title">' +
      '<div class="t-panel__head">' +
        '<h3 class="t-panel__title" id="t-ms-title">Milestones</h3>' +
        '<p class="t-panel__meta">' + (delivered ? "All " + STAGES.length + " complete" : "Stage " + (idx + 1) + " of " + STAGES.length) + "</p>" +
      "</div>" +
      '<ol class="t-ms-list">' + items + "</ol>" +
    "</section>";
  }

  function portHTML(p) {
    if (!p || (!p.port && !p.code)) return emptyHTML();
    return (p.port ? "<span>" + esc(p.port) + "</span>" : "") + codeHTML(p.code);
  }

  function detailsHTML(s) {
    var mode = String(s.mode || "").trim();
    var equip = String(s.equipment || "").trim();
    var modeEq = mode && equip && equip.toUpperCase().indexOf(mode.toUpperCase()) !== 0
      ? mode + " \u00b7 " + equip
      : (equip || mode);

    var vessel = s.vessel
      ? "<span>" + esc(s.vessel) + "</span>" +
        (s.voyage ? '<span class="t-dl__sep">/</span><span class="t-mono">' + esc(s.voyage) + "</span>" : "")
      : emptyHTML();

    var rows = [
      ["Mode and equipment", modeEq ? esc(modeEq) : emptyHTML()],
      ["Container no.", s.container ? '<span class="t-mono">' + esc(s.container) + "</span>" : emptyHTML("Assigned at loading")],
      ["Cargo", textHTML(s.cargo)],
      ["Packages", textHTML(s.packages)],
      ["Weight", textHTML(s.weight)],
      ["Volume", textHTML(s.volume)],
      ["Vessel / voyage", vessel],
      ["Origin port", portHTML(s.origin)],
      ["Destination port", portHTML(s.destination || S.DESTINATION)],
      ["Final delivery", textHTML(s.deliverTo)],
      ["Booked on", validIso(s.bookedAt) ? esc(S.fmtDate(s.bookedAt)) : emptyHTML()],
      ["Last update", validIso(s.updatedAt)
        ? '<span title="' + esc(S.fmtDateTime(s.updatedAt)) + '">' + relHTML(s.updatedAt) + "</span>"
        : emptyHTML("Not yet")]
    ];

    return '<section class="t-card t-details" aria-labelledby="t-details-title">' +
      '<div class="t-panel__head"><h3 class="t-panel__title" id="t-details-title">Shipment details</h3></div>' +
      '<dl class="t-dl">' +
        rows.map(function (r) { return '<div class="t-dl__row"><dt>' + esc(r[0]) + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") +
      "</dl>" +
    "</section>";
  }

  function helpHTML(s) {
    return '<section class="t-help on-dark" aria-labelledby="t-help-title">' +
      '<h3 class="t-help__title" id="t-help-title">Questions about this shipment?</h3>' +
      '<p class="t-help__text">Quote <span class="t-mono">' + esc(s.id) + "</span> and our team in Mal\u00e9 will pick it up from there.</p>" +
      '<div class="t-help__actions">' +
        '<a class="btn btn--sm" href="' + esc(CONTACT.phoneHref) + '" data-fk="help-call">' + icon("phone", "t-btn-icon") +
          "<span>Call " + esc(CONTACT.phoneDisplay) + "</span></a>" +
        '<a class="btn btn--sm btn--ghost" href="' + esc(CONTACT.instagram) + '" target="_blank" rel="noopener" data-fk="help-ig">' +
          icon("instagram", "t-btn-icon") + '<span>Instagram</span><span class="sr-only"> (opens in a new tab)</span></a>' +
      "</div>" +
    "</section>";
  }

  /* d) demo note ----------------------------------------------------------- */
  function noteHTML() {
    return '<p class="demo-note t-note">' + icon("refresh", "t-note__icon") +
      '<span>Demo data. Post an update in the <a href="console.html" target="_blank" rel="noopener">staff console' +
      '<span class="sr-only"> (opens in a new tab)</span></a> and this page refreshes on its own.</span></p>';
  }

  /* ==========================================================================
     Rendering
     ========================================================================== */
  /**
   * Swaps the results markup. If focus was inside the old markup it goes to the
   * matching control in the new markup, or to the results heading, never to <body>.
   */
  function swap(html) {
    var a = document.activeElement;
    var hadFocus = !!(a && a !== results && results.contains(a));
    var key = null;
    if (hadFocus) {
      if (a.hasAttribute("data-fk")) key = '[data-fk="' + cssEsc(a.getAttribute("data-fk")) + '"]';
      else if (a.classList.contains("t-chip")) key = '.t-chip[data-track="' + cssEsc(a.getAttribute("data-track")) + '"]';
      else if (a.id) key = "#" + cssEsc(a.id);
    }
    results.innerHTML = html;
    if (hadFocus) {
      var target = key && results.querySelector(key);
      focusQuiet(target);
      /* the match can be hidden (copy field) or gone: fall back to the heading */
      if (!target || document.activeElement !== target) focusQuiet(document.getElementById("results-title"));
    }
  }

  function enter(el) {
    if (!el) return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { el.classList.add("is-in"); });
    });
  }

  /**
   * opts.from  route position to animate from (0..1)
   * opts.live  re-render in place without the entrance fade
   */
  function renderFound(s, opts) {
    opts = opts || {};
    var events = sortedEvents(s);
    var idx = stageIdxOf(s);
    var to = S.progress(s);
    var from = Math.max(0, Math.min(1, opts.from || 0));
    /* a live update keeps the fallback copy field open if the visitor had it open */
    var keepCopyField = !!(opts.live && results.querySelector("[data-copyfield]:not([hidden])"));

    swap(
      '<div class="t-result t-found' + (opts.live ? " is-in" : "") + '">' +
        summaryHTML(s, idx, events) +
        routeHTML(s, idx, from) +
        '<div class="t-grid">' +
          timelineHTML(s, idx, events) +
          '<div class="t-side">' + detailsHTML(s) + helpHTML(s) + "</div>" +
        "</div>" +
        noteHTML() +
      "</div>"
    );

    var el = results.firstElementChild;
    if (keepCopyField) {
      var field = el.querySelector("[data-copyfield]");
      if (field) field.hidden = false;
    }
    playRoute(el, to);
    if (!opts.live) enter(el);
    state.progress = to;
  }

  function renderMiss(raw, id, live) {
    swap(notFoundHTML(raw, id));
    A.qsa("[data-chips-inline]", results).forEach(function (ul) { fillChipList(ul, state.chips || chipsHTML()); });
    var el = results.firstElementChild;
    if (live) el.classList.add("is-in"); else enter(el);
    state.progress = 0;
  }

  /* ---------- focus + scroll after a search ---------- */
  /** Matches .t-results__wrap { scroll-margin-top } so the fixed nav never covers the heading. */
  function navClearance() {
    var m = parseFloat(window.getComputedStyle(results).scrollMarginTop);
    return isNaN(m) || !m ? 94 : m;
  }

  function bringIntoView(isLoad) {
    if (isLoad && (window.scrollY || window.pageYOffset) > 40) return; // the visitor already scrolled
    var top = results.getBoundingClientRect().top;
    var vh = window.innerHeight || root.clientHeight;
    var clearance = navClearance();
    var needed = mqMobile.matches
      ? Math.abs(top - clearance) > 24
      : (top > vh * 0.55 || top < clearance - 8);
    if (!needed) return;
    results.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  }

  function settle(opts) {
    if (opts.focus) focusQuiet(document.getElementById("results-title"));
    if (opts.scroll === "load") {
      var go = function () { bringIntoView(true); };
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(go, go); else go();
    } else if (opts.scroll) {
      bringIntoView(false);
    }
  }

  function show(opts) {
    var s = state.id ? S.get(state.id) : null;
    state.snapshot = JSON.stringify(s);
    if (s) renderFound(s, { from: 0 });
    else renderMiss(state.query, state.id, false);
    settle(opts);
  }

  /**
   * raw          the text to look up
   * opts.focus   move focus to the results heading
   * opts.scroll  true after a search, "load" for a tracking link
   */
  function search(raw, opts) {
    opts = opts || {};
    var query = String(raw || "").trim();
    var id = S.normalizeId(query);
    var token = ++state.token;

    state.query = query;
    state.id = id;
    input.value = id || query;
    clearInputError();
    setUrl(id || query);
    renderChips();

    var found = id ? S.get(id) : null;
    if (found && !reduced()) {
      state.pending = true;
      section.setAttribute("aria-busy", "true");
      swap(skeletonHTML(id));
      setTimeout(function () {
        if (token !== state.token) return;
        state.pending = false;
        section.removeAttribute("aria-busy");
        show(opts);
      }, SKELETON_MS);
    } else {
      state.pending = false;
      section.removeAttribute("aria-busy");
      show(opts);
    }
  }

  /* ---------- inline input error (empty submit) ---------- */
  function showInputError(msg) {
    form.classList.add("is-invalid");
    input.setAttribute("aria-invalid", "true");
    if (hint) { hint.textContent = msg; hint.classList.add("is-error"); }
  }
  function clearInputError() {
    if (!form.classList.contains("is-invalid")) return;
    form.classList.remove("is-invalid");
    input.removeAttribute("aria-invalid");
    if (hint) { hint.textContent = HINT_DEFAULT; hint.classList.remove("is-error"); }
  }

  /* ---------- copy link ---------- */
  function flashCopied(btn) {
    if (!btn || !btn.isConnected) return;
    var label = btn.querySelector("[data-copy-label]");
    btn.classList.add("is-copied");
    if (label) label.textContent = "Copied";
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(function () {
      btn.classList.remove("is-copied");
      if (label) label.textContent = "Copy link";
    }, 1800);
  }

  function fallbackCopy(btn, url, done) {
    var card = btn.closest(".t-summary");
    var wrap = card && card.querySelector("[data-copyfield]");
    var field = wrap && wrap.querySelector("input");
    if (!field) return;
    wrap.hidden = false;
    field.value = url;
    focusQuiet(field);
    field.select();
    try { field.setSelectionRange(0, url.length); } catch (e) { /* older engines */ }
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    if (ok) done();
    else A.toast("Link selected. Copy it from the box.");
  }

  function copyLink(btn) {
    if (!state.id) return;
    var url = shareUrl(state.id);
    var done = function () { flashCopied(btn); A.toast("Tracking link copied"); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(done, function () { fallbackCopy(btn, url, done); });
    } else {
      fallbackCopy(btn, url, done);
    }
  }

  /* ==========================================================================
     Events
     ========================================================================== */
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var raw = input.value.trim();
    if (!raw) {
      showInputError("Enter a tracking number, for example AVT-240117.");
      input.focus();
      return;
    }
    search(raw, { focus: true, scroll: true });
  });

  input.addEventListener("input", clearInputError);

  document.addEventListener("click", function (e) {
    var target = e.target;
    if (!target || !target.closest) return;

    var chip = target.closest(".t-chip[data-track]");
    if (chip) {
      search(chip.getAttribute("data-track"), { focus: true, scroll: true });
      return;
    }

    var copy = target.closest("[data-copy]");
    if (copy && results.contains(copy)) copyLink(copy);
  });

  /* live updates from the staff console (same tab or another tab) */
  function refresh() {
    renderChips();
    if (!state.id || state.pending) return;
    var s = S.get(state.id);
    var snap = JSON.stringify(s);
    if (snap === state.snapshot) return;
    var wasFound = !!state.snapshot && state.snapshot !== "null";
    state.snapshot = snap;
    if (s) renderFound(s, { from: wasFound ? state.progress : 0, live: wasFound });
    else renderMiss(state.query, state.id, true);
    A.toast("Shipment updated");
  }
  S.subscribe(refresh);

  /* back/forward cache restores can miss storage events */
  window.addEventListener("pageshow", function (e) { if (e.persisted) refresh(); });

  /* keep "in 4 days" / "2 hours ago" honest while the page stays open */
  setInterval(function () {
    A.qsa("[data-rel]", results).forEach(function (el) {
      var next = S.relative(el.getAttribute("data-rel"));
      if (el.textContent !== next) el.textContent = next;
    });
    A.qsa("[data-rel-day]", results).forEach(function (el) {
      var next = relDay(el.getAttribute("data-rel-day"));
      if (el.textContent !== next) el.textContent = next;
    });
  }, 30000);

  /* ==========================================================================
     Boot
     ========================================================================== */
  renderChips(true);
  var initial = readParam();
  if (initial) search(initial, { focus: false, scroll: "load" });
  root.classList.remove("t-has-query");
})();
