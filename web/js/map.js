import { state } from "./state.js";
import { isDarkTheme } from "./theme.js";

// Podkladové mapy.
//
// Do 12/2026 byl výchozí CARTO Voyager z basemaps.cartocdn.com. CARTO pak
// začal bez API klíče vracet místo mapy dlaždici s nápisem "API KEY
// REQUIRED" (HTTP 200, takže se to nedalo poznat podle chyby). Proto je
// celý podklad na ArcGIS Online od Esri, které klíč nevyžaduje.
//
// Výchozí je "Klidná" (Esri Canvas): šedý podklad bez rušivých barev,
// takže radarová škála je na něm jediná barevná věc. Popisky obcí jsou
// samostatná průhledná vrstva v panu nad radarem — u počasí je podstatné
// vědět, nad kterým městem déšť je, a popisky pod radarem by zmizely.
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const ATTR_ESRI = "© <a href='https://www.esri.com/'>Esri</a>, HERE, Garmin, © OpenStreetMap";
const tile = path => `${ESRI}/${path}/MapServer/tile/{z}/{y}/{x}`;

export const BASEMAPS = {
  // klíč: { název, světlá/tmavá varianta podkladu, volitelné popisky nad radarem }
  canvas: {
    label: "Klidná (doporučená)",
    light: tile("Canvas/World_Light_Gray_Base"),
    dark: tile("Canvas/World_Dark_Gray_Base"),
    labelsLight: tile("Canvas/World_Light_Gray_Reference"),
    labelsDark: tile("Canvas/World_Dark_Gray_Reference"),
    attribution: ATTR_ESRI, maxZoom: 16,
  },
  streets: {
    label: "Barevná",
    light: tile("World_Street_Map"),
    dark: tile("World_Street_Map"),
    attribution: ATTR_ESRI, maxZoom: 19,
  },
  terrain: {
    label: "Terén",
    light: tile("World_Topo_Map"),
    dark: tile("World_Topo_Map"),
    attribution: ATTR_ESRI, maxZoom: 19,
  },
  satellite: {
    label: "Satelit",
    light: tile("World_Imagery"),
    dark: tile("World_Imagery"),
    labelsLight: tile("Reference/World_Boundaries_and_Places"),
    labelsDark: tile("Reference/World_Boundaries_and_Places"),
    attribution: ATTR_ESRI, maxZoom: 19,
  },
};

// Staré klíče z localStorage (CARTO éra) → nejbližší nová varianta.
const LEGACY = { voyager: "streets", minimal: "canvas" };

const BASEMAP_KEY = "nowcast_basemap";
export const DEFAULT_BASEMAP = "canvas";

export function getBasemap() {
  try {
    let v = localStorage.getItem(BASEMAP_KEY);
    if (LEGACY[v]) v = LEGACY[v];
    return BASEMAPS[v] ? v : DEFAULT_BASEMAP;
  } catch { return DEFAULT_BASEMAP; }
}

export function setBasemap(key) {
  if (!BASEMAPS[key]) return;
  try { localStorage.setItem(BASEMAP_KEY, key); } catch { /* private mode */ }
  applyBasemap();
}

function baseTileUrl() {
  const b = BASEMAPS[getBasemap()] || BASEMAPS[DEFAULT_BASEMAP];
  return isDarkTheme() ? b.dark : b.light;
}

function labelTileUrl() {
  const b = BASEMAPS[getBasemap()] || BASEMAPS[DEFAULT_BASEMAP];
  return (isDarkTheme() ? b.labelsDark : b.labelsLight) || null;
}

// Satelit a terén jsou samy o sobě tmavé/pestré — radar přes ně potřebuje
// vyšší kontrast, jinak splyne. Vrací třídu na <body>, CSS si zbytek dořeší.
function basemapBodyClass() {
  const k = getBasemap();
  return k === "satellite" || k === "terrain" ? "basemap-busy" : "";
}

let _layer = null;
let _labels = null;

// Popisky obcí nad radarem. Vlastní pane se z-indexem nad overlayi (400)
// a pod markery (600), bez pointer-events, aby neblokovaly klik do mapy.
function syncLabels(map) {
  if (!map) return;
  const url = labelTileUrl();
  if (!map.getPane("labels")) {
    const pane = map.createPane("labels");
    pane.style.zIndex = 450;
    pane.style.pointerEvents = "none";
  }
  if (!url) {
    if (_labels) { map.removeLayer(_labels); _labels = null; }
    return;
  }
  if (_labels) { _labels.setUrl(url); return; }
  _labels = L.tileLayer(url, { pane: "labels", maxZoom: 19, attribution: "" }).addTo(map);
}

