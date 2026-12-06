import { state, PLAY, AUTO_REFRESH_MS } from "./state.js";
import { initTheme } from "./theme.js";
import { showToast, initToastClose } from "./toast.js";
import { initMap, createBaseTileLayer } from "./map.js";
import { initDeclutter } from "./declutter.js";
import {
  preloadFrames, showFrame, stepFrame, togglePlay, setOpacity,
  toggleGlobalMode, toggleSatellite, toggleWindLayer, applyManifestUI,
  drawRainSpark, updateStormBar, observeRadarBarHeight,
} from "./radar.js";
import { renderWarningsLayer } from "./warnings.js";
import {
  renderWuOwnPanel, renderWuMarkers, renderChmiMarkers, closeWuDetail, closeChmiDetail,
} from "./stations.js";
import {
  fetchOpenMeteo, parseHourly, parseMinutely15,
  renderFcHero, renderDayHeadline, renderFcNow, renderFc7, fetchAndRenderAQ,
  addModelSpread, addEnsembleFan, applyTempCorrection, setDisplayCorrection,
} from "./forecast.js";
import {
  nearestPt, templateVerdict, renderRainCountdown,
  fetchAiVerdict, renderVerdictText, renderAccuracyLine, renderVerifCard,
  initAiAsk, showAiAsk, setPrecipTypeHint,
} from "./verdict.js";
import { renderStormTracks } from "./stormtrack.js";
import { renderStormImpact, renderOutlookWindows } from "./safety.js";
import {
  loadFavs, renderFavRow, updateFavBtn, saveLastLocation, loadLastLocation,
  checkRainNotifications, clearRainSnooze, initPushButton, initTestPushButton,
} from "./favorites.js";
import { initSearch, reverseGeocode } from "./search.js";
import {
  renderMinutely, renderActivities, renderDeltaLine, renderAstro, renderWinter,
  renderStationCheck, renderRainMeasured, initPrecipTabs,
} from "./extras.js";
import { renderClimateAnomaly, renderDayInHistory } from "./climate.js";
import { renderAurora } from "./aurora.js";
import { renderChmiExtras } from "./chmidata.js";
import { initSettingsPanel, applySettingsOnLoad, saveSettings } from "./settings.js";
import { initCompare, showCompareBtn } from "./compare.js";
import { toggleHydro } from "./hydro.js";
import { initAccumButton } from "./accum.js";
import { initLightning } from "./lightning.js";
import { showLoadingSkeletons } from "./skeleton.js";
import { shareCurrentView, copyEmbedLink, initEmbedMode } from "./share.js";
import { prefetchGlobalRadar } from "./globalrain.js";
import { renderModelsPanel, displayCorrection } from "./models.js";
import { ensureWorldStations } from "./worldstations.js";
import { initWorldTemps, renderWorldTemps } from "./worldtemp.js";
import { esc, num } from "./utils.js";
import { initUiIcons } from "./uiicons.js";
import { initSections, markSectionAlerts } from "./sections.js";
import { initStrip, renderStrip } from "./strip.js";
import { initModelsChart } from "./modelschart.js";
import { initRail } from "./rail.js";
import { initToggleState } from "./togglestate.js";
import { initLayerRail, showLayerRail } from "./layers.js";
import { riseIn, resetChartAnim, withTransition } from "./motion.js";

// ── Data fetch (graceful degradation — radar/grid kritické, zbytek volitelné) ─
async function loadData() {
  const v = `?v=${Date.now()}`;
  // Časový strop na každý požadavek. Bez něj se na mrtvém nebo velmi pomalém
  // spojení nestane NIC: fetch visí bez limitu, skeletony se točí dál a appka
  // vypadá, že pracuje. Patnáct vteřin je dost i na EDGE a málo na to, aby si
  // toho člověk venku nevšiml. `navigator.onLine` tenhle případ nezachytí —
  // hlásí připojení k síti, ne že za ní něco odpovídá.
  const TIMEOUT_MS = 15000;
  const opts = { cache: "no-store" };
  const fetchJson = async (name, versionKey) => {
    const url = `data/${name}${versionKey ? `?v=${encodeURIComponent(versionKey)}` : v}`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { ...opts, signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (e.name === "AbortError") throw new Error(`${name}: spojení neodpovědělo do 15 s`);
      throw e;
    } finally {
      clearTimeout(t);
    }
  };

  const [manifest, grid] = await Promise.all([
    fetchJson("radar_manifest.json"),
    fetchJson("forecast_grid.json"),
  ]);
  state.MANIFEST = manifest;
  state.GRID = grid;

  // forecast.json (Prahou fixovaný Gemini verdikt) se záměrně nefetchuje —
  // AI verdikt teď jede per-location přes worker (viz verdict.js), takže by
  // to byl jen zbytečný request navíc.
  const optional = await Promise.allSettled([
    fetchJson("wu_stations.json"),
    fetchJson("chmi_stations.json"),
    fetchJson("accuracy.json"),
    fetchJson("metar_stations.json"),
    fetchJson("chmi_rain.json"),
    fetchJson("chmi_fct.json"),
    fetchJson("echotop.json"),
    fetchJson("chmi_air.json"),
    fetchJson("chmi_aero.json"),
    fetchJson("chmi_normals.json"),
    fetchJson("chmi_forecast.json"),
    fetchJson("chmi_regional.json"),
    fetchJson("euro_stations.json"),
    fetchJson("aurora.json"),
  ]);
  const [wu, chmi, accuracy, metar, chmiRain,
    cotrec, echotop, chmiAir, chmiAero, chmiNormals, chmiText, chmiRegional, euro,
    aurora] =
    optional.map(r => (r.status === "fulfilled" ? r.value : null));
  state.WU = wu;
  state.CHMI = chmi;
  state.ACCURACY = accuracy;
  state.METAR = metar;
  state.CHMI_RAIN = chmiRain;
  state.COTREC = cotrec;
  state.ECHOTOP = echotop;
  state.CHMI_AIR = chmiAir;
  state.CHMI_AERO = chmiAero;
  state.CHMI_NORMALS = chmiNormals;
  state.CHMI_TEXT = chmiText;
  state.CHMI_REGIONAL = chmiRegional;
  // Sousedské sítě (SE/CH/AT/PL) — u hranic bývá zahraniční stanice
  // blíž než česká. Rychvald má polskou hranici pět kilometrů daleko.
  state.EURO = euro;
  // Geomagnetická aktivita je planetární, takže se stahuje jednou pro celou
  // appku; na místo ji převádí až aurora.js.
  state.AURORA = aurora;
}

