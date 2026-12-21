"""
Vlastní PWS stanice (IBRNO445 Brno, IVENDR18 Vendryně) — aktuální data.

WU API se odsud nevolá: obě stanice sbírá projekt Naše počasí (repo meteo-chalupa)
do Supabase a nowcast si poslední měření bere z jeho veřejného čtecího pohledu
public.meteo_observations (anon klíč, jen čtení). Šetří to sdílený WU klíč (1 500/den).
Tlak je přepočtený na hladinu moře.
Každý běh akumuluje historii do wu_history.json (načte z Pages, přidá, uloží).
Výstup: data/wu_stations.json, data/wu_history.json
"""

import json
import os
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).parent))
from ingest import DATA_DIR

SB_URL   = os.environ.get("METEO_SUPABASE_URL", "").rstrip("/")
SB_KEY   = os.environ.get("METEO_SUPABASE_ANON_KEY", "")
TIMEOUT  = (5, 20)
HEADERS  = {"User-Agent": "Mozilla/5.0 (compatible; NowcastBot/1.0)"}

PAGES_BASE    = "https://itsjakubmazur.github.io/nowcast"
HISTORY_HOURS = 48

# Vlastní stanice
OWN_STATIONS = ["IBRNO445", "IVENDR18"]
NAMES = {"IBRNO445": "Brno", "IVENDR18": "Vendryně"}
# starší než tohle měření se nezobrazuje (stanice nebo sběr vypadl)
MAX_AGE = timedelta(hours=2)


def fetch_obs(station_ids: list[str]) -> list[dict]:
    """Poslední měření každé stanice ze Supabase, ve tvaru WU observation (pro parse_obs)."""
    if not SB_URL or not SB_KEY:
        print("  METEO_SUPABASE_URL / METEO_SUPABASE_ANON_KEY nejsou nastavené — přeskakuji", file=sys.stderr)
        return []
    h = {"apikey": SB_KEY, "Authorization": f"Bearer {SB_KEY}"}
    try:
        r = requests.get(f"{SB_URL}/rest/v1/meteo_station", headers=h, timeout=TIMEOUT,
                         params={"select": "id,lat,lon,elevation_m"})
        r.raise_for_status()
        meta = {s["id"]: s for s in r.json()}
    except Exception as e:
        print(f"  Supabase stanice chyba: {e}", file=sys.stderr)
        meta = {}

    results = []
    now = datetime.now(timezone.utc)
    for sid in station_ids:
        try:
            r = requests.get(f"{SB_URL}/rest/v1/meteo_observations", headers=h, timeout=TIMEOUT, params={
                "select": "obs_time,temp_c,humidity,heat_index_c,wind_chill_c,pressure_hpa,wind_speed_kmh,"
                          "wind_gust_kmh,wind_dir_deg,precip_rate_mm,precip_total_mm,uv,solar_wm2",
                "station_id": f"eq.{sid}", "temp_c": "not.is.null",
                "order": "obs_time.desc", "limit": "1",
            })
            r.raise_for_status()
            rows = r.json()
        except Exception as e:
            print(f"  Supabase chyba ({sid}): {e}", file=sys.stderr)
            continue
        if not rows:
            print(f"  {sid}: žádné měření", file=sys.stderr)
            continue
        o = rows[0]
        t = datetime.fromisoformat(o["obs_time"].replace("Z", "+00:00"))
        if now - t > MAX_AGE:
            print(f"  {sid}: poslední měření je z {o['obs_time']}, přeskakuji", file=sys.stderr)
            continue
        m = meta.get(sid, {})
        results.append({
            "stationID": sid,
            "neighborhood": NAMES.get(sid, sid),
            "lat": m.get("lat"), "lon": m.get("lon"),
            "obsTimeUtc": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "humidity": o["humidity"], "winddir": o["wind_dir_deg"],
            "solarRadiation": o["solar_wm2"], "uv": o["uv"],
            "metric": {
                "temp": o["temp_c"], "heatIndex": o["heat_index_c"], "windChill": o["wind_chill_c"],
                "windSpeed": o["wind_speed_kmh"], "windGust": o["wind_gust_kmh"],
                "pressure": o["pressure_hpa"], "precipRate": o["precip_rate_mm"],
                "precipTotal": o["precip_total_mm"], "elev": m.get("elevation_m"),
            },
        })
    return results


def parse_obs(o: dict, own: bool = False) -> dict | None:
    """Přeloží WU observation do kompaktního záznamu pro frontend."""
    m = o.get("metric", {})
    lat = o.get("lat")
    lon = o.get("lon")
    if lat is None or lon is None:
        return None
    return {
        "id":        o.get("stationID", ""),
        "name":      o.get("neighborhood", o.get("stationID", "")),
        "own":       own,
        "lat":       round(float(lat), 5),
        "lon":       round(float(lon), 5),
        "time_utc":  o.get("obsTimeUtc", ""),
        "temp":      m.get("temp"),
        "feels":     m.get("heatIndex") or m.get("windChill"),
        "humidity":  o.get("humidity"),
        "wind_kmh":  m.get("windSpeed"),
        "gust_kmh":  m.get("windGust"),
        "wind_dir":  o.get("winddir"),
        "pressure":  m.get("pressure"),
        "precip_rate":  m.get("precipRate"),
        "precip_total": m.get("precipTotal"),
        "solar_radiation": o.get("solarRadiation"),
        "uv":          o.get("uv"),
        "elev":        m.get("elev"),
    }