function applyBasemap() {
  const key = getBasemap();
  const b = BASEMAPS[key] || BASEMAPS[DEFAULT_BASEMAP];
  document.body.classList.toggle("basemap-busy", !!basemapBodyClass());
  // Zvolená mapa na <body>: čte to CSS i smoke test. Bez toho se nedá zvenčí
  // poznat, jestli se přepnutí opravdu propsalo, nebo jen uložilo.
  document.body.dataset.basemap = key;
  if (!_layer) return;
  _layer.setUrl(baseTileUrl());
  syncLabels(_layer._map);
  // Atribuce se musí přepsat taky — jinak by u Esri dlaždic svítilo CARTO.
  try {
    const ctrl = _layer._map?.attributionControl;
    if (ctrl) {
      Object.keys(ctrl._attributions || {}).forEach(a => ctrl.removeAttribution(a));
      ctrl.addAttribution(b.attribution);
    }
  } catch { /* atribuce je kosmetika, ne důvod k pádu */ }
  window.dispatchEvent(new CustomEvent("nowcast:basemap-changed", { detail: { key: getBasemap() } }));
}

// Vytvoří podkladovou vrstvu a přihlásí ji k odběru změn motivu.
// Používá se i z fallback větve v app.js (mapa bez radarového manifestu).
export function createBaseTileLayer() {
  const b = BASEMAPS[getBasemap()] || BASEMAPS[DEFAULT_BASEMAP];
  const opts = { attribution: b.attribution, maxZoom: b.maxZoom || 19 };
  if (b.subdomains) opts.subdomains = b.subdomains;
  const layer = L.tileLayer(baseTileUrl(), opts);
  _layer = layer;
  document.body.classList.toggle("basemap-busy", !!basemapBodyClass());
  document.body.dataset.basemap = getBasemap();
  // Popisky se přidají, až bude vrstva v mapě (createBaseTileLayer().addTo(map)).
  layer.on("add", () => syncLabels(layer._map));
  window.addEventListener("nowcast:theme-changed", () => {
    layer.setUrl(baseTileUrl());
    syncLabels(layer._map);
  });
  return layer;
}

export function initMap(onMapClick) {
  state.map = L.map("map", { zoomControl: false }).setView([49.8, 15.5], 7);
  L.control.zoom({ position: "bottomright" }).addTo(state.map);

  state.baseTiles = createBaseTileLayer().addTo(state.map);

  // Dva overlaye pro crossfade — vždy jeden "aktivní" (viditelný), druhý
  // v pozadí připravený na příští snímek; přepnutí je jen opacity tween.
  const bounds = state.MANIFEST.bounds;
  const firstSrc = state.preloadedImgs[0]?.src || "";
  state.radarOverlayA = L.imageOverlay(firstSrc, bounds, {
    opacity: state.radarOpacity, interactive: false, zIndex: 200,
  }).addTo(state.map);
  state.radarOverlayB = L.imageOverlay(firstSrc, bounds, {
    opacity: 0, interactive: false, zIndex: 199,
  }).addTo(state.map);
  state.radarActiveIsA = true;

  state.map.on("click", e => onMapClick(e.latlng.lat, e.latlng.lng));
}

// Nastaví nový snímek s krátkým crossfade tweenem mezi dvěma overlayi.
export function setRadarFrameUrl(url, opacity) {
  const active = state.radarActiveIsA ? state.radarOverlayA : state.radarOverlayB;
  const hidden = state.radarActiveIsA ? state.radarOverlayB : state.radarOverlayA;

  hidden.setUrl(url);
  // Malé zpoždění, ať prohlížeč stihne načíst obrázek dřív, než ho odkryjeme
  // (jinak by "crossfade" byl vidět jako bílý/černý probliknutí).
  const img = hidden.getElement();
  const reveal = () => {
    hidden.setOpacity(opacity);
    active.setOpacity(0);
    state.radarActiveIsA = !state.radarActiveIsA;
  };
  if (img && !img.complete) {
    img.addEventListener("load", reveal, { once: true });
    setTimeout(reveal, 260); // pojistka kdyby load event nedorazil včas
  } else {
    reveal();
  }
}

export function setRadarOpacityBoth(opacity) {
  const active = state.radarActiveIsA ? state.radarOverlayA : state.radarOverlayB;
  active.setOpacity(opacity);
}