// ── Forecast pro vybrané místo (týden s detailem dne + AQ + AI verdikt) ─────
async function loadForecast(lat, lon, label) {
  document.getElementById("fc7-place").textContent = label || "—";
  // Skeleton placeholdery mají STEJNÉ rozměry jako finální karty — takže i
  // karty pod scrollem (meteogram, 7 dní, ovzduší…) jsou hned vidět správně
  // velké, místo aby byly prázdné/schované a pak najednou "naskočily".
  showLoadingSkeletons();

  const scroll = document.getElementById("fc7-grid");
  state.fcCtrl?.abort();
  const ctrl = new AbortController();
  state.fcCtrl = ctrl;

  try {
    const data = await fetchOpenMeteo(lat, lon, ctrl.signal);
    const fc = parseHourly(data);
    // Systematická odchylka zobrazené předpovědi se odečte HNED po parsování,
    // než cokoli něco vykreslí. Jinak by se korekce promítla do jedněch
    // pohledů a do druhých ne — a hero by se rozešlo s grafem o desetinu
    // stupně. Čte se synchronně z localStorage (+ posledních sdílených
    // skóre), takže při první návštěvě místa prostě není a nic se neupravuje.
    const korekce = applyTempCorrection(fc, data.daily, displayCorrection(lat, lon));
    setDisplayCorrection(korekce);
    const minutely = parseMinutely15(data);
    renderFcHero(fc);
    renderDayHeadline(fc);
    renderFcNow(fc, minutely);
    renderFc7(data, label, fc);
    try { renderStrip(fc, data); } catch (e) { console.error("strip:", e); }
    renderLocationVerdict(fc, lat, lon, label);
    fetchAndRenderAQ(lat, lon);
    // v2.0 doplňky — každý panel se sám schová, když pro něj nejsou data
    try {
      const ptId = state.inCZ && state.GRID ? nearestPt(lat, lon).id : null;
      // typ srážek z modelu (déšť/sníh/smíšené) → countdown karta ho převezme;
      // minutely si schovej pro assessRain (jednotné vyhodnocení srážek)
      state._lastMinutely = minutely;
      setPrecipTypeHint(fc);
      // ptId null = světový režim — countdown/badge jedou z RainViewer+modelu
      renderRainCountdown(ptId, minutely);
      renderStormImpact(lat, lon);            // zásah bouřkou (dráha buňky)
      renderOutlookWindows(minutely, fc);     // 12h okna beze srážek
      renderAstro(data, fc);            // před aktivitami — nastavuje svit měsíce
      // Vlastní try: panel čte cizí data (NOAA) i astronomický výpočet, takže
      // má víc způsobů, jak spadnout, než ostatní řádky v tomhle bloku — a
      // sebral by s sebou všechno pod sebou.
      try { renderAurora(state.AURORA, fc); } catch (e) { console.error("aurora:", e); }
      renderMinutely(ptId, minutely);
      renderActivities(fc, data);
      renderDeltaLine(data);
      renderWinter(fc, data);
      renderStationCheck(fc);                 // bias modelu vs. nejbližší stanice
      // Vlastní try: všechny panely tu visí na JEDNOM try bloku, takže výjimka
      // v kterémkoli z nich sebere i všechny následující (což mi tenhle panel
      // rovnou předvedl — shodil kartu verifikace pod sebou).
      try { renderRainMeasured(); } catch (e) { console.error("rain-measured:", e); }
      // Panely nad dosud nevyužitými daty ČHMÚ (COTREC, echotop, aerologie,
      // ovzduší, normály, textová předpověď). Uvnitř si každý hlídá vlastní
      // try, takže výjimka v jednom nesebere zbytek.
      renderChmiExtras(data?.daily?.temperature_2m_max?.[0]);
      renderVerifCard();                      // "Trefili jsme se?" po dnech
      // Postupné nabíhání panelů — JEN při prvním objevení. Obnovení dat
      // (co 5 minut) ani přepnutí místa nic nerozhýbe, jinak by stránka
      // trhala sama od sebe.
      requestAnimationFrame(() => riseIn());
      addModelSpread(lat, lon, fc);           // async — pásmo nejistoty do meteogramu
      addEnsembleFan(lat, lon, data);         // async — rozptyl ensemble do 7 dní
      renderModelsPanel(lat, lon, ctrl.signal); // async — 9 modelů + přesnost
      renderClimateAnomaly(lat, lon, data);   // async — odchylka od normálu
      renderDayInHistory(lat, lon, data);     // async — rekordy pro dnešní den
      showCompareBtn();
    } catch (e) { console.warn("v2 doplňky selhaly:", e); }
  } catch (e) {
    if (e.name === "AbortError") return;
    // Hláška patří DO panelu předpovědi, ne vedle něj — po sloučení je to
    // jediné místo, kde by se předpověď zobrazila, takže panel musí zůstat
    // vidět, jinak by po chybě zmizel beze stopy.
    scroll.innerHTML = `<div style="padding:.6rem 1rem;color:var(--muted);font-size:var(--fs-body)">Předpověď se nepodařilo načíst (${esc(e.message)}).</div>`;
    document.getElementById("fc7").style.display = "block";
    // Skeletony ostatních karet by jinak zůstaly navždy "načítat se" —
    // schovej je stejně, jako by to udělal jejich vlastní render, kdyby
    // pro dané místo neměly co zobrazit.
    ["aq-panel", "astro-panel", "activities-panel", "precip-panel", "history-panel"]
      .forEach(id => document.getElementById(id)?.classList.remove("show"));
    // Bez tohohle zůstane levá karta navždy zaseknutá na "Načítám předpověď…"
    // ze showForecast, protože se sem nikdy nedostane renderLocationVerdict.
    renderVerdictText(null, `<span style="color:var(--muted)">Předpověď se nepodařilo načíst. Zkus obnovit stránku.</span>`, null);
  }
}