def _hist_size(doc) -> int:
    return sum(len(s.get("series", [])) for s in (doc or {}).get("stations", {}).values())


def load_wu_history() -> dict:
    """
    Historie se bere z toho zdroje, který jí má VÍC — ne z toho, který
    odpoví první.

    Dřív se brala z Pages a lokální kopie se použila jen tehdy, když Pages
    vůbec neodpověděly. To mělo dva důsledky a oba mazaly data:

      1. Když wu_history.json na Pages chyběl (fast běh ho nevyrobil a nebyl
         v carry seznamu), fetch skončil 404 → historie začala od nuly
         a předchozí měsíce se přepsaly prázdnem. Tohle je důvod, proč
         historie vlastních stanic nikdy nenarostla.
      2. Když cache obnovila plnou lokální kopii, ale na Pages ležela
         zkrácená, vyhrála ta zkrácená.

    Porovnání počtu záznamů obojí řeší: ať se stane cokoli, bere se ta větší.
    Sloučit je nejde spolehlivě (obě strany mají stejné klíče s jinou délkou
    řady), a větší z nich je vždycky nadmnožina té menší — obě rostou ze
    stejného zdroje.
    """
    local_doc = None
    local = DATA_DIR / "wu_history.json"
    if local.exists():
        try:
            local_doc = json.loads(local.read_text())
        except Exception:
            local_doc = None

    pages_doc = None
    try:
        r = requests.get(f"{PAGES_BASE}/data/wu_history.json",
                         headers=HEADERS, timeout=10)
        if r.ok:
            pages_doc = r.json()
    except Exception as e:
        print(f"  WU Pages historie nedostupná: {e}", file=sys.stderr)

    n_local, n_pages = _hist_size(local_doc), _hist_size(pages_doc)
    print(f"  WU historie: lokálně {n_local}, na Pages {n_pages} záznamů",
          file=sys.stderr)
    if n_pages == 0 and n_local == 0 and (pages_doc or local_doc) is None:
        print("  WU historie: ZAČÍNÁM OD NULY — ani jeden zdroj nemá data",
              file=sys.stderr)
    best = local_doc if n_local >= n_pages else pages_doc
    return best if best and best.get("stations") is not None else {"stations": {}}


def append_wu_history(history: dict, stations: list, cutoff_dt: str) -> dict:
    for obs in stations:
        sid = obs["id"]
        if not obs.get("time_utc"):
            continue
        if sid not in history["stations"]:
            history["stations"][sid] = {
                "name":   obs["name"],
                "own":    obs.get("own", False),
                "lat":    obs["lat"],
                "lon":    obs["lon"],
                "series": [],
            }
        entry = {"dt": obs["time_utc"]}
        for key in ("temp", "humidity", "pressure", "wind_kmh", "gust_kmh",
                    "wind_dir", "precip_rate", "precip_total", "solar_radiation", "uv"):
            if obs.get(key) is not None:
                entry[key] = obs[key]
        series = history["stations"][sid]["series"]
        if not series or series[-1].get("dt") != entry["dt"]:
            series.append(entry)
        history["stations"][sid]["series"] = [
            e for e in series if e.get("dt", "") >= cutoff_dt
        ]
    return history


def main():
    print("\n=== Vlastní PWS stanice — poslední měření ze Supabase (Naše počasí) ===")

    if not SB_URL or not SB_KEY:
        print("  Supabase není nastavený — ukládám prázdný soubor")
        out = {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "stations": [],
            "error": "METEO_SUPABASE_URL / METEO_SUPABASE_ANON_KEY nejsou nastavené",
        }
        path = DATA_DIR / "wu_stations.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w") as f:
            json.dump(out, f, indent=2, ensure_ascii=False)
        return

    # Vlastní stanice
    print(f"  Stahuji vlastní stanice: {', '.join(OWN_STATIONS)}")
    own_obs = fetch_obs(OWN_STATIONS)
    stations = []

    for o in own_obs:
        parsed = parse_obs(o, own=True)
        if parsed:
            stations.append(parsed)
            print(f"  ✓ {parsed['id']:12s}  {parsed['temp']}°C  "
                  f"hum {parsed['humidity']}%  vítr {parsed['wind_kmh']} km/h")

    now_utc   = datetime.now(timezone.utc)
    cutoff_dt = (now_utc - timedelta(hours=HISTORY_HOURS)).isoformat(timespec="minutes")

    out = {
        "generated_at_utc": now_utc.isoformat(),
        "stations": stations,
    }
    path = DATA_DIR / "wu_stations.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
    print(f"✓ WU OK — {len(stations)} stanic → {path}")

    # Historie
    history = load_wu_history()
    history = append_wu_history(history, stations, cutoff_dt)
    history["updated_at_utc"] = now_utc.isoformat()
    total = sum(len(s.get("series", [])) for s in history["stations"].values())
    hist_path = DATA_DIR / "wu_history.json"
    hist_path.write_text(json.dumps(history, ensure_ascii=False))
    print(f"  ✓ wu_history.json — {total} záznamů", file=sys.stderr)


if __name__ == "__main__":
    main()
