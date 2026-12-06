// Příštích 48 hodin — druhý graf v pohledu Teď (Návrh 4, 12/2026).
//
// Dřív to bylo jedno ze tří měřítek časového pásu pod mapou. Pás teď nese
// jen radar (ten jediný řídí mapu) a 48 h žije v listu Teď hned pod
// dvouhodinovými srážkami: teplota s pásem rozptylu modelů, noci, čára
// 0 °C a srážky. Kurzor (posuvník přes graf) čte hodnoty do řádku nad ním.

import { esc, num, tminus } from "./utils.js";

const DAYS = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
const SVGNS = "http://www.w3.org/2000/svg";

let _fc = null;
let _daily = null;
let _cursor48 = 0;

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function initStrip() {
  const r48 = document.getElementById("strip-range-48");
  if (!r48 || r48.dataset.wired) return;
  r48.dataset.wired = "1";
  r48.addEventListener("input", () => { _cursor48 = +r48.value; placeCursor48(); updateReadout(); });
  window.addEventListener("nowcast:spread", draw48);
  window.addEventListener("nowcast:view", () => requestAnimationFrame(draw48));
  window.addEventListener("nowcast:theme-changed", draw48);
  let raf = 0;
  window.addEventListener("resize", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; draw48(); });
  }, { passive: true });
}

/** Zavolá se po každém načtení předpovědi. */
export function renderStrip(fc, data) {
  _fc = fc;
  _daily = data?.daily || null;
  _cursor48 = 0;
  const r48 = document.getElementById("strip-range-48");
  if (r48) r48.value = "0";
  draw48();
  updateReadout();
}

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
  const H = 132;
  const padL = 2, padR = 2;
  const top = 18, tempH = 70, rainTop = 96, rainH = 20;
  const x = i => padL + (n <= 1 ? 0 : i / (n - 1)) * (W - padL - padR);
  return { W, H, padL, padR, top, tempH, rainTop, rainH, x };
}

function draw48() {
  const svg = document.getElementById("strip-svg-48");
  const body = document.getElementById("now48");
  if (!svg || !body || svg.getBoundingClientRect().width === 0) return;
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
    if (i !== 0 && i < 3) return;   // popisek by se srazil s "teď"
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
  if (!svg || svg.getBoundingClientRect().width === 0) return;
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


function updateReadout() {
  const out = document.getElementById("now48-readout");
  if (!out) return;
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
}
