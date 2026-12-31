from __future__ import annotations

import argparse
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urljoin, urlparse

import requests
from bs4 import BeautifulSoup

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"

NBF_ARCHIVE_URL = "https://www.bueskyting.no/home/archive"
NBF_RECORDS_URL = "https://rekord.bueskyting.no/"
USER_AGENT = "ArcheryHubBot/0.5 (+https://github.com/Sparrograph/archery-hub)"

MONTHS_NO = {
    "jan": 1, "januar": 1,
    "feb": 2, "februar": 2,
    "mar": 3, "mars": 3,
    "apr": 4, "april": 4,
    "mai": 5,
    "jun": 6, "juni": 6,
    "jul": 7, "juli": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "okt": 10, "oktober": 10,
    "nov": 11, "november": 11,
    "des": 12, "desember": 12,
}

DIVISION_LABELS = {
    "recurve": "Recurve",
    "compound": "Compound",
    "barebow": "Barebow",
    "instinktiv": "Instinktiv",
    "tradisjonell": "Tradisjonell",
    "langbue": "Langbue",
}

LEGACY_BROKEN_PREFIXES = (
    "nbf-news:next/blog/click",
    "nbf-news:next/gallery/",
    "nbf-news:next/events/",
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9æøå]+", "-", text.lower()).strip("-")
    return cleaned or "ukjent"


def parse_no_date(text: str | None) -> str | None:
    if not text:
        return None

    m = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", text)
    if m:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"

    m = re.search(r"\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b", text)
    if m:
        day, month, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= month <= 12 and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}-{day:02d}"

    m = re.search(r"\b(\d{1,2})\.?\s+([a-zæøå]+)\.?\s+(\d{4})\b", text.lower())
    if m:
        day = int(m.group(1))
        month = MONTHS_NO.get(m.group(2).rstrip("."))
        year = int(m.group(3))
        if month and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}-{day:02d}"

    return None


def load_json_store(path: Path) -> tuple[list[dict[str, Any]], bool]:
    """Returnerer (items, is_dict_wrapper)."""
    if not path.exists():
        return [], True
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return [], True
    if isinstance(raw, list):
        return raw, False
    if isinstance(raw, dict) and isinstance(raw.get("items"), list):
        return raw["items"], True
    return [], True


def save_json_store(
    path: Path,
    items: list[dict[str, Any]],
    is_dict_wrapper: bool,
    source_name: str,
) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if is_dict_wrapper:
        payload: Any = {
            "updated_at": utc_now_iso(),
            "source": source_name,
            "count": len(items),
            "items": items,
        }
    else:
        payload = items
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def build_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(
        {
            "User-Agent": USER_AGENT,
            "Accept-Language": "nb-NO,nb;q=0.9,no;q=0.8,en;q=0.6",
        }
    )
    return session


# ---------------------------------------------------------------------------
# 1. NBF-nyheter (bueskyting.no/home/archive)
# ---------------------------------------------------------------------------

def resolve_nbf_news_link(href: str) -> tuple[str | None, str | None]:
    """Pakk ut unik ID og ren artikkel-URL fra NBFs /next/blog/-lenker."""
    full_url = urljoin(NBF_ARCHIVE_URL, href)
    parsed = urlparse(full_url)
    path = parsed.path

    if "/next/blog/click" in path:
        qs = parse_qs(parsed.query)
        target = qs.get("url", [""])[0]
        if target:
            decoded = unquote(target)
            if "%2F" in decoded or "%2f" in decoded:
                decoded = unquote(decoded)
            canonical_url = urljoin("https://www.bueskyting.no", decoded)
        else:
            canonical_url = full_url

        post_match = re.search(r"/next/blog/post/(\d+)", canonical_url)
        if post_match:
            return f"nbf-news:post-{post_match.group(1)}", canonical_url

        click_id = qs.get("id", [""])[0]
        if click_id:
            return f"nbf-news:click-{click_id}", canonical_url
        return None, None

    post_match = re.search(r"/next/blog/post/(\d+)", path)
    if post_match:
        clean_url = f"https://www.bueskyting.no{path}"
        return f"nbf-news:post-{post_match.group(1)}", clean_url

    return None, None


