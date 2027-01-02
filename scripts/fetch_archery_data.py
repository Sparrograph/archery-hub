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

# --- Konfigurasjon ---
NBF_ICAL_URL = "https://resultat.bueskyting.no/Event/Calendar"
WA_API_BASE = "https://api.worldarchery.org/"
YT_ATOM_TEMPLATE = "https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"

RSS_FEEDS = [
    {
        "name": "Norsk presse",
       "url": "https://news.google.com/rss/search?q=(bueskyting+OR+bueskytter+OR+bueskyttere)+-site:frvr.com+-site:poki.com+-site:crazygames.com+-site:miniclip.com+-frvr+when:90d&hl=no&gl=NO&ceid=NO:no",
        "tags": ["norge", "nyheter"],
        "is_google_news": True,
    },
    {
        "name": "Bueskydning Danmark",
        "url": "https://bueskydningdanmark.dk/feed/",
        "tags": ["norden", "nyheter", "internasjonalt"],
    },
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


def main() -> None:
    # 1. NBF terminliste (arkiverer både historiske og fremtidige stevner)
    print("=== 1. NBF-terminliste (iCal -> historisk arkiv) ===")
    try:
        existing_nbf = load_json_list("nbf_calendar.json")
        incoming_nbf = fetch_nbf_calendar(upcoming_only=False)
        merged_nbf, added, updated = merge_records(
            existing_nbf,
            incoming_nbf,
            key_fn=lambda e: clean_text(e.get("uid")),
            sort_key=lambda e: clean_text(e.get("start")),
            reverse=False,  # Kronologisk eldste -> nyeste / fremtidige
        )
        save_json("nbf_calendar.json", merged_nbf)
        print(
            f"Totalt: {len(merged_nbf)} stevner (+{added} nye, ~{updated} oppdaterte)"
        )
    except requests.RequestException as exc:
        print(f"Feil mot NBF iCal (beholder eksisterende arkiv): {exc}")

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