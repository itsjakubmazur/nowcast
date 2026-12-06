// Časový pás pod mapou — jedna osa času ve třech měřítkách.
//
// Předpověď je vždycky "jaké počasí bude TADY v TENHLE čas". Appka to dřív
// rozdělila na panely podle druhu dat (srážky 2 h, meteogram dne, týden), takže
// si člověk čas skládal sám. Pás je jedna vodorovná osa, která se jen přibližuje
// a oddaluje:
//
//   Radar   minulost + vlastní extrapolace po 10 min. Kurzor je #timeline
//           a ŘÍDÍ MAPU — to je jediné měřítko, pro které máme pole srážek.
//   2 dny   hodinová teplota s pásem nejistoty, srážky, noci, čára 0 °C.
//   Týden   denní rozpětí teplot na společné stupnici a úhrny.
//
// U 2 dnů a týdne kurzor mapu NEŘÍDÍ (model po hodinách jako vrstvu nemáme)
// a pás to říká nahlas, místo aby tiše ukazoval radar a tvářil se jako
// předpověď na čtvrtek.
//
// Osa je vodorovná schválně: čas v grafu každý čte zleva doprava. Svislá
// verze se zkoušela v návrhu a křivka "uhýbající doprava, když jedeš dolů"
// se musela učit.

import { state } from "./state.js";
import { esc, num, tminus, locDateStr } from "./utils.js";
import { toggleDayDetail, openDayDetail } from "./forecast.js";

const DAYS = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
const DAYS_LONG = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
const ZOOMS = ["radar", "48h", "week"];
const KEY = "nowcast.stripZoom";

let _fc = null;
let _daily = null;
let _zoom = null;
let _cursor48 = 0;
let _cursorWeek = 0;

const SVGNS = "http://www.w3.org/2000/svg";

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function preferredZoom() {
  let z = null;
  try { z = localStorage.getItem(KEY); } catch { /* soukromý režim */ }
  if (!ZOOMS.includes(z)) z = null;
  // Mimo pokrytí radaru ČHMÚ nemá radarové měřítko vlastní nowcast —
  // výchozí je pak 2 dny. Volbu uživatele to ale nepřebije.
  return z || (state.inCZ === false ? "48h" : "radar");
}

export function setStripZoom(zoom, { remember = true } = {}) {
  if (!ZOOMS.includes(zoom)) zoom = "radar";
  _zoom = zoom;
  if (remember) { try { localStorage.setItem(KEY, zoom); } catch { /* nic */ } }
  const bar = document.getElementById("radar-bar");
  if (!bar) return;
  bar.dataset.zoom = zoom;
  bar.querySelectorAll(".strip-zoom button").forEach(b => {
    const on = b.dataset.zoom === zoom;
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  });
  bar.querySelectorAll(".strip-body").forEach(b => { b.hidden = b.dataset.zoom !== zoom; });
  if (zoom === "48h") draw48();
  else if (zoom === "week") drawWeek();
  updateReadout();
}

export function initStrip() {
  const bar = document.getElementById("radar-bar");
  if (!bar || bar.dataset.wired) return;
  bar.dataset.wired = "1";
  const tabs = bar.querySelector(".strip-zoom");
  tabs?.addEventListener("click", e => {
    const b = e.target.closest("button[data-zoom]");
    if (b) setStripZoom(b.dataset.zoom);
  });
  tabs?.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const i = ZOOMS.indexOf(_zoom);
    const next = ZOOMS[i + (e.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    setStripZoom(next);
    tabs.querySelector(`button[data-zoom="${next}"]`)?.focus();
  });

  const r48 = document.getElementById("strip-range-48");
  r48?.addEventListener("input", () => { _cursor48 = +r48.value; placeCursor48(); updateReadout(); });
  const rw = document.getElementById("strip-range-week");
  rw?.addEventListener("input", () => { _cursorWeek = +rw.value; placeCursorWeek(); updateReadout(); });
  // Puštění kurzoru na dni otevře jeho hodinový detail v obsahu vlevo.
  rw?.addEventListener("change", () => {
    const date = _daily?.time?.[_cursorWeek];
    if (date && openDayDetail() !== date) toggleDayDetail(date);
  });

  window.addEventListener("nowcast:spread", () => { if (_zoom === "48h") draw48(); });

  let raf = 0;
  window.addEventListener("resize", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (_zoom === "48h") draw48();
      else if (_zoom === "week") drawWeek();
    });
  }, { passive: true });

  setStripZoom(preferredZoom(), { remember: false });
}