def extract_nearby_date(anchor: Any) -> str | None:
    node = anchor
    for _ in range(4):
        if node is None:
            break
        text = node.get_text(" ", strip=True)
        if len(text) < 400:
            found = parse_no_date(text)
            if found:
                return found
        node = node.parent
    return None


def scrape_nbf_news(session: requests.Session, inspect: bool = False) -> list[dict[str, Any]]:
    resp = session.get(NBF_ARCHIVE_URL, timeout=20)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")

    media_items = soup.select("ul.media-list li.media")
    if inspect:
        title = soup.title.get_text(" ", strip=True) if soup.title else ""
        print("  [Diagnose: bueskyting.no/home/archive]")
        print(f"  Sidetittel: {title}")
        print(f"  Antall li.media: {len(media_items)}")

    now = utc_now_iso()
    seen: dict[str, dict[str, Any]] = {}

    for li in media_items:
        item_id = None
        canonical_url = None
        for a in li.find_all("a", href=True):
            item_id, canonical_url = resolve_nbf_news_link(a["href"])
            if item_id and canonical_url:
                break
        if not item_id or not canonical_url:
            continue

        heading = li.select_one(".media-heading, h4, h3, h2")
        img = li.find("img")
        title = heading.get_text(" ", strip=True) if heading else ""
        if not title and img:
            title = (img.get("alt") or "").strip()
        if not title or len(title) < 4:
            continue

        # Utdrag fra første tekst-avsnitt i kortet
        summary = ""
        body = li.select_one(".media-body")
        if body:
            for p in body.find_all("p"):
                txt = re.sub(r"\s+", " ", p.get_text(" ", strip=True)).strip()
                if len(txt) > 25 and txt.lower() not in {"les mer", "les mer »"}:
                    summary = txt[:279].rstrip() + "…" if len(txt) > 280 else txt
                    break

        # Bilde
        thumbnail = None
        if img:
            thumb = img.get("src") or img.get("data-original-image") or ""
            if thumb.startswith("http"):
                thumbnail = thumb

        # Dato: først fra tekst i kortet, ellers fra bildestien (/YYYY/MM/DD/)
        published = parse_no_date(li.get_text(" ", strip=True))
        if not published and img:
            img_url = img.get("data-original-image") or img.get("src") or ""
            m_date = re.search(r"/(20\d{2})/(\d{1,2})/(\d{1,2})/", img_url)
            if m_date:
                y, mo, d = int(m_date.group(1)), int(m_date.group(2)), int(m_date.group(3))
                if 1 <= mo <= 12 and 1 <= d <= 31:
                    published = f"{y:04d}-{mo:02d}-{d:02d}"

        seen[item_id] = {
            "id": item_id,
            "source": "NBF Nyheter",
            "source_type": "nbf_news",
            "title": title,
            "url": canonical_url,
            "published_at": published or "",
            "summary": summary,
            "thumbnail": thumbnail,
            "tags": ["norge", "nbf", "nyheter"],
            "first_seen_at": now,
            "last_seen_at": now,
        }

    return list(seen.values())


def merge_news_items(
    existing: list[dict[str, Any]],
    incoming: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int, int]:
    now = utc_now_iso()
    by_id: dict[str, dict[str, Any]] = {}

    for item in existing:
        item_id = item.get("id")
        if not item_id:
            continue
        if any(str(item_id).startswith(prefix) for prefix in LEGACY_BROKEN_PREFIXES):
            continue
        by_id[item_id] = item

    added = 0
    updated = 0

    for item in incoming:
        item_id = item["id"]
        if item_id not in by_id:
            by_id[item_id] = item
            added += 1
        else:
            prev = by_id[item_id]
            changed = False
            for key in ("title", "url", "source", "source_type"):
                if item.get(key) and prev.get(key) != item.get(key):
                    prev[key] = item[key]
                    changed = True
            if item.get("published_at") and prev.get("published_at") != item.get("published_at"):
                prev["published_at"] = item["published_at"]
                changed = True
            prev["last_seen_at"] = now
            if changed:
                updated += 1

    merged = sorted(
        by_id.values(),
        key=lambda x: (x.get("published_at") or "", x.get("id") or ""),
        reverse=True,
    )
    return merged, added, updated


# ---------------------------------------------------------------------------
# 2. Norske rekorder (rekord.bueskyting.no)
# ---------------------------------------------------------------------------

