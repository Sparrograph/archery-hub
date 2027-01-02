from __future__ import annotations

import calendar
import html
import json
import re
import xml.etree.ElementTree as ET
from collections.abc import Callable
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import feedparser
import requests
from icalendar import Calendar
from bs4 import BeautifulSoup
# --- Konfigurasjon ---
NBF_ICAL_URL = "https://resultat.bueskyting.no/Event/Calendar"
WA_API_BASE = "https://api.worldarchery.org/"
YT_ATOM_TEMPLATE = "https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
SE_EVENTS_URL = "https://resultat.bagskytte.se/UpcomingEvents"
DK_EVENTS_API_URL = "https://bueskydningdanmark.dk/wp-json/tribe/events/v1/events"

RSS_FEEDS = [
    {
        "name": "Norsk presse",
        "url": "https://news.google.com/rss/search?q=(bueskyting+OR+bueskytter+OR+bueskyttere)+-site:frvr.com+-site:poki.com+-site:crazygames.com+-site:miniclip.com+-frvr+when:90d&hl=no&gl=NO&ceid=NO:no",
        "tags": ["norge", "nyheter"],
        "is_google_news": True,
    },
    # --- Norden ---
    {
        "name": "Bueskydning Danmark",
        "url": "https://bueskydningdanmark.dk/feed/",
        "tags": ["norden", "danmark", "nyheter", "internasjonalt"],
    },
    {
        "name": "Svenska Bågskytteförbundet",
        "url": "http://www.bagskytte.se/2.3622505218094947351f830/12.3622505218094947351fff3.portlet?state=rss&sv.contenttype=text/xml;charset=UTF-8",
        "tags": ["norden", "sverige", "nyheter", "internasjonalt"],
    },
    {
        # sjal.fi blokkerer vanlig RSS med HTTP 202 – prøver Google News site:-søk som fallback
        "name": "Suomen Jousiampujain Liitto",
        "url": "https://news.google.com/rss/search?q=site:sjal.fi&hl=fi&gl=FI&ceid=FI:fi",
        "tags": ["norden", "finland", "nyheter", "internasjonalt"],
        "is_google_news": True,
    },
    {
        "name": "Bogfimisamband Íslands",
        "url": "https://bogfimi.is/feed/",
        "tags": ["norden", "island", "nyheter", "internasjonalt"],
    },
    {
        "name": "Archery.is (Island)",
        "url": "https://archery.is/feed/",
        "tags": ["norden", "island", "nyheter", "internasjonalt"],
    },
    # --- Baltikum ---
    {
        "name": "Eesti Vibuliit",
        "url": "https://vibuliit.ee/feed/",
        "tags": ["baltikum", "estland", "nyheter", "internasjonalt"],
    },
    {
        "name": "Eesti Maastikuvibu Liit",
        "url": "https://www.faae.ee/feed/",
        "tags": ["baltikum", "estland", "felt", "nyheter", "internasjonalt"],
    },
    {
        "name": "Latvijas Loka šaušanas federācija",
        "url": "https://archery.lv/feed/",
        "tags": ["baltikum", "latvia", "nyheter", "internasjonalt"],
    },
    {
        "name": "Lietuvos lankininkų federacija",
        "url": "https://archery.lt/feed/",
        "tags": ["baltikum", "litauen", "nyheter", "internasjonalt"],
    },
    # --- Internasjonalt fag ---
    {
        "name": "Bow International",
        "url": "https://www.bow-international.com/feed/",
        "tags": ["europa", "internasjonalt", "nyheter", "utstyr"],
    },
    {
        "name": "Archery 360",
        "url": "https://archery360.com/feed/",
        "tags": ["nord-amerika", "internasjonalt", "nyheter", "utstyr"],
    },
    {
        "name": "Archery Historian",
        "url": "https://archeryhistorian.com/feed/",
        "tags": ["internasjonalt", "historie", "tradisjonell"],
    },
]