function renderLocationVerdict(fc, lat, lon, label) {
  const h = fc.hourly;
  // fc.blocks (tříhodinová okna) nahradily pojmenované fáze dne — je to týž
  // výpočet, jen se štítkem "Odpoledne" místo "13:00–16:00". Viz dayPhases().
  const b = fc.phases || [];
  const sentences = [];

  const temps = h.map(x => x.temp).filter(v => v != null);
  if (temps.length) {
    const tmin = Math.min(...temps), tmax = Math.max(...temps);
    sentences.push(tmin === tmax ? `Teplota kolem ${tmax} °C.` : `Teploty ${tmin}–${tmax} °C.`);
  }
  const feelsDiffs = h.map(x => x.feelsDiff).filter(v => v != null && Math.abs(v) >= 3);
  if (feelsDiffs.length) {
    const d = feelsDiffs.reduce((a, x) => Math.abs(x) > Math.abs(a) ? x : a);
    sentences.push(`Pocitově ${d > 0 ? "tepleji" : "chladněji"} (${d > 0 ? "+" : ""}${d} °C).`);
  }
  const rainH = h.filter(x => x.precip > 0);
  if (rainH.length) {
    const totalMm = Math.round(rainH.reduce((s, x) => s + x.precip, 0) * 10) / 10;
    const maxProb = Math.max(...rainH.map(x => x.prob));
    const mmStr = totalMm < 1 ? "do 1 mm" : `kolem ${num(totalMm)} mm`;
    sentences.push(`Srážky od ${rainH[0].t} do ${rainH[rainH.length - 1].t}, úhrn ${mmStr} (pravděpodobnost ${maxProb} %).`);
  } else {
    sentences.push("Srážky se v nejbližší době neočekávají.");
  }
  const maxGust = Math.max(...h.map(x => x.wind || 0));
  if (maxGust >= 30) sentences.push(`Vítr v nárazech až ${maxGust} km/h.`);
  const maxUv = Math.max(...h.map(x => x.uv || 0));
  if (maxUv >= 6) sentences.push(`Silné UV záření (index ${Math.round(maxUv)}) — doporučena ochrana.`);

  const p2 = [];
  const allTemps = b.flatMap(x => [x.tmin, x.tmax]).filter(v => v != null);
  if (allTemps.length) p2.push(`Denní teplotní rozsah ${Math.min(...allTemps)}–${Math.max(...allTemps)} °C.`);
  const rainBlocks = b.filter(x => x.precip > 0);
  p2.push(rainBlocks.length
    ? `Srážky možné od ${rainBlocks[0].from} (${rainBlocks[0].name.toLowerCase()}).`
    : "Do konce dne bez výraznějších srážek.");

  const templateText = esc(sentences.join(" ") + (p2.length ? "\n\n" + p2.join(" ") : "")).replace(/\n\n/g, "<br><br>");

  let chips = null;
  try {
    const ptId = state.inCZ && state.GRID
      ? nearestPt(state.currentLat ?? lat, state.currentLon ?? lon).id : null;
    renderRainCountdown(ptId);
    chips = templateVerdict(ptId).chips;
  } catch { /* GRID pro toto místo nemusí mít bod */ }

  renderVerdictText(chips, templateText, null);

  // AI verdikt doplní/nahradí šablonu, jakmile dorazí (progressive enhancement)
  // `false` znamená "zkusili jsme a nedopadlo", `null` "neběželo". Bez toho
  // rozdílu vypadá výpadek Gemini úplně stejně jako stav, kdy se narace
  // nevolala — a uživatel nepozná, že čte záložní text.
  fetchAiVerdict(lat, lon, label).then(aiText => {
    if (state.currentLat !== lat || state.currentLon !== lon) return;
    renderVerdictText(chips, templateText, aiText || false);
  });

  renderAccuracyLine();
}

