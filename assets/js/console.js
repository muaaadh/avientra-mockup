/* ==========================================================================
   Avientra console: staff ops app (console.html)
   Lists shipments, filters them, creates shipments and posts status updates.
   Everything goes through window.AvientraStore, so track.html (the customer
   page) sees each change straight away, in this tab or any other.
   Needs: store.js, then common.js, then this file.
   ========================================================================== */
(function () {
  "use strict";

  const S = window.AvientraStore;
  const A = window.Avientra;
  if (!S || !A) return;

  const esc = S.escapeHtml;
  const qs = A.qs;
  const qsa = A.qsa;

  /* ---------- constants ---------- */
  const GROUPS = {
    "group:water": { label: "On the water", codes: ["departed", "transit"] },
    "group:male": { label: "At Malé", codes: ["arrived", "customs"] }
  };
  const EQUIPMENT = ["20' GP", "40' GP", "40' HC", "LCL consolidation"];
  const LCL_EQUIPMENT = "LCL consolidation";
  const DEFAULT_EQUIPMENT = "40' HC";
  const CONFIRM_MS = 4000;
  const POST_LOCK_MS = 900;
  const FUTURE_SLACK_MS = 5 * 60 * 1000;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const reduceMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  const coarsePointer = window.matchMedia ? window.matchMedia("(pointer: coarse)") : { matches: false };

  /* ---------- state ---------- */
  const state = {
    query: "",
    filter: "all",
    drawer: null,       // { mode: "detail", id } or { mode: "create" }
    returnFocus: null,  // { id, el } where focus goes when the drawer closes
    posting: false,
    creating: false,
    postLockUntil: 0,
    closeTimer: 0,
    rowsHtml: null,
    emptyHtml: null
  };
  const confirmTimers = new WeakMap();
  const el = {};

  /* ==========================================================================
     Small helpers
     ========================================================================== */
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function p2(n) { return String(n).padStart(2, "0"); }
  function icon(name) { return A.icon(name, "ic"); }

  function validDate(iso) { return !!iso && !isNaN(new Date(iso).getTime()); }
  function fmtDate(iso) { return validDate(iso) ? S.fmtDate(iso) : "Not set"; }
  function fmtDateTime(iso) { return validDate(iso) ? S.fmtDateTime(iso) : "Time not set"; }

  function toLocalInput(d) {
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes());
  }
  function parseLocalDateTime(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value || "");
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    return isNaN(d.getTime()) ? null : d;
  }
  function isoToDateInput(iso) {
    if (!validDate(iso)) return "";
    const d = new Date(iso);
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  }
  /** "2026-12-24" -> ISO at local noon, so the calendar day survives any timezone. */
  function dateInputToIso(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
    if (!m) return "";
    const d = new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0);
    return isNaN(d.getTime()) ? "" : d.toISOString();
  }

  function fold(str) {
    return String(str == null ? "" : str).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  function isVisible(node) { return !!(node && (node.offsetWidth || node.offsetHeight || node.getClientRects().length)); }
  function isTyping(target) { return !!(target && target.closest && target.closest("input, textarea, select, [contenteditable='true']")); }

  function stageOf(s) { return S.stage(s && s.status) || S.STAGES[0]; }
  function statusCode(s) { return S.stage(s && s.status) ? s.status : S.STAGES[0].code; }
  function originOf(s) { return (s && s.origin) || {}; }
  function destOf(s) { return (s && s.destination) || S.DESTINATION; }

  function modeText(s) {
    const eq = s.equipment === LCL_EQUIPMENT ? "Consolidation" : (s.equipment || "");
    return [s.mode, eq].filter(Boolean).join(" · ");
  }
  function containerText(s) {
    if (s.container) return s.container;
    return s.mode === "LCL" ? "Shared container" : "Container no. pending";
  }
  function arrowHtml() { return '<span class="arrow" aria-hidden="true">→</span><span class="sr-only">to</span>'; }

  /** The tracking number the next create() will assign. */
  function nextIdPreview() {
    if (typeof S.peekNextId === "function") return S.peekNextId();
    let max = 240000;
    S.all().forEach(function (s) {
      const n = parseInt(String(s.id).slice(4), 10);
      if (n > max) max = n;
    });
    return "AVT-" + (max + 1);
  }

  function absoluteTrackingUrl(id) {
    try { return new URL(S.trackingUrl(id), window.location.href).href; }
    catch (e) { return S.trackingUrl(id); }
  }

  function currentShipment() {
    return state.drawer && state.drawer.mode === "detail" ? S.get(state.drawer.id) : null;
  }

  function findRowBtn(id) {
    return qsa(".row-btn", el.rows).filter(function (b) { return b.getAttribute("data-open") === id; })[0] || null;
  }

  function setHash(id) {
    try {
      const base = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", id ? base + "#" + id : base);
    } catch (e) { /* file:// or sandboxed: deep links are optional */ }
  }

  /* ==========================================================================
     Filtering
     ========================================================================== */
  function matchesStatus(s, filter) {
    if (!filter || filter === "all") return true;
    if (GROUPS[filter]) return GROUPS[filter].codes.indexOf(s.status) !== -1;
    return s.status === filter;
  }
  function filterLabel(filter) {
    if (GROUPS[filter]) return GROUPS[filter].label;
    const st = S.stage(filter);
    return st ? st.label : "All statuses";
  }
  function haystack(s) {
    const o = originOf(s);
    const container = String(s.container || "");
    return fold([
      s.id, String(s.id || "").replace("-", ""),
      s.customer, s.cargo,
      o.city, o.country, o.code, o.port,
      container, container.replace(/\s+/g, "")
    ].join(" | "));
  }
  function matchesQuery(s, query) {
    if (!query) return true;
    const hay = haystack(s);
    return fold(query).split(/\s+/).filter(Boolean).every(function (t) { return hay.indexOf(t) !== -1; });
  }

  /* ==========================================================================
     List: header, stats, table
     ========================================================================== */
  function renderList() {
    const list = S.all();
    const total = list.length;
    const visible = list.filter(function (s) { return matchesStatus(s, state.filter) && matchesQuery(s, state.query); });

    el.headMeta.textContent = total
      ? plural(total, "shipment") + " · Last update " + S.relative(list[0].updatedAt)
      : "No shipments yet";
    if (el.navCount) el.navCount.textContent = String(total);

    renderStats(list);
    renderRows(visible, total);

    const countText = visible.length === total ? plural(total, "shipment") : visible.length + " of " + plural(total, "shipment");
    if (el.count.textContent !== countText) el.count.textContent = countText;
  }

  function renderStats(list) {
    const total = list.length;
    el.tiles.forEach(function (tile) {
      const key = tile.getAttribute("data-filter");
      const n = list.filter(function (s) { return matchesStatus(s, key); }).length;
      const label = (qs(".stat__label", tile) || {}).textContent || filterLabel(key);
      qs("[data-num]", tile).textContent = p2(n);
      qs("[data-bar]", tile).style.width = total ? (n / total * 100).toFixed(1) + "%" : "0%";
      qs("[data-share]", tile).textContent = n + " of " + total;
      tile.setAttribute("aria-pressed", String(state.filter === key));
      tile.setAttribute("aria-label", label + ": " + plural(n, "shipment") + ". Filter the list");
    });
  }

  function rowHtml(s) {
    const o = originOf(s);
    const d = destOf(s);
    const st = stageOf(s);
    const id = esc(s.id);
    const routeCompact = esc(o.city || "Origin") + " → " + esc(d.city) + (o.code ? " · " + esc(o.code) : "");
    const rel = S.relative(s.updatedAt);
    return '<tr data-id="' + id + '">' +
      '<td class="c-id"><button class="row-btn" type="button" data-open="' + id + '" aria-label="Open ' + id + ", " + esc(s.customer || "unnamed customer") + '">' + id + "</button></td>" +
      '<td class="c-customer">' +
        '<span class="cell-main">' + esc(s.customer || "Unnamed customer") + "</span>" +
        '<span class="cell-sub cell-sub--cargo">' + esc(s.cargo || "Cargo not set") + "</span>" +
        '<span class="cell-sub cell-sub--route">' + routeCompact + "</span>" +
      "</td>" +
      '<td class="c-route">' +
        '<span class="cell-main">' + esc(o.city || "Origin") + " " + arrowHtml() + " " + esc(d.city) + "</span>" +
        '<span class="cell-sub cell-code">' + esc(o.code || "") + '<span class="route-mode"> · ' + esc(modeText(s)) + "</span></span>" +
      "</td>" +
      '<td class="c-mode" data-label="Mode">' +
        '<span class="cell-main">' + esc(modeText(s)) + "</span>" +
        '<span class="cell-sub cell-code">' + esc(containerText(s)) + "</span>" +
      "</td>" +
      '<td class="c-status"><span class="pill pill--' + statusCode(s) + '">' + esc(st.short) + "</span>" +
        '<span class="cell-sub cell-sub--upd">' + esc(rel ? "Updated " + rel : "Not updated yet") + "</span></td>" +
      '<td class="c-eta" data-label="ETA">' + esc(fmtDate(s.eta)) + "</td>" +
      '<td class="c-updated" data-label="Updated">' + esc(rel || "Not yet") + "</td>" +
    "</tr>";
  }

  function emptyHtml(total) {
    if (!total) {
      return '<span class="empty__icon">' + A.icon("package") + "</span>" +
        '<p class="empty__title">No shipments yet</p>' +
        '<p class="empty__text">Create the first one, or restore the demo shipments with Reset demo data in the menu.</p>' +
        '<button class="btn btn--sm" type="button" data-action="new">' + icon("plus") + "New shipment</button>";
    }
    let text;
    const q = state.query ? "“" + esc(state.query) + "”" : "";
    const f = state.filter !== "all" ? "“" + esc(filterLabel(state.filter)) + "”" : "";
    if (q && f) text = "Nothing matches " + q + " with the status " + f + ".";
    else if (q) text = "Nothing matches " + q + ".";
    else text = "No shipment has the status " + f + " right now.";
    return '<span class="empty__icon">' + A.icon("search") + "</span>" +
      '<p class="empty__title">No shipments match</p>' +
      '<p class="empty__text">' + text + " Try another search or clear the filters.</p>" +
      '<button class="btn btn--sm btn--ghost" type="button" data-action="clear-filters">' + icon("x") + "Clear filters</button>";
  }

  function renderRows(visible, total) {
    const active = document.activeElement;
    const focusId = active && active.classList && active.classList.contains("row-btn") ? active.getAttribute("data-open") : "";
    const html = visible.map(rowHtml).join("");
    if (html !== state.rowsHtml) {
      el.rows.innerHTML = html;
      state.rowsHtml = html;
      if (focusId) {
        const btn = findRowBtn(focusId);
        if (btn) btn.focus({ preventScroll: true });
      }
    }
    const isEmpty = visible.length === 0;
    el.table.hidden = isEmpty;
    el.empty.hidden = !isEmpty;
    if (isEmpty) {
      const eh = emptyHtml(total);
      if (eh !== state.emptyHtml) { el.empty.innerHTML = eh; state.emptyHtml = eh; }
    } else {
      state.emptyHtml = null;
    }
  }

  function setQuery(q) { state.query = String(q || "").trim(); renderList(); }
  function setFilter(f) {
    state.filter = f && (f === "all" || GROUPS[f] || S.stage(f)) ? f : "all";
    el.filter.value = state.filter;
    renderList();
  }
  function clearFilters() {
    state.query = "";
    el.search.value = "";
    setFilter("all");
    el.search.focus();
  }

  function buildFilterOptions() {
    let html = '<option value="all">All statuses</option><optgroup label="Overview">';
    Object.keys(GROUPS).forEach(function (k) { html += '<option value="' + k + '">' + esc(GROUPS[k].label) + "</option>"; });
    html += '</optgroup><optgroup label="Stage">';
    S.STAGES.forEach(function (st) { html += '<option value="' + st.code + '">' + esc(st.label) + "</option>"; });
    el.filter.innerHTML = html + "</optgroup>";
    el.filter.value = state.filter;
  }

  /* ==========================================================================
     Two-step confirm (no browser dialogs)
     ========================================================================== */
  function armConfirm(btn, confirmText, action) {
    const label = qs("[data-confirm-label]", btn) || btn;
    if (btn.classList.contains("is-armed")) {
      disarm(btn);
      action();
      return;
    }
    if (!btn.hasAttribute("data-original-label")) btn.setAttribute("data-original-label", label.textContent);
    label.textContent = confirmText;
    btn.classList.add("is-armed");
    clearTimeout(confirmTimers.get(btn));
    confirmTimers.set(btn, setTimeout(function () { disarm(btn); }, CONFIRM_MS));
  }
  function disarm(btn) {
    clearTimeout(confirmTimers.get(btn));
    const label = qs("[data-confirm-label]", btn) || btn;
    const original = btn.getAttribute("data-original-label");
    if (original != null) label.textContent = original;
    btn.classList.remove("is-armed");
  }

  /* ==========================================================================
     Drawer shell: open, close, focus, scroll lock
     ========================================================================== */
  function lockScroll(on) {
    const root = document.documentElement;
    if (on) {
      const gap = window.innerWidth - root.clientWidth;
      root.classList.add("is-locked");
      document.body.style.paddingRight = gap > 0 ? gap + "px" : "";
    } else {
      root.classList.remove("is-locked");
      document.body.style.paddingRight = "";
    }
  }

  function showDrawer() {
    clearTimeout(state.closeTimer);
    if (el.drawer.classList.contains("is-open")) return;
    lockScroll(true);
    el.drawer.hidden = false;
    void el.drawer.offsetWidth; // commit the closed position so the slide-in runs
    el.drawer.classList.add("is-open");
    el.app.setAttribute("inert", "");
    el.app.setAttribute("aria-hidden", "true");
  }

  function closeDrawer(opts) {
    if (!state.drawer) return;
    const restore = !(opts && opts.restore === false);
    const ret = state.returnFocus;
    state.drawer = null;
    state.returnFocus = null;
    state.posting = false;
    state.creating = false;
    el.drawer.classList.remove("is-open");
    el.app.removeAttribute("inert");
    el.app.removeAttribute("aria-hidden");
    lockScroll(false);
    setHash("");
    state.closeTimer = setTimeout(function () {
      el.drawer.hidden = true;
      el.content.innerHTML = "";
    }, reduceMotion.matches ? 0 : 460);
    if (restore) restoreFocus(ret);
  }

  function restoreFocus(ret) {
    let target = null;
    if (ret && ret.id) target = findRowBtn(ret.id);
    if (!target && ret && ret.el && document.contains(ret.el) && isVisible(ret.el)) target = ret.el;
    if (!target && ret && ret.el && el.side.contains(ret.el) && isVisible(el.menuBtn)) target = el.menuBtn;
    (target || el.pageTitle).focus();
  }

  function focusIntoPanel(preferred) {
    const target = preferred && !coarsePointer.matches ? preferred : el.panel;
    target.focus({ preventScroll: true });
  }

  function trapTab(e) {
    const items = qsa(FOCUSABLE, el.panel).filter(isVisible);
    if (!items.length) { e.preventDefault(); el.panel.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const cur = document.activeElement;
    const inside = el.panel.contains(cur);
    if (e.shiftKey) {
      if (!inside || cur === first || cur === el.panel) { e.preventDefault(); last.focus(); }
    } else if (!inside || cur === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /** Re-render inside the drawer without dropping keyboard focus. */
  function withFocus(fn) {
    const a = document.activeElement;
    const wasInside = !!(a && a !== el.panel && el.content.contains(a));
    let key = null;
    if (wasInside) {
      if (a.getAttribute("data-action")) key = '[data-action="' + a.getAttribute("data-action") + '"]';
      else if (a.hasAttribute("data-close")) key = ".dbar [data-close]";
      else if (a.id) key = "#" + a.id;
    }
    fn();
    if (wasInside && !el.content.contains(a) && state.drawer) {
      const next = key ? qs(key, el.content) : null;
      if (next && !next.disabled) next.focus({ preventScroll: true });
      else el.panel.focus({ preventScroll: true });
    }
  }

  function onDrawerScroll(e) {
    const sc = e.target;
    if (!sc || !sc.matches || !sc.matches("[data-scroll]")) return;
    const id = qs(".dhead__id", sc);
    const threshold = id ? id.offsetTop + id.offsetHeight - 56 : 64;
    sc.classList.toggle("is-scrolled", sc.scrollTop > threshold);
  }

  /* ==========================================================================
     Detail drawer
     ========================================================================== */
  function openDetail(id, ret) {
    const s = S.get(id);
    if (!s) { A.toast("That shipment no longer exists"); return; }
    if (!state.drawer) state.returnFocus = ret || { el: document.activeElement };
    else if (ret) state.returnFocus = ret;
    state.drawer = { mode: "detail", id: s.id };
    state.posting = false;
    el.content.innerHTML = detailShell(s);
    renderParts(s, { update: true, details: true });
    showDrawer();
    setHash(s.id);
    focusIntoPanel(null);
  }

  function detailShell(s) {
    return '<div class="drawer__scroll" data-scroll>' +
        '<div class="dbar">' +
          '<span class="dbar__kicker">Shipment <span class="dbar__mini" data-mini>' + esc(s.id) + "</span></span>" +
          '<button class="icon-btn" type="button" data-close aria-label="Close shipment panel">' + A.icon("x") + "</button>" +
        "</div>" +
        '<header class="dhead on-dark gridbg" data-part="head"></header>' +
        '<div class="dbody">' +
          '<section class="card" data-part="update" aria-labelledby="update-title"></section>' +
          '<section class="card" data-part="history" aria-labelledby="history-title"></section>' +
          '<section class="card" aria-labelledby="details-title">' +
            '<div class="card__head"><h3 class="card__title" id="details-title" tabindex="-1">Shipment details</h3><span class="card__hint">Booked ' + esc(fmtDate(s.bookedAt)) + "</span></div>" +
            '<dl class="facts" data-part="facts"></dl>' +
            '<form class="card__body details-form" data-form="details" data-part="details" novalidate></form>' +
          "</section>" +
          '<section class="danger" aria-label="Danger zone">' + dangerHtml() + "</section>" +
        "</div>" +
      "</div>";
  }

  function setPart(name, html) {
    const node = qs('[data-part="' + name + '"]', el.content);
    if (node) node.innerHTML = html;
  }

  function renderParts(s, opts) {
    withFocus(function () {
      setPart("head", headHtml(s));
      setPart("history", historyHtml(s));
      setPart("facts", factsHtml(s));
      if (opts.update) { setPart("update", updateFormHtml(s)); updateStageHint(); }
      else refreshStageOptions(s);
      if (opts.details) setPart("details", detailsFormHtml(s));
    });
    const mini = qs("[data-mini]", el.content);
    if (mini) mini.textContent = s.id;
  }

  function headHtml(s) {
    const st = stageOf(s);
    const idx = Math.max(0, S.stageIndex(s.status));
    const o = originOf(s);
    const d = destOf(s);
    const next = S.STAGES[idx + 1];
    const steps = S.STAGES.map(function (x, i) {
      const cls = i < idx ? "is-done" : (i === idx ? "is-current" : "");
      const word = i < idx ? "done" : (i === idx ? "current stage" : "not reached yet");
      return '<li class="' + cls + '" data-label="' + esc(x.label) + '"><span class="sr-only">' + esc(x.label) + ": " + word + "</span></li>";
    }).join("");
    const originText = o.city ? esc(o.city) + ", " + esc(o.country) : "Origin not set";
    return '<div class="dhead__idrow">' +
        '<h2 class="display dhead__id" id="drawer-title" tabindex="-1">' + esc(s.id) + "</h2>" +
        '<span class="pill pill--' + statusCode(s) + '">' + esc(st.short) + "</span>" +
      "</div>" +
      '<p class="dhead__customer">' + esc(s.customer || "Unnamed customer") + "</p>" +
      '<p class="dhead__route"><strong>' + originText + " " + arrowHtml() + " " + esc(d.city) + ", " + esc(d.country) + "</strong>" +
        '<span class="dhead__codes">' + esc(o.code || "") + (o.code ? " → " : "") + esc(d.code) + "</span></p>" +
      '<ol class="stepper" aria-label="Journey progress">' + steps + "</ol>" +
      '<div class="stepper__meta"><span>Stage ' + (idx + 1) + " of " + S.STAGES.length + " · <strong>" + esc(st.label) + "</strong></span>" +
        "<span>" + (next ? "Next: " + esc(next.short) : "Journey complete") + "</span></div>" +
      '<div class="dhead__actions">' +
        '<a class="btn btn--sm btn--light" href="' + esc(S.trackingUrl(s.id)) + '" target="_blank" rel="noopener">' + icon("external") + 'Open tracking page<span class="sr-only"> (opens in a new tab)</span></a>' +
        '<button class="btn btn--sm btn--ghost is-dark" type="button" data-action="copy-link">' + icon("copy") + "<span data-copy-label>Copy customer link</span></button>" +
      "</div>" +
      '<div class="copy-fallback" data-copy-fallback hidden>' +
        '<div class="field"><label class="label" for="copy-url">Customer link</label>' +
        '<input class="input" id="copy-url" type="text" readonly value="' + esc(absoluteTrackingUrl(s.id)) + '"></div>' +
      "</div>";
  }

  /* ---------- post an update ---------- */
  function defaultStage(s) {
    const idx = Math.max(0, S.stageIndex(s.status));
    return S.STAGES[Math.min(idx + 1, S.STAGES.length - 1)].code;
  }

  function defaultLocation(s, code) {
    const o = originOf(s);
    const to = String(s.deliverTo || "").trim();
    switch (code) {
      case "booked": return o.city ? o.city + ", " + o.country : "";
      case "received": return o.city ? "Origin warehouse, " + o.city : "Origin warehouse";
      case "departed": return o.port ? o.port + (o.code ? " (" + o.code + ")" : "") : "";
      case "transit": return "At sea";
      case "arrived": return S.DESTINATION.port;
      case "customs": return "Maldives Customs, Malé";
      case "delivery": return !to || /^mal[eé]$/i.test(to) ? "Within Malé" : "Malé to " + to;
      case "delivered": return to || "Malé";
      default: return "";
    }
  }

  function stageOptionText(i, currentIdx) {
    return (i + 1) + ". " + S.STAGES[i].label + (i === currentIdx ? " (current)" : "");
  }

  function updateFormHtml(s) {
    const idx = Math.max(0, S.stageIndex(s.status));
    const def = defaultStage(s);
    const loc = defaultLocation(s, def);
    const now = toLocalInput(new Date());
    const locked = Date.now() < state.postLockUntil;
    const opts = S.STAGES.map(function (x, i) {
      return '<option value="' + x.code + '"' + (x.code === def ? " selected" : "") + ">" + esc(stageOptionText(i, idx)) + "</option>";
    }).join("");
    return '<div class="card__head">' +
        '<h3 class="card__title" id="update-title">Post an update</h3>' +
        '<span class="card__hint">Shows on the customer page straight away</span>' +
      "</div>" +
      '<form class="card__body" data-form="update" novalidate>' +
        '<div class="form-grid">' +
          '<div class="field"><label class="label" for="u-stage">Stage</label>' +
            '<select class="select" id="u-stage" name="stage" aria-describedby="u-stage-hint">' + opts + "</select></div>" +
          '<div class="field"><label class="label" for="u-when">Date and time</label>' +
            '<input class="input" id="u-when" name="when" type="datetime-local" value="' + now + '" data-default="' + now + '" aria-describedby="u-when-err">' +
            '<p class="field-error" id="u-when-err" hidden></p></div>' +
          '<p class="field-hint span-2" id="u-stage-hint" hidden></p>' +
          '<div class="field span-2"><label class="label" for="u-location">Location</label>' +
            '<input class="input" id="u-location" name="location" type="text" maxlength="120" autocomplete="off" required aria-describedby="u-location-err" value="' + esc(loc) + '" data-default="' + esc(loc) + '">' +
            '<p class="field-error" id="u-location-err" hidden></p></div>' +
          '<div class="field span-2"><label class="label" for="u-note">Note</label>' +
            '<textarea class="textarea" id="u-note" name="note" rows="3" maxlength="400" placeholder="What should the customer know?"></textarea></div>' +
        "</div>" +
        '<div class="form-actions">' +
          '<span class="form-note">Posting as Ops desk</span>' +
          '<button class="btn btn--sm" id="u-submit" type="submit"' + (locked ? " disabled" : "") + ">" + icon("check") + "Post update</button>" +
        "</div>" +
      "</form>";
  }

  function refreshStageOptions(s) {
    const sel = qs("#u-stage", el.content);
    if (!sel) return;
    const idx = S.stageIndex(s.status);
    Array.prototype.forEach.call(sel.options, function (opt, i) {
      const text = stageOptionText(i, idx);
      if (opt.textContent !== text) opt.textContent = text;
    });
    updateStageHint();
  }

  function updateStageHint() {
    const sel = qs("#u-stage", el.content);
    const hint = qs("#u-stage-hint", el.content);
    const s = currentShipment();
    if (!sel || !hint || !s) return;
    const cur = S.stageIndex(s.status);
    const chosen = S.stageIndex(sel.value);
    let text = "";
    let warn = false;
    if (chosen < cur) { text = "This moves the shipment back to an earlier stage."; warn = true; }
    else if (chosen === cur) text = "Adds another update to the current stage.";
    else if (chosen > cur + 1) { text = "Skips " + plural(chosen - cur - 1, "stage") + "."; warn = true; }
    hint.textContent = text;
    hint.hidden = !text;
    hint.classList.toggle("is-warn", warn);
  }

  function onStageChange(sel) {
    const s = currentShipment();
    const loc = qs("#u-location", el.content);
    if (!s || !loc) return;
    const prevDefault = loc.getAttribute("data-default") || "";
    const nextDefault = defaultLocation(s, sel.value);
    if (!loc.value.trim() || loc.value === prevDefault) {
      loc.value = nextDefault;
      clearError(loc);
    }
    loc.setAttribute("data-default", nextDefault);
    updateStageHint();
  }

  function submitUpdate(form) {
    if (state.posting || Date.now() < state.postLockUntil) return;
    const s = currentShipment();
    if (!s) return;
    const f = form.elements;
    const code = f.stage.value;
    if (!S.stage(code)) return;
    const location = f.location.value.trim();
    const note = f.note.value.trim();

    clearErrors(form);
    let ok = true;
    if (!location) { setError(f.location, "Add a location so the customer knows where the cargo is."); ok = false; }
    let when;
    const whenInput = f.when;
    const nowMinute = toLocalInput(new Date());
    if (!whenInput.value || whenInput.value === whenInput.getAttribute("data-default") || whenInput.value === nowMinute) {
      // Untouched or "this minute": use the exact moment of posting, so the update
      // never sorts before an event logged earlier in the same minute.
      when = new Date();
    } else {
      when = parseLocalDateTime(whenInput.value);
      if (!when) { setError(whenInput, "Enter a valid date and time."); ok = false; }
      else if (when.getTime() - Date.now() > FUTURE_SLACK_MS) { setError(whenInput, "Updates can't be dated in the future."); ok = false; }
    }
    if (!ok) { focusFirstInvalid(form); return; }

    state.posting = true;
    const btn = qs("#u-submit", form);
    if (btn) btn.disabled = true;
    let updated = null;
    try {
      updated = S.addEvent(s.id, { code: code, location: location, note: note, at: when.toISOString() });
    } catch (err) {
      updated = null;
    }
    state.posting = false;
    if (!updated) {
      if (btn) btn.disabled = false;
      A.toast("Could not post the update. Try again.");
      return;
    }

    state.postLockUntil = Date.now() + POST_LOCK_MS;
    renderParts(updated, { update: true, details: !isDetailsDirty() });
    setTimeout(function () {
      const b = qs("#u-submit", el.content);
      if (b && Date.now() >= state.postLockUntil) b.disabled = false;
    }, POST_LOCK_MS + 20);
    const sel = qs("#u-stage", el.content);
    if (sel) sel.focus({ preventScroll: true });
    A.toast(updated.status === code
      ? "Update posted. The customer page is live."
      : "Update added to history. A later update still sets the status.");
  }

  /* ---------- history ---------- */
  function historyHtml(s) {
    const events = (s.events || []).slice().reverse();
    const items = events.map(function (ev, i) {
      const st = S.stage(ev.code);
      return '<li' + (i === 0 ? ' class="is-latest"' : "") + ">" +
        '<span class="history__dot" aria-hidden="true"></span>' +
        "<div>" +
          '<div class="history__top"><span class="history__stage">' + esc(st ? st.label : ev.code) + "</span>" +
            '<time class="history__time" datetime="' + esc(ev.at) + '">' + esc(fmtDateTime(ev.at)) + "</time></div>" +
          (ev.location ? '<p class="history__loc">' + A.icon("pin") + "<span>" + esc(ev.location) + "</span></p>" : "") +
          (ev.note ? '<p class="history__note">' + esc(ev.note) + "</p>" : "") +
        "</div></li>";
    }).join("");
    return '<div class="card__head"><h3 class="card__title" id="history-title">History</h3>' +
        '<span class="card__hint">' + plural(events.length, "update") + ", newest first</span></div>" +
      (events.length ? '<ol class="history">' + items + "</ol>" : '<p class="card__empty">No updates yet.</p>');
  }

  /* ---------- details ---------- */
  function factsHtml(s) {
    const o = originOf(s);
    const rows = [
      ["Cargo", s.cargo],
      ["Packages", s.packages],
      ["Weight", s.weight],
      ["Volume", s.volume],
      ["Mode", modeText(s)],
      ["Final delivery", s.deliverTo],
      ["Origin port", o.port ? o.port + (o.code ? " (" + o.code + ")" : "") : ""],
      ["Booked on", validDate(s.bookedAt) ? S.fmtDate(s.bookedAt) : ""]
    ];
    return rows.map(function (r) {
      return "<div><dt>" + esc(r[0]) + "</dt><dd>" + (r[1] ? esc(r[1]) : '<span class="is-empty">Not set</span>') + "</dd></div>";
    }).join("");
  }

  function detailInput(id, name, label, value, attrs) {
    return '<div class="field"><label class="label" for="' + id + '">' + label + "</label>" +
      '<input class="input" id="' + id + '" name="' + name + '" value="' + esc(value) + '" data-original="' + esc(value) + '" aria-describedby="' + id + '-err" ' + attrs + ">" +
      '<p class="field-error" id="' + id + '-err" hidden></p></div>';
  }

  function detailsFormHtml(s) {
    return '<p class="subhead"><strong>Vessel and schedule</strong><span>Shown to the customer</span></p>' +
      '<div class="form-grid">' +
        detailInput("d-vessel", "vessel", "Vessel", s.vessel || "", 'type="text" maxlength="60" autocomplete="off" placeholder="e.g. MV Sea Lantern"') +
        detailInput("d-voyage", "voyage", "Voyage", s.voyage || "", 'type="text" maxlength="20" autocomplete="off" placeholder="e.g. 0425W"') +
        detailInput("d-container", "container", "Container no.", s.container || "", 'type="text" maxlength="20" autocomplete="off" spellcheck="false" placeholder="e.g. AVTU 240117 0"') +
        detailInput("d-eta", "eta", "ETA", isoToDateInput(s.eta), 'type="date"') +
      "</div>" +
      '<div class="form-actions">' +
        '<span class="form-note" data-dirty-note>No unsaved changes</span>' +
        '<button class="btn btn--sm btn--dark" id="d-save" type="submit" disabled>Save details</button>' +
      "</div>";
  }

  function isDetailsDirty() {
    const form = qs('[data-form="details"]', el.content);
    if (!form) return false;
    return qsa("[data-original]", form).some(function (i) { return i.value !== i.getAttribute("data-original"); });
  }

  function onDetailsEdited(form) {
    const dirty = isDetailsDirty();
    const btn = qs("#d-save", form);
    const note = qs("[data-dirty-note]", form);
    if (btn) btn.disabled = !dirty;
    if (note) {
      note.textContent = dirty ? "Unsaved changes" : "No unsaved changes";
      note.classList.toggle("is-dirty", dirty);
    }
  }

  function submitDetails(form) {
    const s = currentShipment();
    if (!s || !isDetailsDirty()) return;
    const f = form.elements;
    clearErrors(form);
    const patch = {
      vessel: f.vessel.value.trim(),
      voyage: f.voyage.value.trim().toUpperCase(),
      container: f.container.value.trim().toUpperCase().replace(/\s+/g, " ")
    };
    if (f.eta.value !== f.eta.getAttribute("data-original")) {
      if (f.eta.value) {
        const iso = dateInputToIso(f.eta.value);
        if (!iso) { setError(f.eta, "Enter a valid date."); focusFirstInvalid(form); return; }
        patch.eta = iso;
      } else {
        patch.eta = "";
      }
    }
    const updated = S.update(s.id, patch);
    if (!updated) { A.toast("Could not save the details. Try again."); return; }
    renderParts(updated, { update: false, details: true });
    const title = qs("#details-title", el.content);
    if (title) title.focus({ preventScroll: true });
    A.toast("Details saved");
  }

  /* ---------- danger zone ---------- */
  function dangerHtml() {
    return '<div><p class="danger__title">Delete shipment</p>' +
        '<p class="danger__desc">Removes it from the console and the customer tracking page.</p></div>' +
      '<button class="text-btn text-btn--danger" type="button" data-action="delete">' + A.icon("trash") +
        "<span data-confirm-label>Delete shipment</span></button>";
  }

  function deleteCurrent() {
    if (!state.drawer || state.drawer.mode !== "detail") return;
    const id = state.drawer.id;
    const before = qsa(".row-btn", el.rows).map(function (b) { return b.getAttribute("data-open"); });
    const idx = before.indexOf(id);
    closeDrawer({ restore: false });
    S.remove(id);
    A.toast(id + " deleted");
    const after = qsa(".row-btn", el.rows);
    const target = idx >= 0 && after.length ? after[Math.min(idx, after.length - 1)] : el.pageTitle;
    target.focus();
  }

  /* ---------- copy customer link ---------- */
  function legacyCopy(text) {
    const active = document.activeElement;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;";
    el.panel.appendChild(ta); // inside the dialog so focus never leaves it
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    if (active && active.focus) active.focus({ preventScroll: true });
    return ok;
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function copyLink(btn) {
    const s = currentShipment();
    if (!s) return;
    copyText(absoluteTrackingUrl(s.id)).then(function (ok) {
      if (ok) {
        A.toast("Customer link copied");
        const label = qs("[data-copy-label]", btn);
        if (label && document.contains(btn)) {
          label.textContent = "Link copied";
          setTimeout(function () { if (document.contains(label)) label.textContent = "Copy customer link"; }, 2000);
        }
        return;
      }
      const box = qs("[data-copy-fallback]", el.content);
      const input = box && qs("input", box);
      if (box && input) {
        box.hidden = false;
        input.focus();
        input.select();
      }
      A.toast("Copy was blocked. Select the link below.");
    });
  }

  /* ==========================================================================
     Create drawer
     ========================================================================== */
  function originOptionsHtml() {
    const groups = [];
    S.ORIGINS.forEach(function (o) {
      let g = groups.filter(function (x) { return x.country === o.country; })[0];
      if (!g) { g = { country: o.country, items: [] }; groups.push(g); }
      g.items.push(o);
    });
    return '<option value="" selected disabled>Choose origin port</option>' + groups.map(function (g) {
      return '<optgroup label="' + esc(g.country) + '">' + g.items.map(function (o) {
        return '<option value="' + esc(o.code) + '">' + esc(o.city) + " (" + esc(o.code) + ")</option>";
      }).join("") + "</optgroup>";
    }).join("");
  }

  function createField(id, name, label, input, opts) {
    opts = opts || {};
    return '<div class="field' + (opts.span ? " span-2" : "") + '">' +
      '<label class="label" for="' + id + '">' + label + (opts.required ? ' <span class="req" aria-hidden="true">*</span>' : "") + "</label>" +
      input +
      (opts.hint ? '<p class="field-hint" id="' + id + '-hint">' + opts.hint + "</p>" : "") +
      '<p class="field-error" id="' + id + '-err" hidden></p></div>';
  }

  function createHtml() {
    const eqOpts = EQUIPMENT.map(function (e) {
      return '<option value="' + esc(e) + '"' + (e === DEFAULT_EQUIPMENT ? " selected" : "") + ">" + esc(e) + "</option>";
    }).join("");
    return '<form class="drawer__form" data-form="create" novalidate>' +
      '<div class="drawer__scroll" data-scroll>' +
        '<div class="dbar">' +
          '<span class="dbar__kicker">New shipment</span>' +
          '<button class="icon-btn" type="button" data-close aria-label="Close new shipment panel">' + A.icon("x") + "</button>" +
        "</div>" +
        '<header class="dhead on-dark gridbg">' +
          '<h2 class="display dhead__id" id="drawer-title" tabindex="-1">New shipment</h2>' +
          '<p class="dhead__lede">This booking gets tracking no. <strong data-next-id>' + esc(nextIdPreview()) + "</strong>. The customer can track it as soon as you save.</p>" +
        "</header>" +
        '<div class="dbody">' +
          '<section class="card" aria-labelledby="c-sec-cargo">' +
            '<div class="card__head"><h3 class="card__title" id="c-sec-cargo">Customer and cargo</h3><span class="card__hint">* Required</span></div>' +
            '<div class="card__body"><div class="form-grid form-grid--3">' +
              createField("c-customer", "customer", "Customer",
                '<input class="input" id="c-customer" name="customer" type="text" maxlength="80" autocomplete="off" required aria-describedby="c-customer-err" placeholder="Company or person">',
                { required: true, span: true }) +
              createField("c-cargo", "cargo", "Cargo",
                '<input class="input" id="c-cargo" name="cargo" type="text" maxlength="120" autocomplete="off" required aria-describedby="c-cargo-err" placeholder="e.g. Porcelain floor tiles">',
                { required: true, span: true }) +
              createField("c-packages", "packages", "Packages",
                '<input class="input" id="c-packages" name="packages" type="text" maxlength="40" autocomplete="off" placeholder="22 pallets">') +
              createField("c-weight", "weight", "Weight",
                '<input class="input" id="c-weight" name="weight" type="text" maxlength="40" autocomplete="off" placeholder="18,400 kg">') +
              createField("c-volume", "volume", "Volume",
                '<input class="input" id="c-volume" name="volume" type="text" maxlength="40" autocomplete="off" placeholder="58 CBM">') +
            "</div></div>" +
          "</section>" +
          '<section class="card" aria-labelledby="c-sec-route">' +
            '<div class="card__head"><h3 class="card__title" id="c-sec-route">Route and equipment</h3><span class="card__hint">Destination: Malé (MVMLE)</span></div>' +
            '<div class="card__body"><div class="form-grid">' +
              createField("c-origin", "origin", "Origin port",
                '<select class="select" id="c-origin" name="origin" required aria-describedby="c-origin-err">' + originOptionsHtml() + "</select>",
                { required: true, span: true }) +
              '<div class="field" role="radiogroup" aria-labelledby="c-mode-label">' +
                '<span class="label" id="c-mode-label">Mode</span>' +
                '<div class="seg">' +
                  '<label><input type="radio" name="mode" value="FCL" checked><span class="seg__opt">FCL</span></label>' +
                  '<label><input type="radio" name="mode" value="LCL"><span class="seg__opt">LCL</span></label>' +
                "</div>" +
              "</div>" +
              createField("c-equipment", "equipment", "Equipment",
                '<select class="select" id="c-equipment" name="equipment" aria-describedby="c-equipment-hint">' + eqOpts + "</select>",
                { hint: "Full container load" }) +
              createField("c-deliver", "deliverTo", "Final delivery address",
                '<input class="input" id="c-deliver" name="deliverTo" type="text" maxlength="80" autocomplete="off" value="Malé" aria-describedby="c-deliver-err">',
                { span: true }) +
              createField("c-eta", "eta", "ETA (optional)",
                '<input class="input" id="c-eta" name="eta" type="date" aria-describedby="c-eta-err">') +
            "</div></div>" +
          "</section>" +
          '<section class="card" aria-labelledby="c-sec-note">' +
            '<div class="card__head"><h3 class="card__title" id="c-sec-note">First update</h3><span class="card__hint">The first line on the tracking page</span></div>' +
            '<div class="card__body">' +
              createField("c-note", "note", "Note",
                '<textarea class="textarea" id="c-note" name="note" rows="3" maxlength="400" placeholder="What should the customer know?">Booking confirmed.</textarea>') +
            "</div>" +
          "</section>" +
        "</div>" +
      "</div>" +
      '<div class="drawer__foot">' +
        '<button class="btn btn--sm btn--ghost" type="button" data-close>Cancel</button>' +
        '<button class="btn btn--sm" id="c-submit" type="submit">' + icon("plus") + "Create shipment</button>" +
      "</div>" +
    "</form>";
  }

  function openCreate(trigger) {
    if (!state.drawer) state.returnFocus = { el: trigger || document.activeElement };
    state.drawer = { mode: "create" };
    state.creating = false;
    el.content.innerHTML = createHtml();
    showDrawer();
    setHash("");
    focusIntoPanel(qs("#c-customer", el.content));
  }

  function syncEquipment(form, source) {
    const eq = form.elements.equipment;
    const hint = qs("#c-equipment-hint", form);
    const radios = qsa('input[name="mode"]', form);
    let lcl = form.elements.mode.value === "LCL";
    if (source === "equipment" && eq.value === LCL_EQUIPMENT && !lcl) {
      radios.forEach(function (r) { r.checked = r.value === "LCL"; });
      lcl = true;
    }
    if (lcl) {
      eq.value = LCL_EQUIPMENT;
      eq.disabled = true;
      if (hint) hint.textContent = "Set by LCL: shares a container with other cargo";
    } else {
      eq.disabled = false;
      if (eq.value === LCL_EQUIPMENT) eq.value = DEFAULT_EQUIPMENT;
      if (hint) hint.textContent = "Full container load";
    }
  }

  function submitCreate(form) {
    if (state.creating) return;
    const f = form.elements;
    clearErrors(form);
    const mode = f.mode.value === "LCL" ? "LCL" : "FCL";
    let equipment = f.equipment.value;
    if (mode === "LCL") equipment = LCL_EQUIPMENT;
    else if (EQUIPMENT.indexOf(equipment) === -1 || equipment === LCL_EQUIPMENT) equipment = DEFAULT_EQUIPMENT;

    const data = {
      customer: f.customer.value.trim(),
      cargo: f.cargo.value.trim(),
      origin: f.origin.value,
      mode: mode,
      equipment: equipment,
      packages: f.packages.value.trim(),
      weight: f.weight.value.trim(),
      volume: f.volume.value.trim(),
      deliverTo: f.deliverTo.value.trim() || "Malé",
      note: f.note.value.trim() || "Booking confirmed."
    };

    if (!data.customer) setError(f.customer, "Enter the customer name.");
    if (!data.cargo) setError(f.cargo, "Describe the cargo.");
    const knownOrigin = S.ORIGINS.some(function (o) { return o.code === data.origin; });
    if (!knownOrigin) setError(f.origin, "Choose the origin port.");
    if (f.eta.value) {
      const eta = dateInputToIso(f.eta.value);
      if (eta) data.eta = eta;
      else setError(f.eta, "Enter a valid date, or leave it empty.");
    }
    if (qs('[aria-invalid="true"]', form)) { focusFirstInvalid(form); return; }

    state.creating = true;
    const btn = qs("#c-submit", form);
    if (btn) btn.disabled = true;
    let created = null;
    try { created = S.create(data); } catch (err) { created = null; }
    state.creating = false;
    if (!created) {
      if (btn) btn.disabled = false;
      A.toast("Could not create the shipment. Try again.");
      return;
    }
    A.toast(created.id + " created");
    // A stray second click lands on the detail view: keep its submit locked for a moment.
    state.postLockUntil = Date.now() + POST_LOCK_MS;
    const ret = state.returnFocus;
    openDetail(created.id, { id: created.id, el: ret && ret.el });
    setTimeout(function () {
      const b = qs("#u-submit", el.content);
      if (b && Date.now() >= state.postLockUntil) b.disabled = false;
    }, POST_LOCK_MS + 20);
  }

  /* ---------- inline validation ---------- */
  function errorNode(input) { return input && input.id ? document.getElementById(input.id + "-err") : null; }
  function setError(input, message) {
    input.setAttribute("aria-invalid", "true");
    const node = errorNode(input);
    if (node) { node.textContent = message; node.hidden = false; }
  }
  function clearError(input) {
    if (!input || !input.removeAttribute) return;
    input.removeAttribute("aria-invalid");
    const node = errorNode(input);
    if (node) { node.textContent = ""; node.hidden = true; }
  }
  function clearErrors(form) { qsa('[aria-invalid="true"]', form).forEach(clearError); }
  function focusFirstInvalid(form) {
    const first = qs('[aria-invalid="true"]', form);
    if (first) first.focus();
  }

  /* ==========================================================================
     Events
     ========================================================================== */
  function setMenu(open) {
    el.side.classList.toggle("is-open", open);
    el.menuBtn.setAttribute("aria-expanded", String(open));
    el.menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  function onDocClick(e) {
    const t = e.target;
    if (el.drawer.contains(t)) return; // the drawer has its own handler

    const action = t.closest("[data-action]");
    if (action) {
      const name = action.getAttribute("data-action");
      if (name === "new") { setMenu(false); openCreate(action); return; }
      if (name === "reset") {
        armConfirm(action, "Click again to reset", function () {
          S.reset();
          setMenu(false);
          A.toast("Demo data restored");
        });
        return;
      }
      if (name === "clear-filters") { clearFilters(); return; }
    }

    if (el.side.classList.contains("is-open")) {
      if (!el.side.contains(t)) setMenu(false);
      else if (t.closest(".side__panel a")) setMenu(false);
    }
  }

  function onKeydown(e) {
    if (state.drawer) {
      if (e.key === "Escape") { e.preventDefault(); closeDrawer(); return; }
      if (e.key === "Tab") trapTab(e);
      return;
    }
    if (e.key === "Escape") {
      if (el.side.classList.contains("is-open")) { setMenu(false); el.menuBtn.focus(); return; }
      if (document.activeElement === el.search && el.search.value) { el.search.value = ""; setQuery(""); return; }
    }
    if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
      e.preventDefault();
      el.search.focus();
      el.search.select();
    }
  }

  function onDrawerClick(e) {
    const t = e.target;
    if (t.closest("[data-close]")) { closeDrawer(); return; }
    const action = t.closest("[data-action]");
    if (!action) return;
    const name = action.getAttribute("data-action");
    if (name === "copy-link") copyLink(action);
    else if (name === "delete") armConfirm(action, "Click again to delete", deleteCurrent);
  }

  function onDrawerSubmit(e) {
    const form = e.target.closest("form[data-form]");
    if (!form) return;
    e.preventDefault();
    const kind = form.getAttribute("data-form");
    if (kind === "update") submitUpdate(form);
    else if (kind === "details") submitDetails(form);
    else if (kind === "create") submitCreate(form);
  }

  function onDrawerChange(e) {
    const t = e.target;
    const form = t.form;
    const kind = form ? form.getAttribute("data-form") : "";
    if (t.id === "u-stage") onStageChange(t);
    else if (kind === "create" && t.name === "mode") syncEquipment(form, "mode");
    else if (t.id === "c-equipment") syncEquipment(form, "equipment");
    if (t.getAttribute("aria-invalid") === "true" && String(t.value).trim()) clearError(t);
    if (kind === "details") onDetailsEdited(form);
  }

  function onDrawerInput(e) {
    const t = e.target;
    if (t.getAttribute && t.getAttribute("aria-invalid") === "true" && String(t.value).trim()) clearError(t);
    if (t.form && t.form.getAttribute("data-form") === "details") onDetailsEdited(t.form);
  }

  function onStoreChange() {
    renderList();
    const d = state.drawer;
    if (!d) return;
    if (d.mode === "detail") {
      const s = S.get(d.id);
      if (!s) {
        closeDrawer();
        A.toast(d.id + " was removed");
        return;
      }
      renderParts(s, { update: false, details: !isDetailsDirty() });
    } else if (d.mode === "create") {
      const next = qs("[data-next-id]", el.content);
      if (next) next.textContent = nextIdPreview();
    }
  }

  /* ==========================================================================
     Boot
     ========================================================================== */
  function init() {
    el.app = qs("[data-app]");
    el.side = qs("[data-side]");
    el.menuBtn = qs("[data-menu]");
    el.navCount = qs("[data-nav-count]");
    el.headMeta = qs("[data-head-meta]");
    el.pageTitle = qs("[data-page-title]");
    el.search = qs("[data-search]");
    el.filter = qs("[data-status-filter]");
    el.count = qs("[data-result-count]");
    el.table = qs(".ship-table");
    el.rows = qs("[data-rows]");
    el.empty = qs("[data-empty]");
    el.tiles = qsa(".stat[data-filter]");
    el.drawer = qs("[data-drawer]");
    el.panel = qs("[data-drawer-panel]");
    el.content = qs("[data-drawer-content]");
    if (!el.app || !el.rows || !el.drawer) return;

    const markHost = qs("[data-mark]");
    if (markHost) markHost.innerHTML = A.mark({ a: "#F4F2EC" });
    // common.js fills [data-icon] on boot; cover the case where it ran first or not at all.
    qsa("[data-icon]").forEach(function (n) {
      if (!n.firstElementChild) n.innerHTML = A.icon(n.getAttribute("data-icon"), n.getAttribute("data-icon-class"));
    });

    buildFilterOptions();

    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKeydown);
    el.menuBtn.addEventListener("click", function () { setMenu(!el.side.classList.contains("is-open")); });
    if (window.matchMedia) {
      const desktop = window.matchMedia("(min-width: 901px)");
      const onBreakpoint = function (ev) { if (ev.matches) setMenu(false); };
      if (desktop.addEventListener) desktop.addEventListener("change", onBreakpoint);
      else if (desktop.addListener) desktop.addListener(onBreakpoint);
    }

    el.search.addEventListener("input", function () { setQuery(el.search.value); });
    el.filter.addEventListener("change", function () { setFilter(el.filter.value); });
    el.tiles.forEach(function (tile) {
      tile.addEventListener("click", function () {
        const key = tile.getAttribute("data-filter");
        setFilter(state.filter === key ? "all" : key);
      });
    });
    el.rows.addEventListener("click", function (e) {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      // Let staff select text (say, to copy a container number) without opening the row.
      const sel = window.getSelection ? String(window.getSelection()) : "";
      if (sel && !e.target.closest(".row-btn")) return;
      const id = tr.getAttribute("data-id");
      openDetail(id, { id: id });
    });

    el.drawer.addEventListener("click", onDrawerClick);
    el.drawer.addEventListener("submit", onDrawerSubmit);
    el.drawer.addEventListener("change", onDrawerChange);
    el.drawer.addEventListener("input", onDrawerInput);
    el.panel.addEventListener("scroll", onDrawerScroll, true);

    renderList();
    S.subscribe(onStoreChange);

    // Keep "Updated 3 minutes ago" honest.
    setInterval(function () { if (!document.hidden) renderList(); }, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) renderList(); });

    // console.html#AVT-240117 opens that shipment, on load or when pasted later.
    // setHash uses replaceState, so the page's own hash updates never land here.
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
  }

  function openFromHash() {
    let hashId = "";
    try { hashId = S.normalizeId(decodeURIComponent(window.location.hash.slice(1))); } catch (e) { hashId = ""; }
    if (!hashId || !S.get(hashId)) return;
    if (state.drawer && state.drawer.mode === "detail" && state.drawer.id === hashId) return;
    openDetail(hashId, { id: hashId });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
