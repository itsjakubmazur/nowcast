---
name: nowcast
description: Přesný přístroj na české počasí — čtyři pohledy, každý odpovídá na jednu otázku.
colors:
  pozadi: "#EEF1F4"
  plocha: "#FFFFFF"
  vyvyseny: "#F5F7F9"
  vyvyseny-2: "#E9EDF2"
  text: "#121820"
  text-2: "#3D4753"
  tlumeny: "#5D6773"
  akcent: "#2F63C8"
  srazky: "#2F86C9"
  tmavy-motiv-pozadi: "#0B0E12"
  tmavy-motiv-akcent: "#8AB4FF"
typography:
  rozhrani: "Geist 300/400/500"
  cisla: "Geist Mono 400/500, tabular-nums"
  stupnice: "11 / 12 / 13 / 14 / 15 / 18 / 22 / 24 / 26 / 28 / 30 / 56 / 60 / 72 px"
radius:
  panel: 16px
  karta: 12px
  ovladac: 8px
  mini: 6px
---

# Design System: nowcast

Redesign 12/2026 (Návrh 4). Nahrazuje Návrh 3 (jeden svitek dvaceti panelů
s navigací, která jen skákala). Výchozí motiv je **světlý**; tmavý je ruční
volba v nastavení nebo tlačítkem v liště, třetí volba „Podle systému“
sleduje `prefers-color-scheme`.

Tokeny žijí v `web/css/app.css` ve třech blocích: `:root` (světlý,
výchozí), `[data-theme="light"]` (týž světlý, ruční volba) a
`[data-theme="dark"]`. Testy (`tests/smoke.mjs`) hlídají stupnice
a kontrast, nový token se proto přidává do všech tří bloků.

## Směr

- **Produkt.** Nowcast srážek a předpověď pro jedno místo v Česku: co bude
  v příštích dvou hodinách, dnes a tento týden, a proč to tak appka tvrdí.
- **Charakter.** Přesný, klidný, vykládá důvody.
- **Svět.** Meteorologické přístroje a mapy, denní světlo nad krajinou.
- **Momenty.** Barevné ikony počasí (Meteocons), přechod teplot v týdnu,
  radarová mapa. Chrom zůstává tichý.
- **Podpis.** Tenká svislá čára „teď“ na každé časové ose.

## Čtyři pohledy (`web/js/sections.js`)

| Pohled | Otázka | Hash | Obsah |
|---|---|---|---|
| Teď | Bude pršet, mám jít ven? | `#ted` | hlava s teplotou a ikonou, srážky 2 h / 12 h, příštích 48 h, verdikt |
| Den a týden | Jak bude? | `#tyden` | titulek týdne větou, 7 dní jako sloupce, rozbalený den, aktivity, ovzduší, astro |
| Mapa | Kde to je? | `#mapa` | celá mapa, radar a časový pás, vrstvy |
| Proč tomu věřit | Můžu tomu věřit? | `#duvera` | titulek o shodě modelů, graf modelů, přesnost, stanice, data |

- Stav drží `<body data-view>`; CSS podle něj rozhoduje, co je vidět. Panely
  nesou `data-sec` (now / today / week / data), today+week patří do Týdne,
  data do Proč tomu věřit.
- Záložky: desktop nahoře v liště (`#viewnav`, podtržení), mobil dole
  (`#tabbar`, 64 px). Obě hlásí `aria-pressed` + `aria-current`, šipky
  vlevo/vpravo přepínají. Odkazy v obsahu přepínají přes `data-goto`.
- Přepnutí posílá `nowcast:view`; grafy a mapa se po něm přeměří.
- Týden po návratu vždy otevře dnešek.

## Rozvržení

Desktop (> 768 px):

```
┌─ lišta: logo · Teď  Den a týden  Mapa  Proč tomu věřit · hledání · akce ─┐
│ Teď: list 460 px vlevo nad mapou přes celou plochu                        │
│ Týden / Proč: stránka, obsah + boční sloupec 360 px                       │
│ Mapa: celá plocha, pás radaru dole, vrstvy vpravo                         │
└───────────────────────────────────────────────────────────────────────────┘
```

- Mobil (≤ 768 px): jeden tok pod lištou, spodní záložky. V Teď mapa
  chybí (odkaz „Radar na mapě →“), týden jsou řádky s vodorovným
  přechodem teplot a detail dne se rozbalí přímo pod klepnutým řádkem.
- `html, body` mají na mobilu `overflow: visible`, jinak sticky nefunguje.

## Grafy

- **Příštích 48 hodin** (`strip.js`) — teplota, pás rozptylu modelů, noci,
  0 °C, srážky; posuvník čte hodnoty do řádku nad grafem.
- **Modely** (`modelschart.js`) — tlumené čáry jednotlivých modelů, akcentem
  best_match, popisky jen u krajních. Titulek pohledu Proč se píše z toho,
  kdy se modely rozejdou.
- **Týden** — svislý (desktop) / vodorovný (mobil) pruh rozpětí s přechodem
  `--blue` → `--orange`, poloha podle `--lo`/`--hi` celého týdne.

## Barvy

- Plochy a text jsou neutrální šedá řada, žádná barevná pozadí karet.
- Jeden akcent (`--accent`) v chromu: výběr, odkazy, klíčové číslo.
- Barva patří datům: ikony počasí (Meteocons), dvoutónové ikony veličin
  (`.ficon`, výplň s průhledností .16 + tah v barvě veličiny), přechod
  teplot, srážky `--rain`, mráz `--freeze`, noc `--night`.
- Sémantické barvy jako text vždy přes `*-text` varianty (AA v obou
  motivech, hlídá test).
- Hranice jsou vlasové linky `--line` / `--line2`. Ve světlém motivu
  měkký neutrální stín jen u listu nad mapou (`--sheet-shadow`).

## Typografie

- Geist pro rozhraní, Geist Mono pro čísla, časy a meta. Self-hosted ve
  `web/fonts`, latin + latin-ext.
- Teplota v hlavě Geist 300 (`--fs-temp`), titulky pohledů 500.
- Větné písmo všude, žádné verzálky s prostrkáním.
- Velikosti jen z tokenů `--fs-*`; syrové `font-size` v CSS test odmítne.

## Komponenty

- **Segmentový přepínač** — `.pp-tabs`, `.meteo-tabs`, `.chmi-tabs`:
  plocha `--surface`, vybraný segment `--raised2` + vnitřní linka.
- **Výběr vs. vypínač** — výběr veličiny je výplň, zapnutá vrstva obrys
  s akcentovou ikonou. Nesmí vypadat stejně (test).
- **Dlaždice** — bez rámečků, barevná ikona, popisek tlumeně, hodnota Mono.
- **Ikony rozhraní** — jedna sada (`web/js/uiicons.js`), tah 1.5, barva
  textu. Emoji nikde (test).
- **Dotykové cíle** na mobilu ≥ 40 px (play) a 44 px (tlačítka lišty).

## Nedělat

- Sklo, `backdrop-filter`, barevné záře a přechody mezi odstíny na plochách.
- Druhý akcent v chromu, barevná pozadí karet, verzálky v nadpisech.
- Schovávat obsah bez viditelné záložky — co není vidět, musí mít jméno.
- Plovoucí panely přes střed mapy.
