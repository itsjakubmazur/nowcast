// Graf "Teplota podle modelů" v pohledu Proč tomu věřit (Návrh 4).
//
// Každý model jedna tenká šedá čára, zobrazená předpověď jedna modrá. Je to
// nejpoctivější obrázek nejistoty, jaký appka má: kde se čáry drží u sebe,
// shoda je dobrá; kde se rozbíhají, číslo v Teď je jen jeden z možných
// scénářů. Nadpis stránky se z téhož rozptylu skládá jako věta.

import { tminus, num } from "./utils.js";

const SVGNS = "http://www.w3.org/2000/svg";
const DAYS = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
const DAYS_LOC = ["v neděli", "v pondělí", "v úterý", "ve středu", "ve čtvrtek", "v pátek", "v sobotu"];
let _last = null;

function el(tag, attrs, parent) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
}

function css(name, fb) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb;
}

function draw() {
  const svg = document.getElementById("mc-svg");
  const sec = document.getElementById("models-chart");
  if (!svg || !sec || !_last) return;
  const { series, label, main } = _last;
  const ids = Object.keys(series).filter(id => id !== main);
  const now = new Date();
  const nowKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${
    String(now.getDate()).padStart(2, "0")}T${String(now.getHours()).padStart(2, "0")}:00`;
  const times = [...new Set(ids.flatMap(id => Object.keys(series[id])))].sort()
    .filter(t => t >= nowKey).slice(0, 48);
  if (ids.length < 3 || times.length < 12) { sec.classList.remove("show"); return; }
  sec.classList.add("show");
  const W = svg.clientWidth || svg.parentElement?.clientWidth || 0;
  if (!W) return;
  const H = 280, padL = 34, padR = 64, top = 24, bot = 24;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();

  const vals = ids.flatMap(id => times.map(t => series[id][t]).filter(v => v != null));
  let lo = Math.floor(Math.min(...vals)) - 1, hi = Math.ceil(Math.max(...vals)) + 1;
  const x = i => padL + i / (times.length - 1) * (W - padL - padR);
  const y = v => top + (1 - (v - lo) / (hi - lo)) * (H - top - bot);
  const line = css("--line", "rgba(0,0,0,.08)");
  const muted = css("--muted", "#888");
  const accent = css("--accent", "#2f63c8");

  const step = Math.max(2, Math.ceil((hi - lo) / 4));
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    el("line", { x1: padL, x2: W - padR, y1: y(v), y2: y(v), stroke: line }, svg);
    el("text", { x: padL - 8, y: y(v) + 4, "text-anchor": "end", class: "st-axis" }, svg).textContent = tminus(v) + "°";
  }
  if (lo < 0 && hi > 0) {
    el("line", { x1: padL, x2: W - padR, y1: y(0), y2: y(0), stroke: css("--freeze", accent),
      "stroke-opacity": ".5", "stroke-dasharray": "3 4" }, svg);
  }
  times.forEach((t, i) => {
    const hh = +t.slice(11, 13);
    if (i !== 0 && hh % 6 !== 0) return;
    if (i !== 0 && i < 3) return;
    el("text", { x: x(i), y: H - 4, "text-anchor": i === 0 ? "start" : "middle", class: "st-axis" }, svg)
      .textContent = i === 0 ? "teď" : hh === 0 ? DAYS[new Date(t.slice(0, 10) + "T12:00:00").getDay()] : String(hh);
  });

  // jednotlivé modely
  const ends = [];
  for (const id of ids) {
    const pts = times.map((t, i) => series[id][t] == null ? null : `${x(i).toFixed(1)},${y(series[id][t]).toFixed(1)}`).filter(Boolean);
    if (pts.length < 2) continue;
    el("polyline", { points: pts.join(" "), fill: "none", stroke: muted, "stroke-opacity": ".45", "stroke-width": "1" }, svg);
    const lastT = [...times].reverse().find(t => series[id][t] != null);
    ends.push({ id, v: series[id][lastT] });
  }
  // zobrazená předpověď
  if (series[main]) {
    const pts = times.map((t, i) => series[main][t] == null ? null : `${x(i).toFixed(1)},${y(series[main][t]).toFixed(1)}`).filter(Boolean);
    el("polyline", { points: pts.join(" "), fill: "none", stroke: accent, "stroke-width": "2.25",
      "stroke-linejoin": "round" }, svg);
  }
  // popisky krajních modelů vpravo (nejvyšší a nejnižší), ať je vidět kdo je kdo
  ends.sort((a, b) => b.v - a.v);
  for (const e of [ends[0], ends[ends.length - 1]].filter(Boolean)) {
    el("text", { x: W - padR + 6, y: y(e.v) + 4, class: "st-axis" }, svg).textContent = label(e.id);
  }
  el("line", { x1: padL, x2: padL, y1: top - 8, y2: H - bot + 4, stroke: css("--text", "#111"), "stroke-width": "1.5" }, svg);

  // věta nahoře: rozptyl dnes vs. nejhorší chvíle za 48 h
  const spreadAt = i => {
    const v = ids.map(id => series[id][times[i]]).filter(v => v != null);
    return v.length >= 3 ? Math.max(...v) - Math.min(...v) : 0;
  };
  const sp = times.map((_, i) => spreadAt(i));
  const first = Math.max(...sp.slice(0, 12));
  const iWorst = sp.indexOf(Math.max(...sp));
  const worst = sp[iWorst];
  const kdy = DAYS_LOC[new Date(times[iWorst].slice(0, 10) + "T12:00:00").getDay()];
  const title = document.getElementById("why-title");
  if (title) {
    title.textContent = worst < 2.5
      ? "Modely se na příštích 48 hodin shodují"
      : first < 2 ? `Na příštích 12 hodin se modely shodují, ${kdy} už ne`
      : "Modely se rozcházejí už teď — ber čísla s rezervou";
  }
  const sub = document.getElementById("why-sub");
  if (sub) sub.textContent = `Modrá čára je to, co ti appka ukazuje, šedé jsou jednotlivé modely (${ids.length}). `
    + `Největší rozptyl ${num(Math.round(worst * 10) / 10)} °C ${kdy} kolem ${times[iWorst].slice(11, 13)}:00.`;
}

export function initModelsChart() {
  window.addEventListener("nowcast:models", e => { _last = e.detail; draw(); });
  window.addEventListener("nowcast:view", () => requestAnimationFrame(draw));
  window.addEventListener("nowcast:theme-changed", draw);
  let raf = 0;
  window.addEventListener("resize", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; draw(); });
  }, { passive: true });
}
