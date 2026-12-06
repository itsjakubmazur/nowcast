// Prořezání kolizí teplotních štítků na mapě.
//
// České stanice (stations.js) i světové METAR/bóje (worldtemp.js) se ředí
// každé zvlášť mřížkou podle zoomu — ale navzájem o sobě nevědí. Na hranici
// a kolem bodu vybraného místa se pak štítky obou vrstev překrývaly a lezly
// pod špendlík (na screenshotu "-2,8°" napůl schované pod pinem).
//
// Tady se po každém překreslení projdou všechny štítky v pořadí priority
// (ČHMÚ > světové) a štítek, který by překryl už umístěný štítek nebo
// špendlík místa, se skryje. Skrývá se přes visibility, ne odebráním
// markeru — vrstvy si své markery spravují samy a při dalším překreslení
// se rozhoduje znovu.
import { state } from "./state.js";

const PAD = 2;   // px mezery mezi štítky, ať se nedotýkají hranou

function overlaps(a, b) {
  return a.left < b.right + PAD && a.right + PAD > b.left
      && a.top < b.bottom + PAD && a.bottom + PAD > b.top;
}

export function declutterLabels() {
  const map = state.map;
  if (!map?.getContainer) return;
  const pane = map.getContainer().querySelector(".leaflet-marker-pane");
  if (!pane) return;
  const labels = [...pane.querySelectorAll(".temp-label-marker")];
  // ČHMÚ štítky (bez .wt-label) mají přednost před světovými.
  labels.sort((a, b) => a.classList.contains("wt-label") - b.classList.contains("wt-label"));

  const placed = [];
  const pin = state.locationMarker?.getElement?.();
  if (pin) placed.push(pin.getBoundingClientRect());

  for (const el of labels) {
    const host = el.closest(".leaflet-marker-icon") || el;
    host.style.visibility = "";
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    if (placed.some(p => overlaps(r, p))) { host.style.visibility = "hidden"; continue; }
    placed.push(r);
  }
}

let _raf = 0;
function schedule() {
  cancelAnimationFrame(_raf);
  _raf = requestAnimationFrame(declutterLabels);
}

export function initDeclutter() {
  const map = state.map;
  if (!map?.getContainer) return;
  const pane = map.getContainer().querySelector(".leaflet-marker-pane");
  if (pane && typeof MutationObserver === "function") {
    new MutationObserver(schedule).observe(pane, { childList: true });
  }
  map.on?.("zoomend", schedule);
  map.on?.("moveend", schedule);
}
