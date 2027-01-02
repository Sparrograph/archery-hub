from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
CACHE_PATH = DATA_DIR / "geocode_cache.json"

USER_AGENT = "ArcheryHubBot/0.6 (+https://github.com/Sparrograph/archery-hub)"
KARTVERKET_ADR_URL = "https://ws.geonorge.no/adresser/v1/sok"
KARTVERKET_STED_URL = "https://ws.geonorge.no/stedsnavn/v1/navn"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"

CLUB_STOPWORDS = (
    "bueskyttere",
    "bueskytterklubb",
    "bueskytterlag",
    "bueskyttergruppe",
    "bueskytter",
    "buelag",
    "bueklubb",
    "idrettslag",
    "idrettsforening",
    "il",
    "if",
    "sk",
    "bk",
    "bsk",
)

_last_nominatim_ts = 0.0


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_json_store(path: Path) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Returnerer (items, wrapper_dict_eller_None) slik at opprinnelig struktur bevares."""
    if not path.exists():
        return [], None
    raw = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(raw, list):
        return raw, None
    if isinstance(raw, dict) and isinstance(raw.get("items"), list):
        return raw["items"], raw
    return [], None


def save_json_store(
    path: Path,
    items: list[dict[str, Any]],
    wrapper: dict[str, Any] | None,
) -> None:
    if wrapper is not None:
        wrapper["items"] = items
        wrapper["count"] = len(items)
        wrapper["updated_at"] = utc_now_iso()
        payload: Any = wrapper
    else:
        payload = items
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def load_cache() -> dict[str, dict[str, Any]]:
    if not CACHE_PATH.exists():
        return {}
    try:
        raw = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (json.JSONDecodeError, OSError):
        return {}


def save_cache(cache: dict[str, dict[str, Any]]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(
        json.dumps(dict(sorted(cache.items())), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def build_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(
        {
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            "Accept-Language": "nb-NO,nb;q=0.9,en;q=0.6",
        }
    )
    return session


def valid_coords(lat: float, lon: float) -> bool:
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return False
    if abs(lat) < 0.001 and abs(lon) < 0.001:
        return False
    return True


def parse_nbf_description_coords(description: str) -> tuple[float, float] | None:
    if not description:
        return None

    lat_m = re.search(r"breddegrad\s*[:=]\s*(-?\d+[.,]\d+)", description, flags=re.IGNORECASE)
    lon_m = re.search(r"lengdegrad\s*[:=]\s*(-?\d+[.,]\d+)", description, flags=re.IGNORECASE)
    if not (lat_m and lon_m):
        return None

    lat = float(lat_m.group(1).replace(",", "."))
    lon = float(lon_m.group(1).replace(",", "."))

    # Korriger hvis breddegrad og lengdegrad er byttet om i Norge
    if 4.0 <= lat <= 32.0 and 57.0 <= lon <= 72.0:
        lat, lon = lon, lat

    if not valid_coords(lat, lon):
        return None
    return round(lat, 6), round(lon, 6)


def extract_nbf_fallback_queries(event: dict[str, Any]) -> list[str]:
    queries: list[str] = []
    loc = (event.get("location") or "").strip()
    if loc:
        queries.append(loc)

    desc = event.get("description") or ""
    sted_m = re.search(r"^\s*sted\s*:\s*(.+)$", desc, flags=re.IGNORECASE | re.MULTILINE)
    if sted_m:
        sted = sted_m.group(1).strip(" .,-")
        if 2 < len(sted) < 90:
            queries.append(sted)

    title = (event.get("title") or "").strip()
    if " - " in title:
        club_part = title.rsplit(" - ", 1)[1].strip()
        cleaned = re.sub(
            r"\b(" + "|".join(CLUB_STOPWORDS) + r")\b",
            "",
            club_part,
            flags=re.IGNORECASE,
        )
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" ,.-")
        if len(cleaned) >= 2:
            queries.append(cleaned)

    # Dedupliser med bevart rekkefølge
    seen: set[str] = set()
    unique: list[str] = []
    for q in queries:
        key = q.lower()
        if key not in seen:
            seen.add(key)
            unique.append(q)
    return unique


def geocode_kartverket(session: requests.Session, query: str) -> tuple[float, float, str] | None:
    try:
        r = session.get(
            KARTVERKET_ADR_URL,
            params={"sok": query, "treffPerSide": 1},
            timeout=12,
        )
        if r.ok:
            adresser = r.json().get("adresser") or []
            if adresser:
                pt = adresser[0].get("representasjonspunkt") or {}
                lat, lon = pt.get("lat"), pt.get("lon")
                if lat is not None and lon is not None and valid_coords(float(lat), float(lon)):
                    return round(float(lat), 6), round(float(lon), 6), "kartverket_adr"
    except (requests.RequestException, ValueError):
        pass

    try:
        time.sleep(0.1)
        r = session.get(
            KARTVERKET_STED_URL,
            params={"sok": query, "treffPerSide": 1},
            timeout=12,
        )
        if r.ok:
            navn = r.json().get("navn") or []
            if navn:
                pt = navn[0].get("representasjonspunkt") or {}
                lat = pt.get("nord")
                lon = pt.get("øst") if "øst" in pt else pt.get("aust")
                if lat is not None and lon is not None and valid_coords(float(lat), float(lon)):
                    return round(float(lat), 6), round(float(lon), 6), "kartverket_sted"
    except (requests.RequestException, ValueError):
        pass

    return None


def geocode_nominatim(session: requests.Session, query: str) -> tuple[float, float, str] | None:
    global _last_nominatim_ts
    wait = 1.1 - (time.monotonic() - _last_nominatim_ts)
    if wait > 0:
        time.sleep(wait)
    _last_nominatim_ts = time.monotonic()

    try:
        r = session.get(
            NOMINATIM_URL,
            params={"q": query, "format": "json", "limit": 1},
            timeout=15,
        )
        if r.ok:
            results = r.json()
            if isinstance(results, list) and results:
                lat = float(results[0]["lat"])
                lon = float(results[0]["lon"])
                if valid_coords(lat, lon):
                    return round(lat, 6), round(lon, 6), "nominatim"
    except (requests.RequestException, ValueError, KeyError):
        pass

    return None


def cached_lookup(
    session: requests.Session,
    cache: dict[str, dict[str, Any]],
    query: str,
    prefer_norway: bool,
) -> tuple[float, float, str] | None:
    norm_key = f"{'no' if prefer_norway else 'intl'}:{query.strip().lower()}"
    if norm_key in cache:
        entry = cache[norm_key]
        if entry.get("lat") is not None and entry.get("lon") is not None:
            return float(entry["lat"]), float(entry["lon"]), str(entry.get("source") or "cache")
        return None

    result: tuple[float, float, str] | None = None
    if prefer_norway:
        result = geocode_kartverket(session, query)
        if result is None:
            result = geocode_nominatim(session, f"{query}, Norway")
    else:
        result = geocode_nominatim(session, query)

    if result:
        lat, lon, src = result
        cache[norm_key] = {
            "lat": lat,
            "lon": lon,
            "source": src,
            "query": query,
            "updated_at": utc_now_iso(),
        }
        return lat, lon, src

    cache[norm_key] = {
        "lat": None,
        "lon": None,
        "source": "miss",
        "query": query,
        "updated_at": utc_now_iso(),
    }
    return None


def process_nbf(session: requests.Session, cache: dict[str, dict[str, Any]]) -> None:
    path = DATA_DIR / "nbf_calendar.json"
    items, wrapper = load_json_store(path)
    if not items:
        print("Fant ingen NBF-stevner i nbf_calendar.json.")
        return

    direct = 0
    fallback = 0
    missing = 0

    for event in items:
        coords = parse_nbf_description_coords(event.get("description") or "")
        if coords:
            event["lat"], event["lon"] = coords
            event["geo_source"] = "nbf_ical"
            direct += 1
            continue

        found = None
        for q in extract_nbf_fallback_queries(event):
            found = cached_lookup(session, cache, q, prefer_norway=True)
            if found:
                break

        if found:
            event["lat"], event["lon"], event["geo_source"] = found
            fallback += 1
        else:
            missing += 1

    save_json_store(path, items, wrapper)
    print(
        f"NBF-stevner: {direct + fallback}/{len(items)} geokodet "
        f"({direct} direkte fra NBF, {fallback} via Kartverket/Nominatim, {missing} uten treff)"
    )


def clean_wa_part(val: Any) -> str:
    text = str(val or "").strip()
    if text.lower() in {"", "not defined", "none", "null", "n/a"}:
        return ""
    return text


def build_wa_queries(event: dict[str, Any]) -> list[str]:
    addr = event.get("Address") if isinstance(event.get("Address"), dict) else {}
    place = clean_wa_part(event.get("Place")) or clean_wa_part(addr.get("Place"))
    venue = clean_wa_part(event.get("Venue"))
    state = clean_wa_part(addr.get("State"))
    country = (
        clean_wa_part(event.get("CountryName"))
        or clean_wa_part(addr.get("ContryName"))
        or clean_wa_part(event.get("Country"))
    )

    candidates: list[str] = []
    if place and state and country:
        candidates.append(f"{place}, {state}, {country}")
    if place and country:
        candidates.append(f"{place}, {country}")
    if venue and country and venue.lower() != place.lower():
        candidates.append(f"{venue}, {country}")
    if place:
        candidates.append(place)
    if country:
        candidates.append(country)

    seen: set[str] = set()
    unique: list[str] = []
    for q in candidates:
        k = q.lower()
        if k not in seen:
            seen.add(k)
            unique.append(q)
    return unique


def process_wa(session: requests.Session, cache: dict[str, dict[str, Any]]) -> None:
    path = DATA_DIR / "wa_competitions.json"
    items, wrapper = load_json_store(path)
    if not items:
        print("Fant ingen World Archery-stevner i wa_competitions.json.")
        return

    matched = 0
    missing = 0

    for event in items:
        found = None
        for q in build_wa_queries(event):
            found = cached_lookup(session, cache, q, prefer_norway=False)
            if found:
                break

        if found:
            event["lat"], event["lon"], event["geo_source"] = found
            matched += 1
        else:
            missing += 1

    save_json_store(path, items, wrapper)
    print(f"World Archery: {matched}/{len(items)} geokodet ({missing} uten treff)")
SE_CLUB_STOPWORDS = (
    "bågskytteförening",
    "bågskytteklubb",
    "bågskyttarna",
    "bågskyttar",
    "bågskyttegille",
    "bågskytte",
    "idrottsförening",
    "skytteförening",
    "sportklubb",
    "bk",
    "bf",
    "bsk",
    "if",
    "ik",
    "sk",
    "isf",
    "aik",
)


def _in_country_bbox(lat: float, lon: float, country: str) -> bool:
    if country == "SE":
        return 54.8 <= lat <= 69.5 and 10.5 <= lon <= 24.5
    if country == "DK":
        return 54.4 <= lat <= 58.0 and 7.8 <= lon <= 15.5
    return valid_coords(lat, lon)


def _clean_se_club_place(organizer: str) -> str:
    text = organizer.strip()
    if not text:
        return ""
    for word in SE_CLUB_STOPWORDS:
        text = re.sub(rf"\b{re.escape(word)}\b", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"[,:;()]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def build_nordic_queries(event: dict[str, Any]) -> list[str]:
    country = str(event.get("country") or "").strip().upper()
    location = str(event.get("location") or "").strip()
    organizer = str(event.get("organizer") or "").strip()
    queries: list[str] = []

    def add(q: str) -> None:
        q_clean = re.sub(r"\s+", " ", q).strip(" ,")
        if q_clean and q_clean not in queries:
            queries.append(q_clean)

    if country == "DK":
        if location:
            add(f"{location}, Denmark")
            # Hvis "Hvidkildevej 64, 2400 København NV" ikke treffer, prøv "2400 København NV, Denmark"
            parts = [p.strip() for p in location.split(",") if p.strip()]
            if len(parts) >= 2:
                add(f"{parts[-1]}, Denmark")
                city_only = re.sub(r"^\d{4}\s+", "", parts[-1]).strip()
                if city_only:
                    add(f"{city_only}, Denmark")
        if organizer:
            add(f"{organizer}, Denmark")
    elif country == "SE":
        place = _clean_se_club_place(organizer)
        if location and place:
            add(f"{location}, {place}, Sweden")
        if location:
            add(f"{location}, Sweden")
        if place:
            add(f"{place}, Sweden")

    return queries


def process_nordic(session: requests.Session, cache: dict[str, dict[str, Any]]) -> None:
    path = DATA_DIR / "nordic_calendar.json"
    items, wrapper = load_json_store(path)
    if not items:
        print("Fant ingen nordiske stevner i nordic_calendar.json.")
        return

    direct = 0
    geocoded = 0
    missing = 0

    for event in items:
        country = str(event.get("country") or "").strip().upper()
        lat = event.get("lat")
        lon = event.get("lon")
        if lat is not None and lon is not None:
            try:
                if _in_country_bbox(float(lat), float(lon), country):
                    direct += 1
                    continue
            except (TypeError, ValueError):
                pass
            event["lat"] = None
            event["lon"] = None
            event["geo_source"] = None

        hit: tuple[float, float, str] | None = None
        for q in build_nordic_queries(event):
            res = cached_lookup(session, cache, q, prefer_norway=False)
            if res and _in_country_bbox(res[0], res[1], country):
                hit = res
                break

        if hit:
            event["lat"], event["lon"], event["geo_source"] = hit
            geocoded += 1
        else:
            event["lat"] = None
            event["lon"] = None
            event["geo_source"] = None
            missing += 1

    save_json_store(path, items, wrapper)
    print(
        f"Nordiske stevner: {len(items)} "
        f"({direct} direkte/bevart, {geocoded} via Nominatim, {missing} uten treff)"
    )

def main() -> None:
    session = build_session()
    cache = load_cache()
    before_cache = len(cache)

    try:
        print("=== Geokoding av stevner ===")
        process_nbf(session, cache)
        process_wa(session, cache)
        process_nordic(session, cache)
    finally:
        save_cache(cache)
        print(
            f"Cache lagret i {CACHE_PATH.name}: {len(cache)} oppslag "
            f"(+{len(cache) - before_cache} nye)"
        )


if __name__ == "__main__":
    main()