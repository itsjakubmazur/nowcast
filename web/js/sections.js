// Pohledy appky — Teď / Den a týden / Mapa / Proč tomu věřit.
//
// Redesign 12/2026 (Návrh 4). Dřív byla appka jeden svitek dvaceti panelů
// a navigace jen skákala; žádný panel se neschovával, protože schovávání
// bez vidět, že se něco schovává, působilo jako ztráta funkcí. Teď jsou
// to čtyři pojmenované obrazovky s vlastní otázkou a záložka, na které
// jsi, je vždy vidět (nahoře na desktopu, dole na mobilu). Přepnutí je
// výslovné, ne vedlejší účinek rolování, takže se nic neztrácí potichu.
//
// Stav drží <body data-view="…">; CSS podle něj rozhoduje, co je vidět.
// Adresa nese pohled v hashi (#tyden), ať jde odkaz sdílet a tlačítko Zpět
// vrací tam, kde člověk byl.

const VIEWS = ["now", "week", "map", "why"];
const HASH = { now: "ted", week: "tyden", map: "mapa", why: "duvera" };
const FROM_HASH = Object.fromEntries(Object.entries(HASH).map(([k, v]) => [v, k]));

let _view = "now";

export function currentView() { return _view; }

function buttons() {
  return [...document.querySelectorAll("#viewnav button[data-view], #tabbar button[data-view]")];
}

function apply(view, { push = false, focus = false } = {}) {
  if (!VIEWS.includes(view)) view = "now";
  const changed = view !== _view;
  _view = view;
  document.body.dataset.view = view;
  for (const b of buttons()) {
    const on = b.dataset.view === view;
    b.setAttribute("aria-pressed", String(on));
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  const nav = document.getElementById("viewnav");
  if (nav) nav.style.setProperty("--sec-i", String(VIEWS.indexOf(view)));
  if (push) {
    const h = "#" + HASH[view];
    if (location.hash !== h) history.pushState({ view }, "", h);
  }
  if (changed) {
    // Nový pohled začíná nahoře — jinak by Týden zdědil pozici svitku z Teď.
    document.getElementById("content")?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0 });
    // Leaflet a Chart.js si měří kontejner; po změně rozvržení musí znovu.
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    window.dispatchEvent(new CustomEvent("nowcast:view", { detail: { view } }));
  }
  if (focus) document.querySelector(`#viewnav button[data-view="${view}"]`)?.focus();
}

export function setView(view) { apply(view, { push: true }); }

export function initSections() {
  const fromHash = FROM_HASH[(location.hash || "").slice(1)];
  apply(fromHash || "now");

  const onClick = e => {
    const btn = e.target.closest("button[data-view]");
    if (!btn) return;
    apply(btn.dataset.view, { push: true });
  };
  document.getElementById("viewnav")?.addEventListener("click", onClick);
  document.getElementById("tabbar")?.addEventListener("click", onClick);
  // Odkazy uvnitř obsahu ("Den a týden →") — data-goto na čemkoli.
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-goto]");
    if (!a) return;
    e.preventDefault();
    apply(a.dataset.goto, { push: true });
  });

  document.getElementById("viewnav")?.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const i = VIEWS.indexOf(_view) + (e.key === "ArrowRight" ? 1 : -1);
    if (i < 0 || i >= VIEWS.length) return;
    e.preventDefault();
    apply(VIEWS[i], { push: true, focus: true });
  });

  window.addEventListener("popstate", () => {
    apply(FROM_HASH[(location.hash || "").slice(1)] || "now");
  });
}

/**
 * Tečka u záložky, ve které se právě něco děje — třeba že v Teď hrozí
 * bouřka nebo že v Proč tomu věřit hlásí upozornění chybu.
 */
export function markSectionAlerts() {
  const flags = { now: false, week: false, map: false, why: false };
  const cd = document.getElementById("rain-countdown");
  const impact = document.getElementById("storm-impact");
  flags.now = !!(impact?.classList.contains("show")
    || (cd?.classList.contains("show") && /min|hod/.test(cd.textContent || "")));
  const push = document.getElementById("push-status");
  flags.why = !!(push?.textContent && /nefunguj|chyb|selh/i.test(push.textContent));
  for (const b of buttons()) b.dataset.alert = flags[b.dataset.view] ? "1" : "0";
}