// ── Výběr místa ───────────────────────────────────────────────────────────────
// Hranice světového režimu: dál než ~25 km od nejbližšího bodu českého gridu
// znamená mimo pokrytí radaru ČHMÚ → RainViewer + model (globalrain.js).
const CZ_GRID_MAX_KM = 25;

function showForecast(lat, lon, label) {
  state.currentLat = lat; state.currentLon = lon; state.currentLabel = label;
  saveLastLocation(lat, lon, label);
  state._lastMinutely = null; // model předchozího místa tu neplatí
  state._globalRadar = null;  // radarové vzorky předchozího místa taky ne

  const near = state.GRID ? nearestPt(lat, lon) : null;
  const inCZ = !!near && near.dist <= CZ_GRID_MAX_KM;
  state.inCZ = inCZ;
  if (inCZ) state.tz = "Europe/Prague"; // světová tz se nastaví z Open-Meteo
  const id = inCZ ? near.id : null;

  const { chips } = templateVerdict(id);
  renderRainCountdown(id);

  document.getElementById("place").textContent = label || "Vybrané místo";
  // Vzdálenost k bodu mřížky je provozní detail (zůstává skrytá), ale
  // přepnutí do světového režimu mění, co appka umí — to se říct musí.
  const distEl = document.getElementById("dist");
  distEl.textContent = inCZ
    ? `Nejbližší bod mřížky: ${num(near.dist)} km`
    : "Světový režim — RainViewer + model, ne vlastní nowcast";
  distEl.classList.toggle("mode-world", !inCZ);
  updateFavBtn(lat, lon, label, () => renderFavRow(showForecast));
  showAiAsk();

  renderVerdictText(chips, `<span style="color:var(--muted)">Načítám předpověď…</span>`, null);

  if (state.locationMarker) state.locationMarker.remove();
  const mpos = inCZ ? state.GRID.pts[id] : [lat, lon];
  state.locationMarker = L.marker(mpos, { zIndexOffset: 500 }).addTo(state.map);
  state.map.setView([lat, lon], inCZ ? Math.max(state.map.getZoom(), 9) : 7);

  // Mimo ČR: automaticky zapni světový radar (a při návratu domů zase vypni,
  // pokud ho nezapnul uživatel sám) + navzorkuj RainViewer pro odpočet deště
  if (!inCZ) {
    if (!state.globalMode) { toggleGlobalMode(); state._autoGlobal = true; }
    prefetchGlobalRadar(lat, lon).then(g => {
      if (g && state.currentLat === lat && state.currentLon === lon) {
        renderRainCountdown(null);
      }
    });
  } else if (state.globalMode && state._autoGlobal) {
    toggleGlobalMode();
    state._autoGlobal = false;
  }

  // Měřené stanice pro zbytek světa — dlaždice 10° se stahuje až teď, protože
  // dopředu nevíme, kam uživatel klikne. Doma je nepotřebujeme (máme ČHMÚ + WU
  // + domácí METAR), tak si ušetříme request.
  state.METAR_WORLD = null;
  if (!inCZ) {
    ensureWorldStations(lat, lon).then(st => {
      // Mezitím mohl kliknout jinam — nepřepisuj panel starým místem.
      if (state.currentLat !== lat || state.currentLon !== lon) return;
      if (st.length) renderModelsPanel(lat, lon);
    });
  }

  drawRainSpark(id);
  updateStormBar();
  loadForecast(lat, lon, label);

  const u = new URL(window.location);
  u.searchParams.set("lat", lat.toFixed(4));
  u.searchParams.set("lon", lon.toFixed(4));
  if (label) u.searchParams.set("q", label);
  history.replaceState(null, "", u);
}

