---
name: nowcast
description: Přesný přístroj na české počasí — mapa, pod ní jedna časová osa, vedle čtení.
colors:
  inkoust-pozadi: "#0B0E12"
  inkoust-plocha: "#0E1217"
  inkoust-vyvyseny: "#151A21"
  inkoust-vyvyseny-2: "#1C222B"
  text: "#E6EBF0"
  text-2: "#B4BDC7"
  tlumeny: "#8B96A2"
  akcent: "#8AB4FF"
  akcent-svetly-motiv: "#2F63C8"
  srazky: "#6CB6E8"
typography:
  rozhrani: "Geist 400/500"
  cisla: "Geist Mono 400/500, tabular-nums"
  stupnice: "11 / 12 / 13 / 14 / 15 / 18 / 22 / 56 px"
radius:
  panel: 16px
  karta: 12px
  ovladac: 8px
  mini: 6px
---

# Design System: nowcast

Redesign 12/2026 (Návrh 3). Nahrazuje původní „sklo nad radarovou mapou“.
Tokeny žijí v `web/css/app.css` ve třech blocích: `:root` (tmavý),
`@media (prefers-color-scheme: light) :root:not([data-theme])` a
`[data-theme="light"]`. Testy (`tests/smoke.mjs`) hlídají stupnice
a kontrast, nový token se proto přidává do všech tří bloků.

## Směr

- **Produkt.** Nowcast srážek a předpověď pro jedno místo v Česku: co bude
  v příštích dvou hodinách, dnes a tento týden, a proč to tak appka tvrdí.
- **Charakter.** Přesný, klidný, vykládá důvody.
- **Svět.** Meteorologické přístroje a mapy, noční směna nad radarem.
- **Momenty.** Radarová mapa a časový pás pod ní. Jen tam má barva prostor.
- **Podpis.** Tenká svislá čára „teď“. Je na každé časové ose: v pásu
  radaru, ve 48h křivce, v týdnu, ve sloupcích srážek, v meteogramu.

## Rozvržení

Desktop (> 768 px):

```
┌──────────────── horní lišta 56 px ─────────────────┐
│ obsah 420 px │ mapa                    │ vrstvy    │
│ (#content,   │                         │ (#layer-  │
│  jeden       │                         │  rail)    │
│  svitek)     │ ┌─ časový pás (#radar-bar) ───────┐ │
│              │ └─────────────────────────────────┘ │
└──────────────┴─────────────────────────────────────┘
```

- Šířka sloupce `--col`: 420 px, 380 px do 1180 px, 340 px do 960 px.
- Celý obsah je v jednom svitku `#content` (dřív dva: levá karta a pravý
  panel). Navigace sekcí `#secnav` je v něm přilepená nahoře.
- Mobil (≤ 768 px) je jeden tok: hlavička (sticky) → mapa 44vh → časový pás →
  vrstvy → obsah s přilepenou navigací pod hlavičkou → patička.
  Pozor: `html, body` musí mít na mobilu `overflow: visible`, jinak sticky
  nefunguje (body by se stal svitkem, který neroluje).

## Časový pás (`web/js/strip.js`)

Jedna vodorovná osa pod mapou se třemi měřítky (segmentový přepínač
`.strip-zoom`, volba se pamatuje v `localStorage["nowcast.stripZoom"]`):

| Měřítko | Co ukazuje | Co řídí kurzor |
|---|---|---|
| Radar | snímky radaru −2 h až +2 h, sloupce intenzity nad osou | mapu (snímek) |
| 2 dny | teplota po hodinách, pás rozptylu modelů, noc, 0 °C, srážky | jen čtení v hlavičce pásu |
| Týden | denní rozpětí teplot, srážky | čtení, puštěním otevře detail dne |

Mapa ukazuje vždy radar; model po hodinách jako vrstvu nemáme a pás to
říká poznámkou pod osou. Mimo ČR je výchozí měřítko 2 dny.

## Barvy

- Plochy a text jsou neutrální inkoustová řada, nic nemá barevné pozadí.
- Jeden akcent (`--accent`): výběr, klíčové číslo, aktivní vrstva (ikona).
  Ve světlém motivu tmavší `#2F63C8`, aby splnil 4,5:1 jako text.
- Barva dat: srážky `--rain`, mráz `--freeze`, noc `--night`, sémantické
  barvy (`--red`, `--orange`, `--green` …) jen tam, kde nesou význam,
  jako text vždy přes `*-text` varianty (AA v obou motivech, hlídá test).
- Štítky stanic na mapě: neutrální plocha, hodnota textem, barva teploty
  jen jako 3px proužek vlevo (`--tc`).
- Hranice jsou vlasové linky `--line` / `--line2` (text v 8 / 15 %).
  Hloubka z kroků ploch, stíny jen u plovoucích prvků nad mapou.

## Typografie

- Geist pro rozhraní, Geist Mono pro čísla, časy a meta. Self-hosted ve
  `web/fonts`, latin + latin-ext.
- Váhy 400 a 500. Hierarchie velikostí a barvou, ne tučností.
- Větné písmo všude, žádné verzálky s prostrkáním.
- Velikosti jen z tokenů `--fs-*`; syrové `font-size` v CSS test odmítne.

## Komponenty

- **Segmentový přepínač** — jedna gramatika pro `#secnav`, `.strip-zoom`,
  `.pp-tabs`, `.meteo-tabs`, `.chmi-tabs`: plocha `--surface`, vybraný
  segment `--raised2` + vnitřní linka, `aria-pressed`/`aria-selected`.
- **Výběr vs. vypínač** — výběr veličiny (`.layer-btn.active`) je výplň;
  zapnutá vrstva (`button.ctrl.active`) je obrys `--muted` na `--raised`
  s akcentovou ikonou. Nesmí vypadat stejně (test).
- **Dlaždice** — mřížka s 1px mezerou na `--line`, popisek 12 px tlumeně,
  hodnota v Mono, jednotka menší.
- **Sekce** — padding 20 px, oddělené vlasovou linkou, nadpis `--fs-md` 500.
- **Ikony** — jedna sada (`web/js/uiicons.js`), tah 1.5, barva textu.
  Stav počasí kreslí Meteocons (`img.wicon`). Emoji nikde (test).
- **Dotykové cíle** na mobilu ≥ 40 px (play) a 44 px (tlačítka lišty).

## Nedělat

- Sklo, `backdrop-filter`, barevné záře a přechody mezi odstíny.
- Druhý akcent, barevná pozadí karet, verzálky v nadpisech.
- Novou časovou osu jinde než v pásu — data s časem patří na osu s čarou
  „teď“.
- Plovoucí panely přes mapu, které zakryjí střed (vrstvy patří do pravého
  horního rohu, výběr veličiny do levého, čipy bouřek nad pás).