def split_archer_and_club(raw_holder: str) -> tuple[str, str]:
    """Del 'Navn, Klubb dd.mm.yyyy' eller 'Klubb v/ Navn1, Navn2 dd.mm.yyyy'."""
    cleaned = re.sub(r"\s*\b\d{1,2}\.\d{1,2}\.\d{4}\b\s*$", "", raw_holder).strip(" ,")
    if not cleaned:
        return "", ""

    # Lagrekord på formen "Sandefjord Bueskyttere v/ Navn1, Navn2, Navn3"
    m_team = re.match(r"^(.*?)\s+v/\s*(.+)$", cleaned, flags=re.IGNORECASE)
    if m_team:
        club = m_team.group(1).strip(" ,")
        members = m_team.group(2).strip(" ,")
        return f"Lag ({members})", club

    # Individuell rekord: "Navn, Klubb"
    if "," in cleaned:
        archer, club = cleaned.rsplit(",", 1)
        return archer.strip(), club.strip()

    return cleaned, ""


def scrape_nbf_records(session: requests.Session, inspect: bool = False) -> list[dict[str, Any]]:
    resp = session.get(NBF_RECORDS_URL, timeout=20)
    resp.raise_for_status()
    index_soup = BeautifulSoup(resp.text, "html.parser")

    # Finn alle unike /rekorder/<divisjon>/<runde_id>-sider fra forsiden
    round_pages: list[tuple[str, str, str, str]] = []
    seen_paths: set[str] = set()

    for a in index_soup.find_all("a", href=True):
        href = a["href"].strip()
        m = re.match(r"^/rekorder/([^/]+)/(\d+)/?$", href)
        if not m:
            continue
        norm_path = f"/rekorder/{m.group(1).lower()}/{m.group(2)}"
        if norm_path in seen_paths:
            continue
        seen_paths.add(norm_path)
        division_slug = m.group(1).lower()
        round_id = m.group(2)
        round_name = a.get_text(" ", strip=True) or f"Runde {round_id}"
        round_pages.append((division_slug, round_id, round_name, urljoin(NBF_RECORDS_URL, norm_path)))

    if inspect:
        print(f"  [Diagnose: rekord.bueskyting.no]")
        print(f"  Fant {len(round_pages)} rekord-undersider")

    now = utc_now_iso()
    records: list[dict[str, Any]] = []
    seen_record_ids: set[str] = set()

    for idx, (division_slug, round_id, round_name, page_url) in enumerate(round_pages, start=1):
        try:
            page_resp = session.get(page_url, timeout=20)
            page_resp.raise_for_status()
        except requests.RequestException as exc:
            print(f"  [Advarsel] Hoppet over {page_url}: {exc}")
            continue

        soup = BeautifulSoup(page_resp.text, "html.parser")
        division = DIVISION_LABELS.get(division_slug, division_slug.replace("-", " ").title())

        for table in soup.find_all("table"):
            heading_el = table.find_previous(["h1", "h2", "h3", "h4"])
            class_name = heading_el.get_text(" ", strip=True) if heading_el else "Ukjent klasse"

            for tr in table.find_all("tr"):
                cells = [c.get_text(" ", strip=True) for c in tr.find_all(["th", "td"])]
                if len(cells) < 4:
                    continue
                if cells[0].lower() == "distanse" and cells[1].lower().startswith("rekordholder"):
                    continue

                distance = cells[0]
                raw_holder = cells[1]
                score = cells[2]
                raw_date = cells[3]
                best_mark = cells[4] if len(cells) > 4 else ""

                if not raw_holder or not score:
                    continue

                record_date = parse_no_date(raw_date) or parse_no_date(raw_holder) or ""
                archer, club = split_archer_and_club(raw_holder)

                round_display = f"{round_name} ({distance})" if distance else round_name
                slot_key = f"{division_slug}:{slugify(class_name)}:{round_id}:{slugify(distance)}"
                rec_id = f"nbf-record:{slot_key}:{slugify(score)}:{record_date or 'nodate'}"

                if rec_id in seen_record_ids:
                    continue
                seen_record_ids.add(rec_id)

                records.append(
                    {
                        "id": rec_id,
                        "slot_key": slot_key,
                        "source": "NBF Rekorder",
                        "division": division,
                        "class_name": class_name,
                        "round": round_display,
                        "distance": distance,
                        "title": f"{division} / {class_name} – {round_display}",
                        "archer": archer,
                        "club": club,
                        "score": score,
                        "record_date": record_date,
                        "published_at": record_date,
                        "best_mark": best_mark,
                        "status": "active",
                        "url": page_url,
                        "tags": ["norge", "rekord", division_slug],
                        "first_seen_at": now,
                        "last_seen_at": now,
                    }
                )

        if idx < len(round_pages):
            time.sleep(0.1)

    return records