// ── Mobilní sheet — tažením za úchyt zvětšíš mapu, klepnutím přepneš ────────
function initSheetDrag() {
  const grabber = document.getElementById("sheet-grabber");
  if (!grabber || !window.matchMedia("(max-width: 768px)").matches) return;

  const SNAPS = [26, 40, 74]; // vh: velký přehled / výchozí / velká mapa
  let startY = 0, startVh = 40, dragging = false, moved = false;

  const getVh = () => {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--sheet-top").trim();
    return v.endsWith("vh") ? parseFloat(v) : 40;
  };
  const setVh = vh => {
    document.documentElement.style.setProperty("--sheet-top", vh + "vh");
  };
  const settle = () => {
    // Leaflet potřebuje vědět, že se mu změnila výška kontejneru
    state.map?.invalidateSize();
  };

  grabber.addEventListener("pointerdown", e => {
    dragging = true; moved = false;
    startY = e.clientY;
    startVh = getVh();
    grabber.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  grabber.addEventListener("pointermove", e => {
    if (!dragging) return;
    const dvh = (e.clientY - startY) / window.innerHeight * 100;
    if (Math.abs(dvh) > 1.5) moved = true;
    setVh(Math.min(80, Math.max(20, startVh + dvh)));
  });
  grabber.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    if (!moved) {
      // klepnutí = přepnutí výchozí ↔ velká mapa
      setVh(getVh() < 55 ? 74 : 40);
    } else {
      const cur = getVh();
      const snap = SNAPS.reduce((a, b) => Math.abs(b - cur) < Math.abs(a - cur) ? b : a);
      setVh(snap);
    }
    settle();
  });
  grabber.addEventListener("pointercancel", () => { dragging = false; settle(); });
}