/** Zavolá se po každém načtení předpovědi. */
export function renderStrip(fc, data) {
  _fc = fc;
  _daily = data?.daily || null;
  _cursor48 = 0;
  _cursorWeek = 0;
  const r48 = document.getElementById("strip-range-48");
  if (r48) r48.value = "0";
  const rw = document.getElementById("strip-range-week");
  if (rw) rw.value = "0";
  // První načtení místa mimo ČR: radar bez vlastního nowcastu je chudý
  // výchozí pohled. Jen když si uživatel měřítko ještě nevybral.
  let chosen = null;
  try { chosen = localStorage.getItem(KEY); } catch { /* nic */ }
  setStripZoom(chosen || (state.inCZ === false ? "48h" : (_zoom || "radar")), { remember: false });
}

// ── 2 dny ──────────────────────────────────────────────────────────────────

function hours48() {
  if (!_fc?.all?.length) return [];
  let i = _fc.all.findIndex(h => h.iso >= _fc.nowIso);
  if (i < 0) i = 0;
  return _fc.all.slice(i, i + 48);
}

function nightSpans(hrs) {
  // Noc = hodina mezi západem a východem Slunce daného dne. Bez daily
  // sunrise/sunset se nekreslí nic (nehádat 18–6).
  const d = _daily;
  if (!d?.sunrise?.length) return [];
  const rise = {}, set = {};
  d.time.forEach((t, i) => { rise[t] = d.sunrise[i]?.slice(11, 16); set[t] = d.sunset[i]?.slice(11, 16); });
  return hrs.map(h => {
    const day = h.iso.slice(0, 10), hm = h.iso.slice(11, 16);
    if (!rise[day] || !set[day]) return false;
    return hm < rise[day].slice(0, 2) + ":00" || hm >= set[day];
  });
}

function el(tag, attrs, parent) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
}

function geom48(svg, n) {
  const W = svg.clientWidth || svg.parentElement?.clientWidth || 600;
  const H = 104;
  const padL = 10, padR = 10;
  const top = 18, tempH = 50, rainTop = 74, rainH = 18;
  const x = i => padL + (n <= 1 ? 0 : i / (n - 1)) * (W - padL - padR);
  return { W, H, padL, padR, top, tempH, rainTop, rainH, x };
}