YOUTUBE_CHANNELS = [
    {
        "name": "World Archery",
        "channel_id": "UCb467UvO4jRgKxWX1oqtkzA",
        "tags": ["konkurranse", "world-archery", "video"],
    },
    {
        "name": "Jake Kaminski",
        "channel_id": "UCYMJYC6hEKaaTXjzK4Y521g",
        "tags": ["teknikk", "recurve", "barebow", "tuning"],
    },
    {
        "name": "NUSensei",
        "channel_id": "UC4IL0laJkpzH9JHmxNqjjMg",
        "tags": ["teknikk", "utstyr", "guide"],
    },
    {
        "name": "Lancaster Archery Supply",
        "channel_id": "UCLodeISZGq7rmkz83PdsCBw",
        "tags": ["utstyr", "tester", "produktnytt"],
    },
]

ATOM_NS = {
    "atom": "http://www.w3.org/2005/Atom",
    "yt": "http://www.youtube.com/xml/schemas/2015",
    "media": "http://search.yahoo.com/mrss/",
}

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "nb-NO,nb;q=0.9,no;q=0.8,en;q=0.7",
}
OUTPUT_DIR = Path(__file__).resolve().parent.parent / "data"


# --- Hjelpefunksjoner ---
def clean_text(val: Any) -> str:
    return str(val).strip() if val is not None else ""


def strip_html(raw: str, max_len: int = 280) -> str:
    """Fjerner HTML-tagger fra utdrag og korter ned til ren tekst."""
    if not raw:
        return ""
    no_tags = re.sub(r"<[^>]+>", " ", raw)
    cleaned = " ".join(html.unescape(no_tags).split())
    if len(cleaned) > max_len:
        return cleaned[: max_len - 1].rstrip() + "…"
    return cleaned


def parse_ical_date(prop: Any) -> tuple[date | None, str | None]:
    if prop is None:
        return None, None
    val = prop.dt
    if isinstance(val, datetime):
        return val.date(), val.isoformat()
    if isinstance(val, date):
        return val, val.isoformat()
    return None, str(val)


def parse_feed_date(entry: Any) -> str | None:
    """Konverterer RSS/Atom-dato til standardisert UTC ISO-8601."""
    parsed = entry.get("published_parsed") or entry.get("updated_parsed")
    if parsed:
        dt = datetime.fromtimestamp(calendar.timegm(parsed), tz=timezone.utc)
        return dt.isoformat()
    return None


def load_json_list(filename: str) -> list[dict[str, Any]]:
    """Leser eksisterende JSON-liste fra data/. Returnerer tom liste hvis filen mangler."""
    path = OUTPUT_DIR / filename
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            return raw
        # Håndterer overgang fra tidligere format der WA-data lå under {"items": [...]}
        if isinstance(raw, dict) and isinstance(raw.get("items"), list):
            return raw["items"]
        print(f"  [Advarsel] {filename} inneholder ikke en liste – starter med tom liste.")
        return []
    except (json.JSONDecodeError, OSError) as exc:
        print(f"  [Advarsel] Kunne ikke lese {filename}: {exc}")
        return []


def save_json(filename: str, payload: Any) -> Path:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUTPUT_DIR / filename
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return path


def merge_single_record(
    existing: dict[str, Any],
    incoming: dict[str, Any],
) -> dict[str, Any]:
    """
    Oppdaterer en eksisterende oppføring med nye verdier uten å slette
    eksisterende metadata, egendefinerte felter eller tidligere lagrede tags.
    """
    merged = dict(existing)

    for key, new_val in incoming.items():
        if key == "tags":
            old_tags = existing.get("tags") or []
            merged["tags"] = sorted(set(old_tags) | set(new_val or []))
        elif new_val not in (None, "", []):
            merged[key] = new_val
        elif key not in merged:
            merged[key] = new_val

    return merged