// ── Offline badge — jasně říct, že koukáš na stará data ─────────────────────
function initOfflineBadge() {
  const badge = document.getElementById("offline-badge");
  const text = document.getElementById("offline-text");
  if (!badge) return;
  const update = () => {
    const off = !navigator.onLine;
    badge.classList.toggle("show", off);
    if (off && text) {
      const gen = state.MANIFEST?.generated_at_utc;
      text.textContent = gen
        ? `Offline — data z ${new Date(gen).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" })}`
        : "Offline — ukazuji poslední stažená data";
    }
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
}

// ── Obnova po probuzení ──────────────────────────────────────────────────────
// setInterval sám nestačí a je to pro nowcast dost zásadní.
//
// Prohlížeče časovače na kartě v pozadí brzdí (Chrome je stlačí na jeden tik za
// minutu) a zmrazené nebo odložené karty je nespustí vůbec. Mobil je horší: PWA
// v pozadí systém uspí celou a při návratu pokračuje přesně tam, kde skončila —
// bez nového načtení stránky. Uživatel se tedy vrátí k appce a kouká na data
// hodiny stará, protože jediný spouštěč obnovy (tik časovače) se nikdy nekonal.
//
// Proto: při každém návratu do popředí se podívej, jak stará data držíme, a když
// jsou starší než FOREGROUND_MAX_AGE_MS, natáhni nová. Podmínka tam je, aby
// přepínání karet netlouklo na server zbytečně.
const FOREGROUND_MAX_AGE_MS = 2 * 60 * 1000;

function dataAgeMs() {
  const gen = state.MANIFEST?.generated_at_utc;
  if (!gen) return Infinity;
  const t = new Date(gen).getTime();
  return Number.isFinite(t) ? Date.now() - t : Infinity;
}

function initWakeRefresh() {
  let last = 0;
  const wake = why => {
    if (document.visibilityState === "hidden") return;
    if (Date.now() - last < 15000) return;      // ochrana proti sérii událostí
    if (dataAgeMs() < FOREGROUND_MAX_AGE_MS) return;
    last = Date.now();
    refreshAll();
    checkRainNotifications();
    if (window.__nowcastDebug) console.log("obnova po probuzení:", why);
  };
  document.addEventListener("visibilitychange", () => wake("visibilitychange"));
  window.addEventListener("focus", () => wake("focus"));
  // pageshow s persisted=true = návrat z back/forward cache, kde stránka běží
  // dál z paměti a DOMContentLoaded se už nekoná.
  window.addEventListener("pageshow", e => { if (e.persisted) wake("pageshow"); });
  window.addEventListener("online", () => wake("online"));
}

// ── Refresh ───────────────────────────────────────────────────────────────────
// Tlačítko si NESMÍ přepsat obsah na text.
//
// Dřív si při obnově nastavilo textContent na "↺ Načítám…" a po dokončení
// na "↺ Aktualizovat" — natrvalo. V topbaru je sedm prvků a jediný pružný
// je vyhledávací pole, takže se o tu šířku připravilo ono: na mobilu z něj
// po první obnově zbylo "Hle". A protože obnovu spouští i návrat do popředí
// (initWakeRefresh), stalo se to prakticky při každém skutečném použití —
// jen ne při čerstvém načtení, což je přesně to, co dělaly testy.
// Stav proto nese třída a přístupný název, ne obsah tlačítka.
async function refreshAll() {
  const btn = document.getElementById("btn-refresh");
  btn.classList.add("spinning");
  btn.setAttribute("aria-busy", "true");
  btn.title = "Načítám…";
  try {
    await loadData();
    preloadFrames();
    applyManifestUI();
    renderWuOwnPanel(); renderWuMarkers(); renderChmiMarkers(); renderWarningsLayer();
    renderStormTracks();
    if (state.currentLat !== null) loadForecast(state.currentLat, state.currentLon, state.currentLabel);
  } catch (e) {
    // Do topbaru se vejde věta, ne odstavec — ale musí říct, co se stalo
    // a co s tím. Panel verdiktu nese delší vysvětlení.
    document.getElementById("refresh-time").textContent = "Data nedorazila";
    renderVerdictText(null,
      `<span class="hint">Nepodařilo se načíst radarová data (${esc(e.message)}). `
      + `Zkus obnovit; pokud to trvá, pipeline nejspíš zrovna neproběhla — `
      + `appka mezitím ukazuje poslední uložený stav.</span>`, null);
  } finally {
    btn.classList.remove("spinning");
    btn.removeAttribute("aria-busy");
    btn.title = "Aktualizovat";
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────
// Izolace kroků inicializace. Bez ní platí, že první výjimka v init() zabije
// VŠECHNO, co se registruje za ní — a protože zapojení tlačítek a nastavení
// automatického obnovování jsou až na konci, projeví se to jako "appka se
// vykreslila, ale nejde geolokace a data se neobnovují". Tuhle chybu jsme tu
// už měli (tlačítka omylem v chybové větvi), takže radši strukturálně.
// Chyba se NESKRÝVÁ — vypíše se do konzole a uloží do window.__nowcastInitFail,
// kde ji najde sonda tests/probe_live.mjs.
function step(name, fn) {
  try {
    return fn();
  } catch (e) {
    console.error(`init krok "${name}" spadl:`, e);
    (window.__nowcastInitFail ||= []).push(`${name}: ${e.message}`);
    return null;
  }
}

window.addEventListener("DOMContentLoaded", async () => {
  initTheme();
  initToastClose();
  initEmbedMode();
  initUiIcons();   // emoji v tlačítkách → jednotná SVG ikonografie
  initSections();   // Teď / Dnes / Týden / Data — dělí dvacet panelů na čtyři pohledy
  initRail();       // bouřkový banner nahoru (mobil)
  initStrip();      // graf 48 h v pohledu Teď
  initModelsChart(); // graf modelů v pohledu Proč tomu věřit
  initToggleState();// .active → aria-pressed / aria-checked, jeden vlastník
  initLayerRail();  // panel vrstev: zdroje, průhlednost, zrcadlení stavu

  try {
    await loadData();
  } catch (err) {
    renderVerdictText(null, `<span class="hint">Data se nepodařilo načíst (${esc(err.message)}). Pipeline možná ještě neproběhla.</span>`, null);
    state.map = L.map("map").setView([49.8, 15.5], 7);
    createBaseTileLayer().addTo(state.map);
    document.getElementById("radar-bar").style.display = "block";
    showLayerRail();
    observeRadarBarHeight();
    document.getElementById("btn-global").addEventListener("click", toggleGlobalMode);
    document.getElementById("btn-satellite")?.addEventListener("click", toggleSatellite);
    document.getElementById("btn-wind")?.addEventListener("click", toggleWindLayer);
    return;
  }

  preloadFrames();
  initMap((lat, lon) => showForecast(lat, lon, "Bod na mapě"));
  document.getElementById("radar-bar").style.display = "block";
  showLayerRail();
  observeRadarBarHeight();
  step("applyManifestUI", applyManifestUI);
  step("favRow", () => renderFavRow(showForecast));
  step("wuOwnPanel", renderWuOwnPanel);
  step("wuMarkers", renderWuMarkers);
  step("chmiMarkers", renderChmiMarkers);
  step("warningsLayer", renderWarningsLayer);
  step("stormTracks", renderStormTracks);
  step("sectionAlerts", markSectionAlerts);
  step("rainNotifications", checkRainNotifications);
  step("pushButton", initPushButton);
  step("search", () => initSearch(showForecast));
  step("aiAsk", initAiAsk);
  step("lightning", initLightning);
  step("offlineBadge", initOfflineBadge);
  step("sheetDrag", initSheetDrag);
  step("settings", applySettingsOnLoad);   // výchozí vrstva + rychlost animace
  step("settingsPanel", initSettingsPanel);
  step("compare", initCompare);
  window.addEventListener("nowcast:layer-changed", () => renderChmiMarkers());

  // ── Radar ovládání ────────────────────────────────────────────────────────
  document.getElementById("timeline").addEventListener("input", e => {
    if (state.playing) togglePlay(false);
    showFrame(+e.target.value);
  });
  document.getElementById("btn-prev").addEventListener("click", () => { if (state.playing) togglePlay(false); stepFrame(-1); });
  document.getElementById("btn-next").addEventListener("click", () => { if (state.playing) togglePlay(false); stepFrame(+1); });
  document.getElementById("btn-play").addEventListener("click", () => togglePlay());

  document.querySelectorAll(".speed-group .ctrl").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".speed-group .ctrl").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      PLAY.intervalMs = +btn.dataset.ms;
      saveSettings({ animMs: +btn.dataset.ms }); // rychlost přežije reload
    });
  });

  document.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === " ") { e.preventDefault(); togglePlay(); }
    if (e.key === "ArrowLeft") { if (state.playing) togglePlay(false); stepFrame(-1); }
    if (e.key === "ArrowRight") { if (state.playing) togglePlay(false); stepFrame(+1); }
  });

  document.getElementById("opacity-slider").addEventListener("input", e => setOpacity(+e.target.value));

  // ── Geolokace ─────────────────────────────────────────────────────────────
  document.getElementById("geo").addEventListener("click", () => locateMe(true));

  // ── Refresh / vrstvy / globální radar ────────────────────────────────────
  document.getElementById("btn-refresh").addEventListener("click", refreshAll);
  document.getElementById("btn-global").addEventListener("click", toggleGlobalMode);
  document.getElementById("btn-satellite")?.addEventListener("click", toggleSatellite);
  // Pozor na umístění: tyhle dvě inicializace omylem skončily v chybové větvi
  // init(), takže při běžném načtení vůbec neproběhly — tlačítka existovala,
  // ale nedělala nic. Patří na normální cestu.
  initTestPushButton();
  initPrecipTabs();
  document.getElementById("btn-wind")?.addEventListener("click", toggleWindLayer);
  document.getElementById("btn-hydro")?.addEventListener("click", toggleHydro);
  initAccumButton();
  initWorldTemps();   // teploty ze stanic — zapnuté nativně, tlačítko je skrývá
  initDeclutter();    // štítky obou vrstev a špendlík místa se nepřekrývají
  setInterval(() => { refreshAll(); checkRainNotifications(); }, AUTO_REFRESH_MS);
  initWakeRefresh();  // po probuzení karty/appky se data dotáhnou hned

  document.getElementById("chmi-detail-close").addEventListener("click", closeChmiDetail);

  document.querySelectorAll(".layer-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".layer-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.chmiLayer = btn.dataset.layer;
      renderChmiMarkers();
    });
  });

  document.getElementById("notif-close").addEventListener("click", () => {
    document.getElementById("notif-bar").classList.remove("show");
    clearRainSnooze();
  });

  // Zavírání klikem na pozadí řeší bindModal v stations.js — jeden vlastník,
  // ať se chování dialogů nerozchází napříč třemi soubory.

  // ── Sdílení / embed ───────────────────────────────────────────────────────
  document.getElementById("btn-share")?.addEventListener("click", () => shareCurrentView(state.currentLabel));
  document.getElementById("btn-share-2")?.addEventListener("click", () => shareCurrentView(state.currentLabel));
  document.getElementById("btn-embed")?.addEventListener("click", copyEmbedLink);

  // ── Motiv (přerenderuj sparkline/legendu po přepnutí — barvy se liší) ──────
  window.addEventListener("nowcast:theme-changed", () => {
    if (state.currentLat !== null && state.inCZ && state.GRID) {
      const { id } = nearestPt(state.currentLat, state.currentLon);
      drawRainSpark(id);
    }
  });

  // ── Obnov stav: URL params > (poslední/oblíbené jako rychlý paint) → poloha ─
  const u = new URL(window.location);
  const qLat = parseFloat(u.searchParams.get("lat"));
  const qLon = parseFloat(u.searchParams.get("lon"));
  const q = u.searchParams.get("q");
  if (!isNaN(qLat) && !isNaN(qLon)) {
    // Sdílený odkaz má přednost — polohu nezjišťujeme, ať odkaz míří tam, kam má
    showForecast(qLat, qLon, q || "Vybrané místo");
  } else {
    // Rychlý první paint z posledního/oblíbeného místa (ať není prázdno),
    // pak se pokusíme o aktuální polohu a případně ji nahradíme.
    const last = loadLastLocation();
    const favs = loadFavs();
    if (last) showForecast(last.lat, last.lon, last.label);
    else if (favs.length) showForecast(favs[0].lat, favs[0].lon, favs[0].label);
    autoLocateOnStart();
  }

  // Značka pro diagnostiku (tests/probe_live.mjs): init doběhl až sem, takže
  // všechna tlačítka i automatická obnova jsou zapojené.
  window.__nowcastInitDone = true;
});