function draw48() {
  const svg = document.getElementById("strip-svg-48");
  const body = svg?.closest(".strip-body");
  if (!svg || !body) return;
  const hrs = hours48();
  body.dataset.empty = hrs.length ? "0" : "1";
  svg.replaceChildren();
  if (!hrs.length) return;
  const g = geom48(svg, hrs.length);
  svg.setAttribute("viewBox", `0 0 ${g.W} ${g.H}`);
  svg.setAttribute("height", g.H);

  const line = css("--line", "rgba(230,235,240,.08)");
  const text = css("--text", "#e6ebf0");
  const rain = css("--rain", "#6cb6e8");
  const freeze = css("--freeze", "#8ab4ff");

  // noci — tmavší pás přes celou výšku
  const night = nightSpans(hrs);
  const step = hrs.length > 1 ? g.x(1) - g.x(0) : 10;
  night.forEach((isN, i) => {
    if (!isN) return;
    el("rect", { x: g.x(i) - step / 2, y: 0, width: step + 0.5, height: g.H - 14, fill: "var(--night)" }, svg);
  });

  const temps = hrs.map(h => h.tempRaw).filter(v => v != null);
  let lo = Math.min(...temps), hi = Math.max(...temps);
  if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
  const y = t => g.top + (1 - (t - lo) / (hi - lo)) * g.tempH;

  // 0 °C — hranice sníh/déšť a namrzání; jen když ji teploty protínají
  if (lo < 0 && hi > 0) {
    el("line", { x1: g.padL, x2: g.W - g.padR, y1: y(0), y2: y(0), stroke: freeze,
      "stroke-opacity": ".45", "stroke-dasharray": "2 3" }, svg);
    const t = el("text", { x: g.W - g.padR, y: y(0) - 3, "text-anchor": "end", class: "st-lbl st-freeze" }, svg);
    t.textContent = "0 °C";
  }

  // pás shody modelů, když ho forecast.js dopočítal (addModelSpread)
  if (Array.isArray(_fc.spread)) {
    const sp = hrs.map(h => _fc.spread.find(s => s.iso === h.iso)).map(s => s || null);
    if (sp.filter(Boolean).length > hrs.length / 2) {
      const up = [], dn = [];
      // Pás se kreslí kolem ZOBRAZENÉ křivky (ta může být opravená o bias
      // stanice), šířkou podle toho, jak daleko jsou modely od sebe.
      sp.forEach((s, i) => {
        const t = hrs[i].tempRaw;
        if (!s || t == null) return;
        const half = Math.max(0.3, (s.hi - s.lo) / 2);
        up.push(`${g.x(i)},${y(t + half)}`); dn.unshift(`${g.x(i)},${y(t - half)}`);
      });
      el("polygon", { points: [...up, ...dn].join(" "), fill: text, "fill-opacity": ".08" }, svg);
    }
  }

  // teplota
  const pts = hrs.map((h, i) => h.tempRaw == null ? null : `${g.x(i).toFixed(1)},${y(h.tempRaw).toFixed(1)}`).filter(Boolean);
  el("polyline", { points: pts.join(" "), fill: "none", stroke: text, "stroke-width": "1.5",
    "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);

  // min / max popisky
  const iMax = hrs.reduce((b, h, i) => (h.tempRaw ?? -99) > (hrs[b].tempRaw ?? -99) ? i : b, 0);
  const iMin = hrs.reduce((b, h, i) => (h.tempRaw ?? 99) < (hrs[b].tempRaw ?? 99) ? i : b, 0);
  for (const [i, dy] of [[iMax, -6], [iMin, 13]]) {
    const v = hrs[i].tempRaw;
    if (v == null) continue;
    const t = el("text", { x: Math.min(Math.max(g.x(i), g.padL + 12), g.W - g.padR - 12), y: y(v) + dy,
      "text-anchor": "middle", class: "st-lbl st-val" }, svg);
    t.textContent = tminus(Math.round(v)) + "°";
  }

  // srážky
  const pmax = Math.max(1, ...hrs.map(h => h.precip || 0));
  el("line", { x1: g.padL, x2: g.W - g.padR, y1: g.rainTop + g.rainH, y2: g.rainTop + g.rainH, stroke: line }, svg);
  hrs.forEach((h, i) => {
    if (!(h.precip > 0)) return;
    const bh = Math.max(2, (h.precip / pmax) * g.rainH);
    el("rect", { x: g.x(i) - Math.max(1, step * 0.32), y: g.rainTop + g.rainH - bh,
      width: Math.max(2, step * 0.64), height: bh, rx: 1, fill: rain,
      "fill-opacity": h.snow > 0 ? ".55" : "1" }, svg);
  });

  // osa: popisek dne o půlnoci, jinak každých 6 h
  hrs.forEach((h, i) => {
    const hh = +h.iso.slice(11, 13);
    if (hh % 6 !== 0 && i !== 0) return;
    const isMid = hh === 0;
    if (isMid) el("line", { x1: g.x(i), x2: g.x(i), y1: 0, y2: g.H - 14, stroke: line }, svg);
    const t = el("text", { x: g.x(i) + (i === 0 ? 0 : 0), y: g.H - 2,
      "text-anchor": i === 0 ? "start" : "middle", class: "st-axis" + (isMid ? " st-day" : "") }, svg);
    t.textContent = i === 0 ? "teď"
      : isMid ? DAYS[new Date(h.iso.slice(0, 10) + "T12:00:00").getDay()] : String(hh);
  });

  // kurzor
  el("line", { id: "strip-cur-48", x1: 0, x2: 0, y1: 0, y2: g.H - 14, stroke: text, "stroke-width": "1" }, svg);
  el("circle", { id: "strip-dot-48", r: 3.5, cx: 0, cy: 0, fill: text }, svg);
  const r = document.getElementById("strip-range-48");
  if (r) { r.max = String(hrs.length - 1); r.value = String(Math.min(_cursor48, hrs.length - 1)); }
  body.style.setProperty("--pad-l", g.padL + "px");
  body.style.setProperty("--pad-r", g.padR + "px");
  placeCursor48();
}

function placeCursor48() {
  const svg = document.getElementById("strip-svg-48");
  const hrs = hours48();
  if (!svg || !hrs.length) return;
  const g = geom48(svg, hrs.length);
  const i = Math.min(_cursor48, hrs.length - 1);
  const temps = hrs.map(h => h.tempRaw).filter(v => v != null);
  let lo = Math.min(...temps), hi = Math.max(...temps);
  if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
  const yv = hrs[i].tempRaw == null ? g.top + g.tempH / 2 : g.top + (1 - (hrs[i].tempRaw - lo) / (hi - lo)) * g.tempH;
  const x = g.x(i);
  svg.querySelector("#strip-cur-48")?.setAttribute("x1", x);
  svg.querySelector("#strip-cur-48")?.setAttribute("x2", x);
  const dot = svg.querySelector("#strip-dot-48");
  dot?.setAttribute("cx", x);
  dot?.setAttribute("cy", yv);
}

// ── Týden ──────────────────────────────────────────────────────────────────

function geomWeek(svg, n) {
  const W = svg.clientWidth || svg.parentElement?.clientWidth || 600;
  const H = 104;
  const col = W / n;
  return { W, H, col, top: 16, tempH: 50, rainTop: 74, rainH: 14, cx: i => col * (i + 0.5) };
}

function drawWeek() {
  const svg = document.getElementById("strip-svg-week");
  const body = svg?.closest(".strip-body");
  const d = _daily;
  if (!svg || !body) return;
  const n = d?.time?.length || 0;
  body.dataset.empty = n ? "0" : "1";
  svg.replaceChildren();
  if (!n) return;
  const g = geomWeek(svg, n);
  svg.setAttribute("viewBox", `0 0 ${g.W} ${g.H}`);
  svg.setAttribute("height", g.H);
  const text = css("--text", "#e6ebf0");
  const rain = css("--rain", "#6cb6e8");
  const line = css("--line", "rgba(230,235,240,.08)");

  const mins = d.temperature_2m_min.filter(v => v != null);
  const maxs = d.temperature_2m_max.filter(v => v != null);
  let lo = Math.min(...mins), hi = Math.max(...maxs);
  if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
  const y = t => g.top + (1 - (t - lo) / (hi - lo)) * g.tempH;

  if (lo < 0 && hi > 0) {
    el("line", { x1: 0, x2: g.W, y1: y(0), y2: y(0), stroke: css("--freeze", "#8ab4ff"),
      "stroke-opacity": ".45", "stroke-dasharray": "2 3" }, svg);
  }
  const pmax = Math.max(5, ...d.precipitation_sum.map(v => v || 0));
  el("line", { x1: 0, x2: g.W, y1: g.rainTop + g.rainH, y2: g.rainTop + g.rainH, stroke: line }, svg);
  const today = locDateStr();
  d.time.forEach((date, i) => {
    const tmin = d.temperature_2m_min[i], tmax = d.temperature_2m_max[i];
    const cx = g.cx(i);
    if (i > 0) el("line", { x1: g.col * i, x2: g.col * i, y1: 4, y2: g.H - 14, stroke: line }, svg);
    if (tmin != null && tmax != null) {
      el("rect", { x: cx - 3, y: y(tmax), width: 6, height: Math.max(2, y(tmin) - y(tmax)), rx: 3, fill: text, "fill-opacity": ".85" }, svg);
      const a = el("text", { x: cx + 8, y: y(tmax) + 4, class: "st-lbl st-val" }, svg);
      a.textContent = tminus(Math.round(tmax)) + "°";
      const b = el("text", { x: cx + 8, y: y(tmin) + 4, class: "st-lbl" }, svg);
      b.textContent = tminus(Math.round(tmin)) + "°";
    }
    const p = d.precipitation_sum[i] || 0;
    if (p >= 0.1) {
      const bh = Math.max(2, Math.min(1, p / pmax) * g.rainH);
      el("rect", { x: cx - 8, y: g.rainTop + g.rainH - bh, width: 16, height: bh, rx: 1, fill: rain }, svg);
    }
    const t = el("text", { x: cx, y: g.H - 2, "text-anchor": "middle",
      class: "st-axis" + (date === today ? " st-day" : "") }, svg);
    t.textContent = date === today ? "dnes" : DAYS[new Date(date + "T12:00:00").getDay()];
  });
  el("rect", { id: "strip-cur-week", x: 0, y: 2, width: g.col, height: g.H - 16, rx: 6,
    fill: text, "fill-opacity": ".06", stroke: text, "stroke-opacity": ".25" }, svg);
  const r = document.getElementById("strip-range-week");
  if (r) { r.max = String(n - 1); r.value = String(Math.min(_cursorWeek, n - 1)); }
  body.style.setProperty("--pad-l", g.col / 2 - 9 + "px");
  body.style.setProperty("--pad-r", g.col / 2 - 9 + "px");
  placeCursorWeek();
}

function placeCursorWeek() {
  const svg = document.getElementById("strip-svg-week");
  const n = _daily?.time?.length || 0;
  if (!svg || !n) return;
  const g = geomWeek(svg, n);
  svg.querySelector("#strip-cur-week")?.setAttribute("x", g.col * Math.min(_cursorWeek, n - 1));
}

// ── Čtení u kurzoru ────────────────────────────────────────────────────────

function updateReadout() {
  const out = document.getElementById("strip-readout");
  if (!out) return;
  if (_zoom === "radar") { out.hidden = true; return; }
  out.hidden = false;
  if (_zoom === "48h") {
    const hrs = hours48();
    const h = hrs[Math.min(_cursor48, hrs.length - 1)];
    if (!h) { out.textContent = ""; return; }
    const dt = new Date(h.iso.slice(0, 10) + "T12:00:00");
    const kdy = _cursor48 === 0 ? "teď" : `${DAYS[dt.getDay()]} ${h.iso.slice(11, 16)}`;
    const bits = [`<b>${esc(kdy)}</b>`,
      h.tempRaw != null ? `${esc(tminus(Math.round(h.tempRaw)))}°` : null,
      h.precip > 0 ? `${esc(num(h.precip))} mm` : "sucho",
      h.wind != null ? `vítr ${esc(h.wind)} km/h` : null];
    out.innerHTML = bits.filter(Boolean).join(" · ");
    return;
  }
  const d = _daily;
  const i = Math.min(_cursorWeek, (d?.time?.length || 1) - 1);
  if (!d?.time?.[i]) { out.textContent = ""; return; }
  const dt = new Date(d.time[i] + "T12:00:00");
  const kdy = d.time[i] === locDateStr() ? "dnes" : `${DAYS_LONG[dt.getDay()]} ${dt.getDate()}. ${dt.getMonth() + 1}.`;
  const p = d.precipitation_sum[i] || 0;
  out.innerHTML = [`<b>${esc(kdy)}</b>`,
    `${esc(tminus(Math.round(d.temperature_2m_min[i])))}° až ${esc(tminus(Math.round(d.temperature_2m_max[i])))}°`,
    p >= 0.1 ? `${esc(num(p))} mm` : "sucho"].join(" · ");
}