def merge_records_archive(
    existing: list[dict[str, Any]],
    incoming: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], int, int, int]:
    now = utc_now_iso()
    by_id: dict[str, dict[str, Any]] = {
        rec["id"]: rec for rec in existing if isinstance(rec, dict) and rec.get("id")
    }
    incoming_slots: dict[str, str] = {rec["slot_key"]: rec["id"] for rec in incoming}

    archived = 0
    for rec in by_id.values():
        slot = rec.get("slot_key")
        if (
            slot
            and slot in incoming_slots
            and incoming_slots[slot] != rec["id"]
            and rec.get("status") != "historical"
        ):
            rec["status"] = "historical"
            rec["superseded_at"] = now
            archived += 1

    added = 0
    updated = 0
    for rec in incoming:
        rec_id = rec["id"]
        if rec_id not in by_id:
            by_id[rec_id] = rec
            added += 1
        else:
            prev = by_id[rec_id]
            changed = False
            for key in ("division", "class_name", "round", "distance", "title", "archer", "club", "score", "record_date", "published_at", "best_mark", "url"):
                if rec.get(key) and prev.get(key) != rec.get(key):
                    prev[key] = rec[key]
                    changed = True
            if prev.get("status") != "active":
                prev["status"] = "active"
                changed = True
            prev["last_seen_at"] = now
            if changed:
                updated += 1

    merged = sorted(
        by_id.values(),
        key=lambda r: (
            r.get("status") == "historical",
            r.get("division") or "",
            r.get("class_name") or "",
            r.get("round") or "",
        ),
    )
    return merged, added, updated, archived


def main() -> None:
    parser = argparse.ArgumentParser(description="Skrap NBF-nyheter og norske rekorder.")
    parser.add_argument("--inspect", action="store_true", help="Vis diagnoseinfo under skraping.")
    args = parser.parse_args()

    session = build_session()

    print("=== 1. Skraper nyhetsarkiv (bueskyting.no/home/archive) ===")
    try:
        incoming_news = scrape_nbf_news(session, inspect=args.inspect)

        nbf_news_path = DATA_DIR / "nbf_news.json"
        existing_news, news_is_dict = load_json_store(nbf_news_path)
        merged_news, n_add, n_upd = merge_news_items(existing_news, incoming_news)
        save_json_store(nbf_news_path, merged_news, news_is_dict, "NBF Nyheter")
        print(f"nbf_news.json: {len(merged_news)} saker (+{n_add} nye, ~{n_upd} oppdaterte)")

        media_path = DATA_DIR / "media_feed.json"
        existing_media, media_is_dict = load_json_store(media_path)
        merged_media, m_add, m_upd = merge_news_items(existing_media, incoming_news)
        save_json_store(media_path, merged_media, media_is_dict, "Samlet nyhets- og videoarkiv")
        print(f"media_feed.json: {len(merged_media)} saker (+{m_add} nye, ~{m_upd} oppdaterte)")
    except Exception as exc:
        print(f"[Advarsel] Klarte ikke skrape NBF-nyheter: {exc}")

    print()
    print("=== 2. Skraper norske rekorder (rekord.bueskyting.no) ===")
    try:
        incoming_records = scrape_nbf_records(session, inspect=args.inspect)

        records_path = DATA_DIR / "nbf_records.json"
        existing_records, rec_is_dict = load_json_store(records_path)
        merged_records, r_add, r_upd, r_arch = merge_records_archive(existing_records, incoming_records)
        save_json_store(records_path, merged_records, rec_is_dict, "NBF Norske rekorder")
        print(
            f"nbf_records.json: {len(merged_records)} rekorder "
            f"(+{r_add} nye, ~{r_upd} oppdaterte, {r_arch} arkivert som slått)"
        )
    except Exception as exc:
        print(f"[Advarsel] Klarte ikke skrape norske rekorder: {exc}")


if __name__ == "__main__":
    main()