def merge_records(
    existing: list[dict[str, Any]],
    incoming: list[dict[str, Any]],
    key_fn: Callable[[dict[str, Any]], str],
    sort_key: Callable[[dict[str, Any]], str],
    reverse: bool = True,
) -> tuple[list[dict[str, Any]], int, int]:
    """
    Fletter nye oppføringer inn i eksisterende historikk basert på unik nøkkel.
    Returnerer (sortert_liste, antall_nye, antall_oppdaterte).
    """
    index: dict[str, dict[str, Any]] = {}

    for item in existing:
        k = key_fn(item)
        if k:
            index[k] = item

    added = 0
    updated = 0

    for item in incoming:
        k = key_fn(item)
        if not k:
            continue
        if k not in index:
            index[k] = item
            added += 1
        else:
            merged = merge_single_record(index[k], item)
            if merged != index[k]:
                index[k] = merged
                updated += 1

    # Sekundær sortering på nøkkel gir deterministisk rekkefølge og rene Git-diffs
    result = sorted(
        index.values(),
        key=lambda rec: (sort_key(rec) or "", key_fn(rec)),
        reverse=reverse,
    )
    return result, added, updated


# --- 1. NBF Terminliste (iCal) ---
def fetch_nbf_calendar(upcoming_only: bool = False) -> list[dict[str, Any]]:
    """Henter alle stevner fra NBF sin iCal-feed (standard: inkludert historiske i feeden)."""
    resp = requests.get(NBF_ICAL_URL, headers=HEADERS, timeout=20)
    resp.raise_for_status()

    cal = Calendar.from_ical(resp.content)
    today = date.today()
    events: list[dict[str, Any]] = []

    for component in cal.walk("VEVENT"):
        start_date, start_iso = parse_ical_date(component.get("DTSTART"))
        _, end_iso = parse_ical_date(component.get("DTEND"))

        if upcoming_only and start_date and start_date < today:
            continue

        title = clean_text(component.get("SUMMARY"))
        uid = clean_text(component.get("UID")) or f"nbf:{start_iso}:{title}"

        events.append(
            {
                "uid": uid,
                "title": title,
                "start": start_iso,
                "end": end_iso,
                "location": clean_text(component.get("LOCATION")),
                "description": clean_text(component.get("DESCRIPTION")),
                "url": clean_text(component.get("URL")),
                "source": "NBF",
            }
        )

    return events


