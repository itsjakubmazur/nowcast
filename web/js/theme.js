// Motiv: od redesignu 12/2026 je výchozí SVĚTLÝ, i když má systém tmavý
// režim — appka je navržená do světla. Tmavý je ruční volba, která se
// uloží a vždy vyhraje (viz app.css: :root světlý, [data-theme="dark"]).

import { uiIcon } from "./uiicons.js";

const THEME_KEY = "nowcast_theme"; // "dark" | "light" | "system" | absent = světlý (výchozí)

function systemPrefersLight() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
}

function applyThemeColorMeta(isLight) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", isLight ? "#ffffff" : "#0e1217");
}

export function initTheme() {
  const btn = document.getElementById("btn-theme");

  // Vždy čte čerstvou hodnotu z localStorage — NESMÍ se zachytit jednou do
  // uzávěru, jinak render() po kliknutí pořád vidí starou hodnotu (viz #4).
  function currentIsLight() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light") return true;
    if (saved === "dark") return false;
    if (saved === "system") return systemPrefersLight();
    return true;
  }

  function render() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light") document.documentElement.setAttribute("data-theme", "light");
    else if (saved === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else if (saved === "system" && !systemPrefersLight()) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme"); // výchozí = světlý :root
    const isLight = currentIsLight();
    // Glyf, ne emoji: ☀️/🌙 se na každé platformě kreslí jinak (a barevně)
    // uprostřed řady jednobarevných ikon v topbaru.
    if (btn) {
      btn.innerHTML = uiIcon(isLight ? "moon" : "sun");
      btn.title = isLight ? "Přepnout na tmavý motiv" : "Přepnout na světlý motiv";
      btn.setAttribute("aria-label", btn.title);
    }
    applyThemeColorMeta(isLight);
  }
  _render = render;
  render();

  if (btn) {
    btn.addEventListener("click", () => {
      const nowLight = currentIsLight();
      const next = nowLight ? "dark" : "light";
      localStorage.setItem(THEME_KEY, next);
      window.__nowcastTheme = next;
      render();
      window.dispatchEvent(new CustomEvent("nowcast:theme-changed"));
    });
  }

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (localStorage.getItem(THEME_KEY) === "system") {
        render();
        window.dispatchEvent(new CustomEvent("nowcast:theme-changed"));
      }
    });
  }
}

/**
 * Uložená PREFERENCE, ne aktuální motiv: "" znamená výchozí světlý,
 * "system" sleduje prefers-color-scheme.
 *
 * Tlačítko v topbaru umí jen rychlé přepnutí světlý/tmavý. Kdo ho jednou
 * zmáčkl, se ale ke třetímu stavu nedostal zpátky — volba se uloží a od té
 * chvíle vždy vyhraje nad `prefers-color-scheme`. Na telefonu, který v noci
 * přepíná sám, to znamenalo ruční přepínání napořád.
 */
export function getThemePref() {
  const v = localStorage.getItem(THEME_KEY) || "";
  return v === "light" ? "" : v;
}

/** @param {"" | "light" | "dark" | "system"} pref  prázdný řetězec = výchozí světlý */
export function setThemePref(pref) {
  if (pref === "light" || pref === "dark" || pref === "system") localStorage.setItem(THEME_KEY, pref);
  else localStorage.removeItem(THEME_KEY);
  window.__nowcastTheme = pref || null;
  _render?.();
  window.dispatchEvent(new CustomEvent("nowcast:theme-changed"));
}

// initTheme() sem uloží svůj render(), aby ho setThemePref() mohl zavolat.
let _render = null;

export function isDarkTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}