// ── Geolokace ────────────────────────────────────────────────────────────────
// Jedna cesta pro tlačítko i pro automatické zjištění při startu. Dřív to byly
// dvě samostatné implementace s různými limity a různým (ne)hlášením chyb, což
// je přesně ten důvod, proč "polohu se nepodařilo zjistit" nešlo diagnostikovat:
// hláška neřekla PROČ.
//
// Co se změnilo proti původní verzi a proč:
//   · timeout 10 s → 20 s. Deset sekund je málo. Na mobilu bez čerstvého fixu
//     trvá GPS klidně 15 s a Chrome na desktopu se ptá síťové služby Googlu,
//     což za horších podmínek taky přesáhne 10 s. Vypršení limitu se přitom
//     tváří stejně jako "poloha nedostupná".
//   · po vypršení limitu jeden opakovaný pokus, který přijme i starší fix
//     (maximumAge: Infinity). Poloha z posledních minut je pro počasí naprosto
//     dostačující — lepší než nic.
//   · hlášky podle e.code, ne jedna univerzální. Uživatel (a já) potřebuje
//     vědět, jestli jde o zamítnuté oprávnění, nedostupnou službu, nebo limit.
const GEO_REASON = {
  1: "Přístup k poloze je zamítnutý. Povol ho v nastavení prohlížeče (ikona vlevo v adresním řádku).",
  2: "Prohlížeč polohu nezjistil — služba určování polohy je nedostupná. Na desktopu ji hlídá systém (Windows: Nastavení → Soukromí → Poloha).",
  3: "Určování polohy trvalo moc dlouho a vypršelo. Zkus to prosím znovu.",
};

