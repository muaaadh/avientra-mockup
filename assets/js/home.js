/* ==========================================================================
   Avientra — homepage behaviour
   ========================================================================== */
(function () {
  "use strict";

  var S = window.AvientraStore;
  var A = window.Avientra;
  var qs = A.qs, qsa = A.qsa, esc = S.escapeHtml;
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function seg(p, a, b) { return clamp((p - a) / (b - a), 0, 1); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function mix(a, b, t) { return a + (b - a) * t; }

  /* ------------------------------------------------------------------
     1. Lift scene: hero -> about, container swings aside
     ------------------------------------------------------------------ */
  function initLift() {
    var lift = qs(".lift");
    if (!lift) return;
    var sticky = qs(".lift__sticky", lift);
    var bg = qs(".lift__bg", lift);
    var gridDark = qs(".lift__grid--dark", lift);
    var gridLight = qs(".lift__grid--light", lift);
    var rig = qs(".crane__rig", lift);
    var swing = qs(".crane__swing", lift);
    var heroLayers = qsa('[data-layer="hero"]', lift);
    var heroFoot = qs(".hero__foot", lift);
    var about = qs('[data-layer="about"]', lift);
    var mq = window.matchMedia("(min-width: 861px) and (min-height: 560px) and (prefers-reduced-motion: no-preference)");

    var INK = [6, 18, 42], PAPER = [243, 240, 232];
    var pinned = false, visible = true, raf = 0;
    var lastY = window.scrollY, angle = 0, angVel = 0;

    function clearInline() {
      [bg, gridDark, gridLight, rig, about].concat(heroLayers).forEach(function (el) { el.removeAttribute("style"); });
      about.classList.remove("is-live");
    }

    function setPinned(on) {
      pinned = on;
      lift.classList.toggle("lift--pinned", on);
      clearInline();
      // a frame may already be queued: drop it so tick() never runs twice per frame
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      tick();
    }

    function apply() {
      // all layout reads first, then writes (no forced reflow mid-frame)
      var vh = window.innerHeight;
      var total = lift.offsetHeight - vh;
      var top = lift.getBoundingClientRect().top;
      var w = sticky.clientWidth;
      var p = total > 0 ? clamp(-top / total, 0, 1) : 0;

      // hero copy lifts away; once faded it must not catch clicks over the about layer
      var h = seg(p, 0.04, 0.4);
      heroLayers.forEach(function (el) {
        el.style.opacity = String(1 - h);
        el.style.transform = "translate3d(0," + (-h * vh * 0.12).toFixed(1) + "px,0)";
        el.style.pointerEvents = h > 0.5 ? "none" : "";
      });

      // container swings to the right and settles
      var m = easeInOut(seg(p, 0.12, 0.7));
      rig.style.setProperty("--cx", (m * w * 0.25).toFixed(1) + "px");
      rig.style.setProperty("--cy", (m * vh * 0.06).toFixed(1) + "px");
      rig.style.setProperty("--cs", (1 - 0.2 * m).toFixed(4));

      // ink -> paper
      var b = easeInOut(seg(p, 0.28, 0.62));
      bg.style.backgroundColor = "rgb(" + Math.round(mix(INK[0], PAPER[0], b)) + "," + Math.round(mix(INK[1], PAPER[1], b)) + "," + Math.round(mix(INK[2], PAPER[2], b)) + ")";
      gridDark.style.opacity = String(1 - b);
      gridLight.style.opacity = String(b);

      // about fades up
      var a = easeInOut(seg(p, 0.46, 0.8));
      about.style.opacity = String(a);
      about.style.transform = "translate3d(0," + ((1 - a) * 48).toFixed(1) + "px,0)";
      about.classList.toggle("is-live", a > 0.5);

      return m;
    }

    function tick() {
      raf = 0;
      var y = window.scrollY;
      var dy = y - lastY;
      lastY = y;
      var lean = 0;
      if (pinned) lean = -2.2 * apply();

      if (!reducedMotion.matches) {
        // damped spring: scrolling gives the container a little swing
        var target = clamp(-dy * 0.1, -6, 6);
        angVel += (target - angle) * 0.04;
        angVel *= 0.88;
        angle += angVel;
        swing.style.transform = "rotate(" + (angle + lean).toFixed(3) + "deg)";
        if (visible && (Math.abs(angVel) > 0.002 || Math.abs(angle) > 0.01 || dy !== 0)) schedule();
      } else if (angle || angVel) {
        // motion was switched off mid-swing: drop the leftover rotation
        angle = angVel = 0;
        swing.style.removeProperty("transform");
      }
    }
    function schedule() { if (!raf) raf = requestAnimationFrame(tick); }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        if (visible) schedule();
      }).observe(lift);
    }

    // keep lastY current while off screen so re-entry does not read as one huge scroll jump
    window.addEventListener("scroll", function () { if (visible) schedule(); else lastY = window.scrollY; }, { passive: true });

    // keyboard focus into the faded quick-track form: bring the hero back into view
    // (only when mostly faded; at that point pointer events are off, so this is keyboard only)
    if (heroFoot) heroFoot.addEventListener("focusin", function () {
      if (!pinned || !(parseFloat(heroFoot.style.opacity) < 0.5)) return;
      var top = lift.getBoundingClientRect().top;
      if (top < 0) window.scrollTo(0, window.scrollY + top);
    });
    window.addEventListener("resize", function () { if (pinned) schedule(); });
    var onChange = function () { setPinned(mq.matches); };
    if (mq.addEventListener) mq.addEventListener("change", onChange); else mq.addListener(onChange);
    setPinned(mq.matches);
  }

  /* ------------------------------------------------------------------
     2. Quick track form (hero)
     ------------------------------------------------------------------ */
  function initQuickTrack() {
    var form = qs(".quicktrack");
    if (!form) return;
    var input = qs("#qt-id", form);
    var hint = qs(".quicktrack__hint", form);
    var hintHtml = hint.innerHTML;

    function showError() {
      input.setAttribute("aria-invalid", "true");
      hint.classList.add("is-error");
      hint.textContent = "Tracking numbers look like AVT-240117.";
    }
    function clearError() {
      if (input.getAttribute("aria-invalid") !== "true") return;
      input.removeAttribute("aria-invalid");
      hint.classList.remove("is-error");
      hint.innerHTML = hintHtml;
      bindDemo();
    }
    function bindDemo() {
      var demo = qs(".quicktrack__demo", form);
      if (demo) demo.addEventListener("click", function () {
        input.value = demo.getAttribute("data-demo-id");
        go();
      });
    }
    function go() {
      var id = S.normalizeId(input.value);
      if (!id) { showError(); input.focus(); return; }
      window.location.href = S.trackingUrl(id);
    }
    form.addEventListener("submit", function (e) { e.preventDefault(); go(); });
    input.addEventListener("input", clearError);
    bindDemo();
  }

  /* ------------------------------------------------------------------
     3. Statement: words fill in as you scroll
     ------------------------------------------------------------------ */
  function initFill() {
    var el = qs("[data-fill]");
    if (!el) return;
    var highlight = { "can't": 1, "afford": 1, "delays.": 1 };
    var text = el.textContent.trim();
    var words = text.split(/\s+/);
    // aria-label is not allowed on a <p>, so keep a real sr-only copy and hide the word spans
    el.innerHTML = '<span class="sr-only">' + esc(text) + '</span><span aria-hidden="true">' + words.map(function (w) {
      return '<span class="w' + (highlight[w] ? " hl" : "") + '">' + esc(w) + "</span>";
    }).join(" ") + "</span>";
    var spans = qsa(".w", el);
    if (reducedMotion.matches) { spans.forEach(function (s) { s.classList.add("on"); }); return; }

    var ticking = false;
    function update() {
      ticking = false;
      var r = el.getBoundingClientRect();
      var vh = window.innerHeight;
      var start = vh * 0.85, end = vh * 0.35;
      var p = clamp((start - r.top) / (start - end + r.height * 0.6), 0, 1);
      var lit = Math.round(p * spans.length);
      for (var i = 0; i < spans.length; i++) spans[i].classList.toggle("on", i < lit);
    }
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  /* ------------------------------------------------------------------
     4. Routes board: rows from the store, scramble in on reveal
     ------------------------------------------------------------------ */
  function initBoard() {
    var board = qs("[data-board]");
    if (!board) return;
    var table = qs(".board__table", board);
    var rows = S.ORIGINS.map(function (o) {
      return '<div class="board__row" role="row">' +
        '<span role="cell" class="board__city" data-scramble>' + esc(o.city) + "</span>" +
        '<span role="cell" class="board__code" data-scramble>' + esc(o.code) + "</span>" +
        '<span role="cell" class="board__muted col-country" data-scramble>' + esc(o.country) + "</span>" +
        '<span role="cell" class="col-mode" data-scramble>FCL · LCL</span>' +
        '<span role="cell" class="board__code" data-scramble>MLE</span>' +
        '<span role="cell" class="board__status col-status">Booking open</span>' +
      "</div>";
    }).join("");
    table.insertAdjacentHTML("beforeend", rows);

    // Maldives time
    var clock = qs("[data-clock]", board);
    function tickClock() {
      try {
        var t = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Indian/Maldives" }).format(new Date());
        clock.textContent = "Malé " + t + " MVT";
      } catch (e) { clock.textContent = ""; }
    }
    tickClock();
    setInterval(tickClock, 30000);

    if (reducedMotion.matches || !("IntersectionObserver" in window)) return;

    // opacity (not visibility) so the port names stay in the accessibility tree and find-in-page
    var cells = qsa("[data-scramble]", board);
    cells.forEach(function (c) { c.setAttribute("data-final", c.textContent); c.style.opacity = "0"; });
    var CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

    function scramble(cell, delay) {
      var final = cell.getAttribute("data-final");
      var dur = 520 + Math.random() * 260;
      var startAt = null;
      function frame(t) {
        if (startAt === null) { startAt = t; cell.style.opacity = ""; }
        var k = clamp((t - startAt) / dur, 0, 1);
        var reveal = Math.floor(k * final.length);
        var out = "";
        for (var i = 0; i < final.length; i++) {
          var ch = final[i];
          out += (i < reveal || ch === " " || ch === "·") ? ch : CHARS[(Math.random() * CHARS.length) | 0];
        }
        cell.textContent = out;
        if (k < 1) requestAnimationFrame(frame); else cell.textContent = final;
      }
      // wait with a timer, not ~50 idle rAF callbacks per frame
      setTimeout(function () { requestAnimationFrame(frame); }, delay);
    }

    var io = new IntersectionObserver(function (entries) {
      if (!entries.some(function (en) { return en.isIntersecting; })) return;
      io.disconnect();
      qsa(".board__row:not(.board__row--head)", board).forEach(function (row, r) {
        qsa("[data-scramble]", row).forEach(function (cell, c) { scramble(cell, r * 70 + c * 40); });
      });
    }, { threshold: 0.2 });
    io.observe(board);
  }

  /* ------------------------------------------------------------------
     5. Tracking showcase: live card reading the demo store
     ------------------------------------------------------------------ */
  function initShowcase() {
    var tabs = qs("[data-tabs]");
    var body = qs("[data-tcard]");
    if (!tabs || !body) return;
    var ids = ["AVT-240117", "AVT-240092", "AVT-240108"];
    var current = ids[0];
    var swapTimer = 0;
    // the first bar waits at 0% until the card is on screen, then fills
    var barShown = !("IntersectionObserver" in window) || reducedMotion.matches;

    // built once; selection only updates attributes, so a focused tab is never destroyed
    function renderTabs() {
      tabs.innerHTML = ids.map(function (id) {
        return '<button class="tcard__tab" type="button" role="tab" id="tab-' + esc(id) + '" aria-controls="tcard-panel" data-id="' + esc(id) + '">' + esc(id) + "</button>";
      }).join("");
      syncTabs();
    }
    function syncTabs() {
      qsa("[data-id]", tabs).forEach(function (b) {
        var on = b.getAttribute("data-id") === current;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
    }

    function etaBlock(s) {
      var i = S.stageIndex(s.status);
      if (s.status === "delivered") {
        var d = lastEvent(s, "delivered");
        return { label: "Delivered", value: S.fmtDate(d ? d.at : s.updatedAt, "TBC") };
      }
      if (i >= S.stageIndex("arrived")) {
        var a = lastEvent(s, "arrived");
        return { label: "Arrived Malé", value: S.fmtDate(a ? a.at : s.eta, "TBC") };
      }
      return { label: "ETA Malé", value: S.fmtDate(s.eta, "TBC") };
    }
    function lastEvent(s, code) {
      for (var i = s.events.length - 1; i >= 0; i--) if (s.events[i].code === code) return s.events[i];
      return null;
    }

    body.id = "tcard-panel";
    body.setAttribute("role", "tabpanel");

    function render(animate) {
      var s = S.get(current);
      body.setAttribute("aria-labelledby", "tab-" + current);
      if (!s) {
        body.innerHTML = '<p class="muted">This demo shipment was removed in the console. <a class="link" href="console.html">Reset the demo data</a> to bring it back.</p>';
        return;
      }
      if (!s.events) s.events = [];
      var st = S.stage(s.status);
      var pct = Math.round(S.progress(s) * 100);
      var eta = etaBlock(s);
      var dest = s.destination || S.DESTINATION;
      var events = s.events.slice(-3).reverse();
      var startEmpty = animate || !barShown;
      body.innerHTML =
        '<div class="tcard__top">' +
          '<div><span class="tcard__label">Tracking no.</span><strong class="tcard__id display">' + esc(s.id) + "</strong></div>" +
          '<span class="pill pill--' + esc(s.status) + '">' + esc(st ? st.short : s.status) + "</span>" +
        "</div>" +
        '<div class="tcard__route">' +
          "<div><b>" + esc(s.origin ? s.origin.city : "") + '</b><span class="mono">' + esc(s.origin ? s.origin.code : "") + "</span></div>" +
          '<div class="tprog" data-p="' + pct + '" style="--p:' + (startEmpty ? 0 : pct) + '%" role="img" aria-label="' + pct + '% of the journey complete"><span class="tprog__fill"></span><span class="tprog__ship">' + A.icon("ship") + "</span></div>" +
          "<div><b>" + esc(dest.city) + '</b><span class="mono">' + esc(dest.code) + "</span></div>" +
        "</div>" +
        '<dl class="tcard__meta">' +
          "<div><dt>" + esc(eta.label) + "</dt><dd>" + esc(eta.value) + "</dd></div>" +
          "<div><dt>Load</dt><dd>" + esc(s.mode) + " · " + esc(String(s.equipment || "").replace("LCL consolidation", "Shared")) + "</dd></div>" +
          "<div><dt>Vessel</dt><dd>" + esc(s.vessel || "TBC") + "</dd></div>" +
        "</dl>" +
        '<ol class="tcard__events">' + events.map(function (e) {
          var es = S.stage(e.code);
          return '<li><time datetime="' + esc(e.at) + '">' + esc(S.fmtDateTime(e.at, "")) + "</time><b>" + esc(es ? es.label : e.code) + "</b><span>" + esc(e.location) + "</span></li>";
        }).join("") + "</ol>" +
        '<a class="tcard__link" href="' + esc(S.trackingUrl(s.id)) + '"><span>Open full tracking</span>' + A.icon("arrow") + "</a>";

      if (animate && barShown) {
        var bar = qs(".tprog", body);
        requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.setProperty("--p", pct + "%"); }); });
      }
    }

    function select(id, focus) {
      if (id === current) return;
      current = id;
      syncTabs();
      if (focus) qs('[data-id="' + id + '"]', tabs).focus();
      clearTimeout(swapTimer);
      if (reducedMotion.matches) { body.classList.remove("is-swapping"); render(false); return; }
      body.classList.add("is-swapping");
      swapTimer = setTimeout(function () { render(true); body.classList.remove("is-swapping"); }, 180);
    }

    tabs.addEventListener("click", function (e) {
      var b = e.target.closest("[data-id]");
      if (b) select(b.getAttribute("data-id"), false);
    });
    tabs.addEventListener("keydown", function (e) {
      var i = ids.indexOf(current), n = -1;
      if (e.key === "ArrowRight") n = (i + 1) % ids.length;
      else if (e.key === "ArrowLeft") n = (i - 1 + ids.length) % ids.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = ids.length - 1;
      if (n < 0) return;
      e.preventDefault();
      select(ids[n], true);
    });

    renderTabs();
    render(false);
    S.subscribe(function () { render(false); });

    // fill the bar when the card scrolls into view; reads the bar that is current
    // at that moment, so a tab switch or a store update before then is respected
    if (!barShown) {
      var io = new IntersectionObserver(function (en) {
        if (!en.some(function (x) { return x.isIntersecting; })) return;
        io.disconnect();
        setTimeout(function () {
          barShown = true;
          var bar = qs(".tprog", body);
          if (bar) bar.style.setProperty("--p", bar.getAttribute("data-p") + "%");
        }, 250);
      }, { threshold: 0.4 });
      io.observe(body);
    }
  }

  /* ------------------------------------------------------------------
     6. FAQ: animated open/close on native <details>
     ------------------------------------------------------------------ */
  function initFaq() {
    qsa(".qa").forEach(function (d) {
      var summary = qs("summary", d);
      var panel = qs(".qa__a", d);
      var busy = false;
      summary.addEventListener("click", function (e) {
        if (reducedMotion.matches || !panel.animate) return;
        e.preventDefault();
        if (busy) return;
        busy = true;
        var opts = { duration: 360, easing: "cubic-bezier(.2,.7,.1,1)" };
        if (d.open) {
          var h = panel.offsetHeight;
          d.classList.add("is-closing"); // flips the +/x icon now, not after the collapse
          var anim = panel.animate([{ height: h + "px", opacity: 1 }, { height: "0px", opacity: 0 }], opts);
          anim.onfinish = function () { d.open = false; d.classList.remove("is-closing"); busy = false; };
        } else {
          d.open = true;
          var h2 = panel.offsetHeight;
          var anim2 = panel.animate([{ height: "0px", opacity: 0 }, { height: h2 + "px", opacity: 1 }], opts);
          anim2.onfinish = function () { busy = false; };
        }
      });
    });
  }

  /* ------------------------------------------------------------------
     7. Quote form (demo: validates and shows a confirmation)
     ------------------------------------------------------------------ */
  function initQuote() {
    var form = qs("[data-quote]");
    if (!form) return;
    var done = qs("[data-quote-done]");
    var nameOut = qs("[data-quote-name]");

    function setError(input, show) {
      var err = input.closest(".field").querySelector(".field__err");
      if (show) { input.setAttribute("aria-invalid", "true"); if (err) { err.hidden = false; input.setAttribute("aria-describedby", err.id || (err.id = "err-" + input.name)); } }
      else {
        input.removeAttribute("aria-invalid");
        // a hidden element referenced by aria-describedby is still read out, so drop the link
        input.removeAttribute("aria-describedby");
        if (err) err.hidden = true;
      }
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = form.elements.name, phone = form.elements.phone;
      var bad = [];
      setError(name, !name.value.trim()); if (!name.value.trim()) bad.push(name);
      var digits = phone.value.replace(/\D/g, "");
      setError(phone, digits.length < 7); if (digits.length < 7) bad.push(phone);
      if (bad.length) { bad[0].focus(); return; }
      var first = name.value.trim().split(/\s+/)[0];
      nameOut.textContent = first ? ", " + first : "";
      form.hidden = true;
      done.hidden = false;
      done.focus();
    });
    form.addEventListener("input", function (e) {
      if (e.target.getAttribute("aria-invalid") === "true") setError(e.target, false);
    });
    qs("[data-quote-reset]").addEventListener("click", function () {
      form.reset();
      done.hidden = true;
      form.hidden = false;
      form.elements.name.focus();
    });
  }

  function boot() {
    initLift();
    initQuickTrack();
    initFill();
    initBoard();
    initShowcase();
    initFaq();
    initQuote();
    A.initReveal();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