# --- 2. World Archery API (JSON) ---
def fetch_wa_competitions(rbp: int = 25, page: int = 0) -> list[dict[str, Any]]:
    query = {
        "v": 4,
        "content": "COMPETITIONS",
        "RBP": rbp,
        "Page": page,
    }
    resp = requests.get(WA_API_BASE, params=query, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    payload = resp.json()
    if isinstance(payload, list):
        items = payload
    else:
        items = payload.get("items", [])
    return items if isinstance(items, list) else []


def wa_comp_key(comp: dict[str, Any]) -> str:
    for field in ("ID", "Id", "id", "CompId"):
        if comp.get(field) is not None:
            return f"wa:{comp[field]}"
    name = comp.get("Name") or comp.get("Title") or ""
    start = comp.get("DFrom") or comp.get("StartDate") or ""
    return f"wa:{start}:{name}" if (name or start) else ""


def wa_comp_sort_key(comp: dict[str, Any]) -> str:
    return clean_text(comp.get("DFrom") or comp.get("StartDate") or "")

BLOCKED_MEDIA_SOURCES = (
    "frvr",
    "poki",
    "crazygames",
    "crazy games",
    "miniclip",
    "silvergames",
    "armorgames",
    "lagged",
    "gamepix",
    "gameflare",
    "playhop",
    "y8.com",
    "1001spill",
    "123spill",
    "itch.io",
    "google play",
    "app store",
)

BLOCKED_MEDIA_RE = re.compile(
    r"\bfrvr\b"
    r"|\bpoki\b"
    r"|\bcrazygames\b"
    r"|\bminiclip\b"
    r"|\barchero\b"
    r"|\bbowmasters\b"
    r"|\bfillefysikk\b"
    r"|\bapk\b"
    r"|\bspill(?:e)?\s+gratis\b"
    r"|\bbueskyting\s+gratis\b"
    r"|\b(?:mobil|nett|data|pc-|browser-|mobile-|video-)spill\b"
    r"|\bgratis\s+(?:online\s*)?(?:nett|mobil|data|pc-)?spill\b"
    r"|\b(?:browser|mobile|video|online)\s+games?\b"
    r"|\barchery\s+games?\b"
    r"|\bplay\s+(?:for\s+)?free\b"
    r"|\bplay\s+online\b"
    r"|\bfree\s+online\s+game\b"
    r"|play\.google\.com/store/apps"
    r"|apps\.apple\.com/"
    r"|store\.steampowered\.com/app/",
    re.IGNORECASE,
)


def is_blocked_media_item(item: dict[str, Any]) -> bool:
    """Luker ut mobilspill, nettleserspill og nedlastingssider."""
    source = str(item.get("source") or "").lower()
    if any(blocked in source for blocked in BLOCKED_MEDIA_SOURCES):
        return True
    haystack = " ".join(
        str(item.get(field) or "")
        for field in ("source", "title", "summary", "description", "url", "link")
    )
    return bool(BLOCKED_MEDIA_RE.search(haystack))
# --- 3. RSS-artikler ---
def extract_rss_thumbnail(entry: Any) -> str | None:
    for key in ("media_thumbnail", "media_content"):
        items = entry.get(key) or []
        if items and isinstance(items[0], dict) and items[0].get("url"):
            return clean_text(items[0]["url"])
    for enc in entry.get("enclosures") or []:
        if str(enc.get("type", "")).startswith("image/") and enc.get("href"):
            return clean_text(enc["href"])
    return None


def fetch_rss_articles(
    feeds: list[dict[str, Any]],
    limit_per_feed: int = 15,
) -> list[dict[str, Any]]:
    articles: list[dict[str, Any]] = []

    for feed_cfg in feeds:
        name = feed_cfg["name"]
        url = feed_cfg["url"]
        is_gnews = bool(feed_cfg.get("is_google_news"))
        try:
            resp = requests.get(url, headers=HEADERS, timeout=20)
            resp.raise_for_status()
            parsed = feedparser.parse(resp.content)

            for entry in parsed.entries[:limit_per_feed]:
                entry_tags = [
                    t.get("term", "").strip().lower()
                    for t in entry.get("tags", [])
                    if t.get("term")
                ]
                combined_tags = sorted(set(feed_cfg.get("tags", []) + entry_tags))
                item_url = clean_text(entry.get("link"))
                title = clean_text(entry.get("title"))
                source_name = name
                summary = strip_html(entry.get("summary", ""))
                thumb = extract_rss_thumbnail(entry)

                if is_gnews:
                    src_obj = entry.get("source")
                    pub = clean_text(src_obj.get("title")) if isinstance(src_obj, dict) else ""
                    if pub:
                        source_name = pub
                        suffix = f" - {pub}"
                        if title.endswith(suffix):
                            title = title[: -len(suffix)].strip()
                    summary = ""
                    thumb = None

                if not title or not item_url:
                    continue

                articles.append(
                    {
                        "id": clean_text(entry.get("id")) or item_url,
                        "type": "article",
                        "source": source_name,
                        "title": title,
                        "url": item_url,
                        "published": parse_feed_date(entry),
                        "summary": summary,
                        "thumbnail": thumb,
                        "tags": combined_tags,
                    }
                )
        except requests.RequestException as exc:
            print(f"  [Advarsel] Klarte ikke hente RSS fra {name}: {exc}")

    return articles


def load_nbf_news_for_media() -> list[dict[str, Any]]:
    """Leser nbf_news.json og gjør sakene klare for samlet media_feed.json."""
    converted: list[dict[str, Any]] = []
    for item in load_json_list("nbf_news.json"):
        if not isinstance(item, dict) or not item.get("title"):
            continue
        pub = clean_text(item.get("published_at") or item.get("published"))
        if len(pub) == 10:
            pub = f"{pub}T12:00:00+00:00"
        tags = sorted(set((item.get("tags") or []) + ["norge", "nbf", "nyheter"]))
        converted.append(
            {
                "id": clean_text(item.get("id") or item.get("url")),
                "type": "article",
                "source": clean_text(item.get("source")) or "NBF Nyheter",
                "title": clean_text(item.get("title")),
                "url": clean_text(item.get("url")),
                "published": pub,
                "summary": clean_text(item.get("summary")),
                "thumbnail": item.get("thumbnail") or None,
                "tags": tags,
            }
        )
    return converted


# --- 4. YouTube-videoer (Atom XML) ---
def fetch_youtube_videos(
    channels: list[dict[str, Any]],
    limit_per_channel: int = 15,
) -> list[dict[str, Any]]:
    """
    Henter videoer fra YouTube Atom XML.
    Visningstall (views) er utelatt med vilje for å unngå daglig støy i Git-historikken.
    """
    videos: list[dict[str, Any]] = []

    for ch in channels:
        name = ch["name"]
        feed_url = YT_ATOM_TEMPLATE.format(channel_id=ch["channel_id"])
        try:
            resp = requests.get(feed_url, headers=HEADERS, timeout=20)
            resp.raise_for_status()
            root = ET.fromstring(resp.content)

            entries = root.findall("atom:entry", ATOM_NS)
            for entry in entries[:limit_per_channel]:
                video_id = entry.findtext("yt:videoId", default="", namespaces=ATOM_NS)
                title = entry.findtext("atom:title", default="", namespaces=ATOM_NS)
                published = entry.findtext(
                    "atom:published", default="", namespaces=ATOM_NS
                )

                link_el = entry.find("atom:link[@rel='alternate']", ATOM_NS)
                url = (
                    link_el.attrib.get("href", "")
                    if link_el is not None
                    else f"https://www.youtube.com/watch?v={video_id}"
                )

                media_group = entry.find("media:group", ATOM_NS)
                thumb_url = None
                description = ""

                if media_group is not None:
                    thumb_el = media_group.find("media:thumbnail", ATOM_NS)
                    if thumb_el is not None:
                        thumb_url = thumb_el.attrib.get("url")

                    description = strip_html(
                        media_group.findtext(
                            "media:description", default="", namespaces=ATOM_NS
                        )
                    )

                videos.append(
                    {
                        "id": f"yt:{video_id}",
                        "type": "video",
                        "source": name,
                        "title": clean_text(title),
                        "url": url,
                        "published": published or None,
                        "summary": description,
                        "thumbnail": thumb_url,
                        "tags": sorted(set(ch.get("tags", []))),
                    }
                )
        except (requests.RequestException, ET.ParseError) as exc:
            print(f"  [Advarsel] Klarte ikke hente YouTube-feed for {name}: {exc}")

    return videos

def _parse_se_coord(raw: str | None) -> float | None:
    text = clean_text(raw).replace(",", ".")
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _valid_se_coords(lat: float | None, lon: float | None) -> bool:
    return (
        lat is not None
        and lon is not None
        and 54.8 <= lat <= 69.5
        and 10.5 <= lon <= 24.5
    )


def fetch_se_calendar(page_size: int = 100, max_pages: int = 10) -> list[dict[str, Any]]:
    """Henter kommende svenske konkurranser fra resultat.bagskytte.se/UpcomingEvents."""
    headers = {"User-Agent": "ArcheryHubBot/0.6 (+https://github.com/Sparrograph/archery-hub)"}
    events: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for page in range(1, max_pages + 1):
        resp = requests.get(
            SE_EVENTS_URL,
            params={"Page": page, "PageSize": page_size},
            headers=headers,
            timeout=20,
        )
        resp.raise_for_status()

        soup = BeautifulSoup(resp.text, "html.parser")
        rows = soup.select("div.list-row.event-row")
        if not rows:
            break

        new_on_page = 0
        for row in rows:
            ev_id = clean_text(row.get("data-event-id"))
            if not ev_id or ev_id in seen_ids:
                continue
            seen_ids.add(ev_id)
            new_on_page += 1

            link = row.select_one("strong a[href]")
            if not link:
                continue
            title = clean_text(link.get_text(" ", strip=True))
            href = clean_text(link.get("href")).split("?", 1)[0]
            if href.startswith("/"):
                href = f"https://resultat.bagskytte.se{href}"

            # Linje: "Tävling · Stockamöllans Idrottsförening"
            meta_el = row.select_one("div.small.muted")
            meta_text = clean_text(meta_el.get_text(" ", strip=True)) if meta_el else ""
            meta_parts = [clean_text(p) for p in meta_text.split("·") if clean_text(p)]
            event_type = meta_parts[0] if meta_parts else ""
            organizer = meta_parts[1] if len(meta_parts) > 1 else ""

            # Ta bare med faktiske stevner (hopp over møter/utdanning)
            if event_type and "tävling" not in event_type.lower():
                continue

            # Linje: "2027-01-02 · Bäckaledsvägen 22" (ev. datointervall)
            date_el = row.select_one("div.tiny.faint.num")
            date_line = clean_text(date_el.get_text(" ", strip=True)) if date_el else ""
            found_dates = re.findall(r"\b(\d{4}-\d{2}-\d{2})\b", date_line)
            start_str = found_dates[0] if found_dates else clean_text(row.get("data-date"))
            if not start_str:
                continue
            end_str = (
                found_dates[1]
                if len(found_dates) >= 2 and found_dates[1] > start_str
                else None
            )

            location_parts = [
                clean_text(p)
                for p in date_line.split("·")
                if clean_text(p) and not re.search(r"\b\d{4}-\d{2}-\d{2}\b", p)
            ]
            location = ", ".join(location_parts)

            badges = [
                clean_text(b.get_text(" ", strip=True))
                for b in row.select("span.badge")
                if clean_text(b.get_text(" ", strip=True))
            ]

            desc_lines: list[str] = []
            if organizer:
                desc_lines.append(f"Arrangør: {organizer}")
            if event_type:
                desc_lines.append(f"Type: {event_type}")
            if badges:
                desc_lines.append(f"Info: {' · '.join(badges)}")
            if location:
                desc_lines.append(f"Sted: {location}")

            lat = _parse_se_coord(row.get("data-lat"))
            lon = _parse_se_coord(row.get("data-lng"))
            has_coords = _valid_se_coords(lat, lon)

            events.append(
                {
                    "uid": f"se-{ev_id}@resultat.bagskytte.se",
                    "title": f"{title} - {organizer}" if organizer and organizer.lower() not in title.lower() else title,
                    "start": start_str,
                    "end": end_str,
                    "location": location,
                    "description": "\n".join(desc_lines),
                    "url": href,
                    "source": "Svenska Bågskytteförbundet",
                    "country": "SE",
                    "organizer": organizer,
                    "lat": round(lat, 6) if has_coords and lat is not None else None,
                    "lon": round(lon, 6) if has_coords and lon is not None else None,
                    "geo_source": "bagskytte" if has_coords else None,
                }
            )

        if new_on_page == 0:
            break

    return events


def fetch_dk_calendar(per_page: int = 50, max_pages: int = 10) -> list[dict[str, Any]]:
    """Henter kommende danske stevner fra Bueskydning Danmark (Tribe REST API)."""
    headers = {"User-Agent": "ArcheryHubBot/0.6 (+https://github.com/Sparrograph/archery-hub)"}
    events: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for page in range(1, max_pages + 1):
        resp = requests.get(
            DK_EVENTS_API_URL,
            params={
                "per_page": per_page,
                "categories": "alle-staevner",
                "page": page,
            },
            headers=headers,
            timeout=20,
        )
        resp.raise_for_status()
        payload = resp.json()
        items = payload.get("events") or []
        if not items:
            break

        for ev in items:
            ev_id = str(ev.get("id") or "").strip()
            if not ev_id or ev_id in seen_ids:
                continue
            seen_ids.add(ev_id)

            title = clean_text(html.unescape(str(ev.get("title") or "")))
            start_raw = clean_text(ev.get("start_date"))
            end_raw = clean_text(ev.get("end_date"))
            start_str = start_raw[:10] if len(start_raw) >= 10 else ""
            end_date = end_raw[:10] if len(end_raw) >= 10 else ""
            if not title or not start_str:
                continue
            end_str = end_date if end_date and end_date > start_str else None

            venue = ev.get("venue") if isinstance(ev.get("venue"), dict) else {}
            venue_name = clean_text(html.unescape(str(venue.get("venue") or "")))
            address = clean_text(html.unescape(str(venue.get("address") or "")))
            zip_code = clean_text(str(venue.get("zip") or ""))
            city = clean_text(html.unescape(str(venue.get("city") or "")))
            zip_city = clean_text(f"{zip_code} {city}")
            location = ", ".join(p for p in [address, zip_city] if p) or venue_name

            organizers = [
                clean_text(html.unescape(str(o.get("organizer") or "")))
                for o in (ev.get("organizer") or [])
                if isinstance(o, dict) and clean_text(o.get("organizer"))
            ]
            organizer = ", ".join(organizers)

            cats = [
                c for c in (ev.get("categories") or []) if isinstance(c, dict)
            ]
            cat_slugs = {clean_text(c.get("slug")).lower() for c in cats}
            cat_names = [
                clean_text(html.unescape(str(c.get("name") or "")))
                for c in cats
                if clean_text(c.get("name")) and clean_text(c.get("slug")).lower() != "alle-staevner"
            ]
            # Unngå at "udendoersstaevne" overstyrer tydelig innendørstittel
            if "indendørs" in title.lower():
                cat_names = [n for n in cat_names if "udendørs" not in n.lower()]

            desc_lines: list[str] = []
            if organizer:
                desc_lines.append(f"Arrangør: {organizer}")
            if venue_name:
                desc_lines.append(f"Sted: {venue_name}")
            if location and location != venue_name:
                desc_lines.append(f"Adresse: {location}")
            if cat_names:
                desc_lines.append(f"Kategorier: {', '.join(cat_names)}")

            events.append(
                {
                    "uid": f"dk-{ev_id}@bueskydningdanmark.dk",
                    "title": title,
                    "start": start_str,
                    "end": end_str,
                    "location": location,
                    "description": "\n".join(desc_lines),
                    "url": clean_text(ev.get("url")),
                    "source": "Bueskydning Danmark",
                    "country": "DK",
                    "organizer": organizer,
                    "dk_categories": sorted(cat_slugs),
                    "lat": None,
                    "lon": None,
                    "geo_source": None,
                }
            )

        total_pages = int(payload.get("total_pages") or 1)
        if page >= total_pages:
            break

    return events


def preserve_existing_geo(
    existing: list[dict[str, Any]],
    merged: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    geo_by_uid = {
        clean_text(e.get("uid")): e
        for e in existing
        if e.get("lat") is not None and e.get("lon") is not None
    }
    for item in merged:
        if item.get("lat") is not None and item.get("lon") is not None:
            continue
        prev = geo_by_uid.get(clean_text(item.get("uid")))
        if prev:
            item["lat"] = prev["lat"]
            item["lon"] = prev["lon"]
            item["geo_source"] = prev.get("geo_source") or "cache"
    return merged
def main() -> None:
    # 1. NBF terminliste (arkiverer både historiske og fremtidige stevner)
    # 1b. Nordiske stevner (Sverige + Danmark)
    print("\n=== 1b. Nordiske stevner (Sverige & Danmark) ===")
    existing_nordic = load_json_list("nordic_calendar.json")
    incoming_nordic: list[dict[str, Any]] = []
    try:
        se_events = fetch_se_calendar()
        print(f"  Sverige (SBF): {len(se_events)} stevner")
        incoming_nordic.extend(se_events)
    except requests.RequestException as exc:
        print(f"  Feil mot svensk terminliste (beholder eksisterende): {exc}")
    try:
        dk_events = fetch_dk_calendar()
        print(f"  Danmark (BDK): {len(dk_events)} stevner")
        incoming_nordic.extend(dk_events)
    except (requests.RequestException, ValueError) as exc:
        print(f"  Feil mot dansk terminliste (beholder eksisterende): {exc}")

    if incoming_nordic:
        merged_nordic, added_no, upd_no = merge_records(
            existing_nordic,
            incoming_nordic,
            key_fn=lambda e: clean_text(e.get("uid")),
            sort_key=lambda e: clean_text(e.get("start")),
            reverse=False,
        )
        merged_nordic = preserve_existing_geo(existing_nordic, merged_nordic)
        save_json("nordic_calendar.json", merged_nordic)
        print(
            f"Totalt i nordic_calendar.json: {len(merged_nordic)} stevner "
            f"(+{added_no} nye, ~{upd_no} oppdaterte)"
        )
    else:
        print("  Ingen nye nordiske stevner hentet – beholder eksisterende fil.")
        
    # 2. World Archery stevner
    print("\n=== 2. World Archery API (COMPETITIONS -> historisk arkiv) ===")
    try:
        existing_wa = load_json_list("wa_competitions.json")
        incoming_wa = fetch_wa_competitions(rbp=25, page=0)
        merged_wa, added, updated = merge_records(
            existing_wa,
            incoming_wa,
            key_fn=wa_comp_key,
            sort_key=wa_comp_sort_key,
            reverse=True,
        )
        save_json("wa_competitions.json", merged_wa)
        print(
            f"Totalt: {len(merged_wa)} WA-stevner (+{added} nye, ~{updated} oppdaterte)"
        )
    except (requests.RequestException, ValueError) as exc:
        print(f"Feil mot WA API (beholder eksisterende arkiv): {exc}")

    # 3. RSS-artikler
    print("\n=== 3. RSS-artikler ===")
    existing_articles = [
        x for x in load_json_list("rss_articles.json") if not is_blocked_media_item(x)
    ]
    incoming_articles = [
        x
        for x in fetch_rss_articles(RSS_FEEDS, limit_per_feed=15)
        if not is_blocked_media_item(x)
    ]
    merged_articles, added_art, upd_art = merge_records(
        existing_articles,
        incoming_articles,
        key_fn=lambda a: clean_text(a.get("id") or a.get("url")),
        sort_key=lambda a: clean_text(a.get("published")),
        reverse=True,
    )
    save_json("rss_articles.json", merged_articles)
    print(
        f"Totalt: {len(merged_articles)} artikler (+{added_art} nye, ~{upd_art} oppdaterte)"
    )

    # 4. YouTube-videoer
    print("\n=== 4. YouTube-videoer (Atom XML) ===")
    existing_videos = load_json_list("youtube_videos.json")
    incoming_videos = fetch_youtube_videos(YOUTUBE_CHANNELS, limit_per_channel=15)
    merged_videos, added_vid, upd_vid = merge_records(
        existing_videos,
        incoming_videos,
        key_fn=lambda v: clean_text(v.get("id") or v.get("url")),
        sort_key=lambda v: clean_text(v.get("published")),
        reverse=True,
    )
    save_json("youtube_videos.json", merged_videos)
    print(
        f"Totalt: {len(merged_videos)} videoer (+{added_vid} nye, ~{upd_vid} oppdaterte)"
    )

    # 5. Samlet media-arkiv (slår sammen eksisterende media_feed + ferskt flettede kilder)
    print("\n=== 5. Samlet nyhets- og videoarkiv ===")
    existing_media = [
        x for x in load_json_list("media_feed.json") if not is_blocked_media_item(x)
    ]
    merged_media, added_all, upd_all = merge_records(
        existing_media,
        merged_articles + merged_videos,
        key_fn=lambda m: clean_text(m.get("id") or m.get("url")),
        sort_key=lambda m: clean_text(m.get("published")),
        reverse=True,
    )
    save_json("media_feed.json", merged_media)
    print(
        f"Totalt i media_feed.json: {len(merged_media)} saker "
        f"(+{added_all} nye, ~{upd_all} oppdaterte)"
    )


if __name__ == "__main__":
    main()