function geoOptions(retry) {
  return retry
    ? { timeout: 25000, maximumAge: Infinity, enableHighAccuracy: false }
    : { timeout: 20000, maximumAge: 5 * 60 * 1000, enableHighAccuracy: false };
}

async function applyPosition(pos) {
  const { latitude, longitude } = pos.coords;
  let label = "Moje poloha";
  try {
    const name = await reverseGeocode(latitude, longitude);
    if (name) label = name;
  } catch { /* fallback na "Moje poloha" */ }
  showForecast(latitude, longitude, label);
}

/**
 * Zjisti polohu a zobraz pro ni počasí.
 * @param {boolean} loud  true = uživatel klikl (ukaž průběh i chybu),
 *                        false = automaticky při startu (tiše)
 */
function locateMe(loud, { retry = false } = {}) {
  const btn = document.getElementById("geo");
  if (!navigator.geolocation) {
    if (loud) showToast("Tvůj prohlížeč geolokaci nepodporuje.");
    return;
  }
  // Bez HTTPS geolokaci prohlížeče blokují úplně a chyba přijde až v callbacku
  // jako "nedostupná" — což mate. Řekneme to rovnou.
  if (!window.isSecureContext) {
    if (loud) showToast("Poloha jde zjistit jen přes HTTPS.");
    return;
  }
  if (loud && btn) { btn.classList.add("locating"); btn.disabled = true; }

  const done = () => { if (btn) { btn.classList.remove("locating"); btn.disabled = false; } };
  const before = state.currentLat;

  navigator.geolocation.getCurrentPosition(
    pos => {
      done();
      window.__nowcastGeoLast = { ok: true, at: new Date().toISOString(),
        acc_m: Math.round(pos.coords.accuracy || 0) };
      // Automatický pokus nesmí přepsat místo, které si uživatel mezitím vybral.
      if (!loud && state.currentLat !== before) return;
      // Když už na tom místě stojíš, nezmění se na obrazovce nic a tlačítko
      // vypadá rozbitě. Krátká hláška říká, že se opravdu něco stalo.
      const same = loud && Math.abs((state.currentLat ?? 999) - pos.coords.latitude) < 0.01
        && Math.abs((state.currentLon ?? 999) - pos.coords.longitude) < 0.01;
      applyPosition(pos);
      if (same) showToast("Jsi tam, kde už appka ukazuje počasí.", { timeoutMs: 2500 });
    },
    err => {
      window.__nowcastGeoLast = { ok: false, at: new Date().toISOString(),
        code: err.code, message: err.message };
      // Vypršelo? Zkus podruhé a ber i starší fix — na to obvykle stačí.
      if (err.code === 3 && !retry) {
        locateMe(loud, { retry: true });
        return;
      }
      done();
      if (loud) showToast(GEO_REASON[err.code] || `Polohu se nepodařilo zjistit (${err.message}).`);
    },
    geoOptions(retry),
  );
}

// Při startu zkus zobrazit počasí podle aktuální polohy uživatele. Placeholder
// (poslední/oblíbené místo) je už vykreslený, takže tohle jen dobehne a nahradí
// ho — ale JEN pokud uživatel mezitím sám nezvolil jiné místo, a NIKDY když už
// polohu dřív odmítl (žádné otravné opakované dotazy).
async function autoLocateOnStart() {
  if (!navigator.geolocation) return;
  try {
    const st = await navigator.permissions?.query({ name: "geolocation" });
    if (st && st.state === "denied") {
      // Tichý start se neptá, ale uživatel má vědět, proč se poloha neurčila —
      // jinak to vypadá jako rozbitá appka. Tlačítko dostane nápovědu.
      const btn = document.getElementById("geo");
      if (btn) btn.title = "Přístup k poloze je zamítnutý — povol ho v nastavení prohlížeče";
      return;
    }
  } catch { /* Permissions API nemusí být — pokračuj, getCurrentPosition si prompt vyřeší */ }
  locateMe(false);
}

// ── Service Worker ────────────────────────────────────────────────────────────
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
