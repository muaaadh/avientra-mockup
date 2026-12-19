/* ==========================================================================
   Avientra — demo shipment store
   localStorage-backed so the Console (staff) and Track (customer) pages share
   the same data in one browser. In production this module is the only thing
   that changes: swap the storage calls for API/Supabase calls.

   Shipment shape:
   {
     id: "AVT-240117",                 // public tracking number
     customer: "Coral Build Pvt Ltd",  // shown masked on the public page
     cargo: "Porcelain floor tiles",
     packages: "22 pallets", weight: "18,400 kg", volume: "58 CBM",
     mode: "FCL" | "LCL", equipment: "40' HC" | "20' GP" | "LCL consolidation",
     container: "AVTU 240117 0" | "",
     origin:      { city, country, port, code },   // code = UN/LOCODE
     destination: { city, country, port, code },
     deliverTo: "Hulhumalé Phase 2",
     vessel: "MV Sea Lantern", voyage: "0425W",
     bookedAt, etd, eta, updatedAt: ISO strings,
     status: one of STAGES[].code,
     events: [{ code, at, location, note }]     // oldest first
   }
   ========================================================================== */
(function (global) {
  "use strict";

  var KEY = "avientra.shipments.v1";
  var CHANGE_EVENT = "avientra:change";

  var STAGES = [
    { code: "booked",    label: "Booking confirmed",        short: "Booked" },
    { code: "received",  label: "Cargo received at origin", short: "Received" },
    { code: "departed",  label: "Departed origin port",     short: "Departed" },
    { code: "transit",   label: "In transit to Malé",       short: "In transit" },
    { code: "arrived",   label: "Arrived at Malé",          short: "Arrived" },
    { code: "customs",   label: "Customs clearance",        short: "Customs" },
    { code: "delivery",  label: "Out for delivery",         short: "Out for delivery" },
    { code: "delivered", label: "Delivered",                short: "Delivered" }
  ];

  var ORIGINS = [
    { city: "Shanghai",  country: "China",     port: "Port of Shanghai",           code: "CNSHA" },
    { city: "Ningbo",    country: "China",     port: "Port of Ningbo-Zhoushan",    code: "CNNGB" },
    { city: "Shenzhen",  country: "China",     port: "Port of Shenzhen (Yantian)", code: "CNYTN" },
    { city: "Guangzhou", country: "China",     port: "Port of Guangzhou (Nansha)", code: "CNNSA" },
    { city: "Chennai",   country: "India",     port: "Chennai Port",               code: "INMAA" },
    { city: "Tuticorin", country: "India",     port: "V.O. Chidambaranar Port",    code: "INTUT" },
    { city: "Mumbai",    country: "India",     port: "Nhava Sheva (JNPT)",         code: "INNSA" },
    { city: "Kochi",     country: "India",     port: "Cochin Port",                code: "INCOK" },
    { city: "Jakarta",   country: "Indonesia", port: "Tanjung Priok",              code: "IDJKT" },
    { city: "Surabaya",  country: "Indonesia", port: "Tanjung Perak",              code: "IDSUB" }
  ];

  var MALE = { city: "Malé", country: "Maldives", port: "Malé Commercial Harbour", code: "MVMLE" };

  /* ---------- helpers ---------- */
  function iso(daysFromNow, hour, minute) {
    var d = new Date();
    d.setSeconds(0, 0);
    d.setDate(d.getDate() + daysFromNow);
    if (hour != null) d.setHours(hour, minute || 0);
    return d.toISOString();
  }
  /** ISO time n hours before now (keeps "today" seed events in the past at any time of day). */
  function hoursAgo(n) { var d = new Date(); d.setSeconds(0, 0); d.setTime(d.getTime() - n * 36e5); return d.toISOString(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function origin(code) { for (var i = 0; i < ORIGINS.length; i++) if (ORIGINS[i].code === code) return clone(ORIGINS[i]); return null; }

  function stageIndex(code) {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].code === code) return i;
    return -1;
  }
  function stage(code) { var i = stageIndex(code); return i < 0 ? null : STAGES[i]; }

  /** "avt 240117", "AVT240117", " avt-240117 " -> "AVT-240117". Returns "" for junk. */
  function normalizeId(raw) {
    var s = String(raw || "").toUpperCase().replace(/\s+/g, "");
    var m = s.match(/^AVT-?(\d{6})$/) || s.match(/^(\d{6})$/);
    return m ? "AVT-" + m[1] : "";
  }

  /* ---------- seed data (dates relative to today so the demo always looks live) ---------- */
  function seed() {
    var s = [];

    s.push({
      id: "AVT-240117", customer: "Coral Build Pvt Ltd",
      cargo: "Porcelain floor tiles", packages: "22 pallets", weight: "18,400 kg", volume: "58 CBM",
      mode: "FCL", equipment: "40' HC", container: "AVTU 240117 0",
      origin: origin("CNSHA"), destination: clone(MALE), deliverTo: "Hulhumalé Phase 2",
      vessel: "MV Sea Lantern", voyage: "0425W",
      bookedAt: iso(-16, 10, 5), etd: iso(-9, 18, 0), eta: iso(4, 8, 0),
      status: "transit",
      events: [
        { code: "booked",   at: iso(-16, 10, 5),  location: "Shanghai, CN",           note: "Booking confirmed. Supplier notified for pickup." },
        { code: "received", at: iso(-12, 15, 40), location: "Origin warehouse, Shanghai", note: "22 pallets received and checked against packing list." },
        { code: "departed", at: iso(-9, 18, 0),   location: "Port of Shanghai (CNSHA)", note: "Loaded on MV Sea Lantern, voyage 0425W." },
        { code: "transit",  at: iso(-2, 6, 30),   location: "Colombo, Sri Lanka (LKCMB)", note: "Transshipped onto feeder vessel for Malé. On schedule." }
      ]
    });

    s.push({
      id: "AVT-240092", customer: "Reef Mart",
      cargo: "Packaged food and household goods", packages: "14 pallets", weight: "6,200 kg", volume: "21 CBM",
      mode: "LCL", equipment: "LCL consolidation", container: "",
      origin: origin("INMAA"), destination: clone(MALE), deliverTo: "Majeedhee Magu, Malé",
      vessel: "MV Laccadive Star", voyage: "118S",
      bookedAt: iso(-12, 9, 20), etd: iso(-8, 16, 0), eta: iso(-1, 7, 0),
      status: "customs",
      events: [
        { code: "booked",   at: iso(-12, 9, 20),  location: "Chennai, IN",              note: "Booking confirmed for the next LCL sailing." },
        { code: "received", at: iso(-10, 11, 5),  location: "Chennai CFS",              note: "Consolidated with 3 other Avientra shipments." },
        { code: "departed", at: iso(-8, 16, 0),   location: "Chennai Port (INMAA)",     note: "Sailed on MV Laccadive Star, voyage 118S." },
        { code: "transit",  at: iso(-5, 9, 0),    location: "Laccadive Sea",            note: "Sailing on schedule." },
        { code: "arrived",  at: iso(-1, 7, 0),    location: "Malé Commercial Harbour",  note: "Vessel berthed. Cargo discharged." },
        { code: "customs",  at: hoursAgo(3),      location: "Maldives Customs, Malé",   note: "Declaration lodged. Inspection booked for today." }
      ]
    });

    s.push({
      id: "AVT-240066", customer: "Lagoon Living",
      cargo: "Teak furniture", packages: "118 cartons", weight: "9,850 kg", volume: "31 CBM",
      mode: "FCL", equipment: "20' GP", container: "AVTU 240066 1",
      origin: origin("IDSUB"), destination: clone(MALE), deliverTo: "Hulhumalé Phase 1",
      vessel: "MV Java Crest", voyage: "072W",
      bookedAt: iso(-34, 14, 0), etd: iso(-26, 20, 0), eta: iso(-9, 6, 0),
      status: "delivered",
      events: [
        { code: "booked",    at: iso(-34, 14, 0),  location: "Surabaya, ID",            note: "Booking confirmed." },
        { code: "received",  at: iso(-29, 10, 30), location: "Supplier factory, Jepara", note: "Container stuffed and sealed at factory." },
        { code: "departed",  at: iso(-26, 20, 0),  location: "Tanjung Perak (IDSUB)",   note: "Sailed on MV Java Crest, voyage 072W." },
        { code: "transit",   at: iso(-17, 8, 0),   location: "Port Klang, Malaysia (MYPKG)", note: "Transshipment complete." },
        { code: "arrived",   at: iso(-9, 6, 0),    location: "Malé Commercial Harbour",  note: "Discharged." },
        { code: "customs",   at: iso(-8, 13, 20),  location: "Maldives Customs, Malé",   note: "Cleared. Duty settled." },
        { code: "delivery",  at: iso(-7, 8, 10),   location: "Malé to Hulhumalé",        note: "Truck dispatched." },
        { code: "delivered", at: iso(-7, 11, 45),  location: "Hulhumalé Phase 1",        note: "Delivered and signed for." }
      ]
    });

    s.push({
      id: "AVT-240108", customer: "Island Provisions",
      cargo: "Rice, sugar and dry goods", packages: "640 bags", weight: "16,000 kg", volume: "24 CBM",
      mode: "LCL", equipment: "LCL consolidation", container: "",
      origin: origin("INTUT"), destination: clone(MALE), deliverTo: "Villimalé",
      vessel: "MV Gulf Runner", voyage: "33N",
      bookedAt: iso(-10, 8, 0), etd: iso(-7, 19, 0), eta: iso(-2, 6, 30),
      status: "delivery",
      events: [
        { code: "booked",   at: iso(-10, 8, 0),  location: "Tuticorin, IN",           note: "Booking confirmed." },
        { code: "received", at: iso(-8, 12, 0),  location: "Tuticorin CFS",           note: "Cargo received. Weight verified." },
        { code: "departed", at: iso(-7, 19, 0),  location: "V.O. Chidambaranar Port (INTUT)", note: "Sailed on MV Gulf Runner." },
        { code: "transit",  at: iso(-5, 7, 0),   location: "Laccadive Sea",           note: "On schedule." },
        { code: "arrived",  at: iso(-2, 6, 30),  location: "Malé Commercial Harbour", note: "Discharged." },
        { code: "customs",  at: iso(-1, 10, 0),  location: "Maldives Customs, Malé",  note: "Cleared." },
        { code: "delivery", at: hoursAgo(1.5),   location: "Malé to Villimalé",       note: "On the ferry run. Driver will call on arrival." }
      ]
    });

    s.push({
      id: "AVT-240125", customer: "Atoll Steel Works",
      cargo: "Steel rebar and mesh", packages: "38 bundles", weight: "24,700 kg", volume: "33 CBM",
      mode: "FCL", equipment: "40' GP", container: "AVTU 240125 1",
      origin: origin("IDJKT"), destination: clone(MALE), deliverTo: "Thilafushi",
      vessel: "MV Sunda Pearl", voyage: "015W",
      bookedAt: iso(-8, 11, 0), etd: iso(-1, 22, 0), eta: iso(11, 7, 0),
      status: "departed",
      events: [
        { code: "booked",   at: iso(-8, 11, 0),  location: "Jakarta, ID",           note: "Booking confirmed." },
        { code: "received", at: iso(-4, 9, 30),  location: "Origin warehouse, Jakarta", note: "Bundles received and lashed." },
        { code: "departed", at: iso(-1, 22, 0),  location: "Tanjung Priok (IDJKT)", note: "Sailed on MV Sunda Pearl, voyage 015W." }
      ]
    });

    s.push({
      id: "AVT-240131", customer: "Hulhu Interiors",
      cargo: "Sanitary ware and fittings", packages: "64 crates", weight: "11,300 kg", volume: "52 CBM",
      mode: "FCL", equipment: "40' HC", container: "",
      origin: origin("CNNGB"), destination: clone(MALE), deliverTo: "Hulhumalé Phase 2",
      vessel: "", voyage: "",
      bookedAt: iso(-1, 16, 45), etd: iso(5, 12, 0), eta: iso(21, 8, 0),
      status: "booked",
      events: [
        { code: "booked", at: iso(-1, 16, 45), location: "Ningbo, CN", note: "Booking confirmed. Supplier pickup scheduled." }
      ]
    });

    s.forEach(function (x) { x.updatedAt = x.events[x.events.length - 1].at; x.demo = true; });
    return s;
  }

  /* ---------- persistence ---------- */
  var memory = null; // fallback when localStorage is unavailable (private mode, file://)

  function read() {
    try {
      var raw = global.localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* fall through */ }
    if (memory) return memory;
    var fresh = seed();
    write(fresh, true);
    return fresh;
  }
  function write(list, silent) {
    memory = list;
    try { global.localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* memory only */ }
    if (!silent) {
      try { global.dispatchEvent(new CustomEvent(CHANGE_EVENT)); } catch (e) {}
    }
  }

  /* ---------- public API ---------- */
  function all() {
    return read().slice().sort(function (a, b) { return new Date(b.updatedAt) - new Date(a.updatedAt); });
  }
  function get(id) {
    var key = normalizeId(id);
    if (!key) return null;
    var list = read();
    for (var i = 0; i < list.length; i++) if (list[i].id === key) return clone(list[i]);
    return null;
  }
  function nextId() {
    var max = 240000;
    read().forEach(function (s) { var n = parseInt(s.id.slice(4), 10); if (n > max) max = n; });
    return "AVT-" + String(max + 1);
  }

  /** data: any shipment fields; origin may be a UN/LOCODE string. Returns the created shipment. */
  function create(data) {
    data = data || {};
    var now = new Date().toISOString();
    var o = typeof data.origin === "string" ? origin(data.origin) : (data.origin || origin("CNSHA"));
    var s = {
      id: nextId(),
      customer: data.customer || "",
      cargo: data.cargo || "",
      packages: data.packages || "", weight: data.weight || "", volume: data.volume || "",
      mode: data.mode || "FCL", equipment: data.equipment || (data.mode === "LCL" ? "LCL consolidation" : "40' HC"),
      container: data.container || "",
      origin: o, destination: clone(MALE), deliverTo: data.deliverTo || "Malé",
      vessel: data.vessel || "", voyage: data.voyage || "",
      bookedAt: now, etd: data.etd || "", eta: data.eta || "",
      status: "booked",
      events: [{ code: "booked", at: now, location: (o ? o.city + ", " + o.country : ""), note: data.note || "Booking confirmed." }],
      updatedAt: now
    };
    var list = read();
    list.push(s);
    write(list);
    return clone(s);
  }

  function update(id, patch) {
    var key = normalizeId(id);
    var list = read();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === key) {
        var p = clone(patch || {});
        if (typeof p.origin === "string") p.origin = origin(p.origin);
        delete p.id; delete p.events;
        Object.assign(list[i], p);
        list[i].updatedAt = new Date().toISOString();
        write(list);
        return clone(list[i]);
      }
    }
    return null;
  }

  /** Adds a milestone and moves the shipment to that status. event: { code, location, note, at? } */
  function addEvent(id, event) {
    var key = normalizeId(id);
    if (!stage(event && event.code)) throw new Error("Unknown status: " + (event && event.code));
    var list = read();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === key) {
        var ev = { code: event.code, at: event.at || new Date().toISOString(), location: event.location || "", note: event.note || "" };
        list[i].events.push(ev);
        list[i].events.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
        var last = list[i].events[list[i].events.length - 1];
        list[i].status = last.code;
        list[i].updatedAt = new Date().toISOString();
        write(list);
        return clone(list[i]);
      }
    }
    return null;
  }

  function remove(id) {
    var key = normalizeId(id);
    write(read().filter(function (s) { return s.id !== key; }));
  }

  function reset() { write(seed()); }

  /** fn() runs whenever data changes in this tab or another tab. Returns an unsubscribe function. */
  function subscribe(fn) {
    function onStorage(e) { if (e.key === KEY) { memory = null; fn(); } }
    global.addEventListener(CHANGE_EVENT, fn);
    global.addEventListener("storage", onStorage);
    return function () { global.removeEventListener(CHANGE_EVENT, fn); global.removeEventListener("storage", onStorage); };
  }

  /** 0..1 along the journey, based on the current status. */
  function progress(s) {
    var i = stageIndex(s && s.status);
    return i < 0 ? 0 : i / (STAGES.length - 1);
  }

  /* ---------- formatting ---------- */
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  /** "19 Dec 2026" */
  function fmtDate(isoStr, fallback) {
    var none = fallback == null ? "TBC" : fallback;
    if (!isoStr) return none;
    var d = new Date(isoStr);
    if (isNaN(d)) return none;
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  /** "19 Dec, 14:20" */
  function fmtDateTime(isoStr, fallback) {
    var none = fallback == null ? "TBC" : fallback;
    if (!isoStr) return none;
    var d = new Date(isoStr);
    if (isNaN(d)) return none;
    return d.getDate() + " " + MONTHS[d.getMonth()] + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  /** "3 hours ago", "in 4 days" */
  function relative(isoStr) {
    if (!isoStr) return "";
    var diff = new Date(isoStr) - new Date();
    var abs = Math.abs(diff), past = diff < 0;
    var units = [["day", 864e5], ["hour", 36e5], ["minute", 6e4]];
    for (var i = 0; i < units.length; i++) {
      var n = Math.floor(abs / units[i][1]);
      if (n >= 1) { var t = n + " " + units[i][0] + (n > 1 ? "s" : ""); return past ? t + " ago" : "in " + t; }
    }
    return "just now";
  }
  /** "Coral Build Pvt Ltd" -> "Co*** Bu*** Pvt Ltd" (keeps short legal words) */
  function maskName(name) {
    return String(name || "").split(/\s+/).map(function (w) {
      if (/^(pvt|ltd|llc|co|inc|plc|&)\.?$/i.test(w) || w.length <= 2) return w;
      return w.slice(0, 2) + "***";
    }).join(" ");
  }
  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function trackingUrl(id) { return "track.html?id=" + encodeURIComponent(normalizeId(id) || id); }

  global.AvientraStore = {
    KEY: KEY,
    STAGES: STAGES,
    ORIGINS: ORIGINS,
    DESTINATION: MALE,
    DEMO_IDS: ["AVT-240117", "AVT-240092", "AVT-240108", "AVT-240066"],
    stage: stage,
    peekNextId: nextId,
    stageIndex: stageIndex,
    normalizeId: normalizeId,
    all: all,
    get: get,
    create: create,
    update: update,
    addEvent: addEvent,
    remove: remove,
    reset: reset,
    subscribe: subscribe,
    progress: progress,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    relative: relative,
    maskName: maskName,
    escapeHtml: escapeHtml,
    trackingUrl: trackingUrl
  };
})(window);
