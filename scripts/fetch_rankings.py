#!/usr/bin/env python3
"""Henter offisiell ranking fra NBF (resultat.bueskyting.no) og World Archery (v4 API)."""

from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
NBF_OUT = DATA_DIR / "nbf_ranking.json"
WA_OUT = DATA_DIR / "wa_ranking.json"

NBF_BASE = "https://resultat.bueskyting.no"
WA_API_BASE = "https://api.worldarchery.org/"

HEADERS = {
    "User-Agent": "ArcheryHub/1.0 (+https://github.com/Sparrograph/archery-hub)"
}

# Hovedrunder som hentes fra NBF RankingWA
NBF_ROUNDS = [
    {"id": "18", "name": "18 m", "discipline": "inne"},
    {"id": "14", "name": "720-runde", "discipline": "skive"},
    {"id": "22", "name": "3D-stevne", "discipline": "3d"},
    {"id": "24", "name": "Felt oppmålt/uoppmålt", "discipline": "felt"},
    {"id": "32", "name": "Felt oppmålt", "discipline": "felt"},
    {"id": "33", "name": "Felt uoppmålt", "discipline": "felt"},
]

# Individuelle verdensranking-klasser hos World Archery
WA_CATEGORIES = [
    {"code": "RM", "label": "Recurve Herrer", "bow": "recurve", "gender": "herrer"},
    {"code": "RW", "label": "Recurve Damer", "bow": "recurve", "gender": "damer"},
    {"code": "CM", "label": "Compound Herrer", "bow": "compound", "gender": "herrer"},
    {"code": "CW", "label": "Compound Damer", "bow": "compound", "gender": "damer"},
]

BOW_RULES = [
    ("barebow", ("barebow", "bar bue", "barbue")),
    ("recurve", ("recurve",)),
    ("compound", ("compound",)),
    ("tradisjonell", ("tradisjonell", "langbue", "instinktiv", "historisk", "longbow")),
]


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clean_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def infer_bow_class(filter_name: str) -> str:
    low = filter_name.lower()
    for bow_key, patterns in BOW_RULES:
        if any(p in low for p in patterns):
            return bow_key
    return ""


def parse_nbf_filter_meta(filter_name: str) -> tuple[str, str, str]:
    """Returnerer (bow_class, gender, age) fra f.eks. 'Barebow Herrer 50+'."""
    bow = infer_bow_class(filter_name)
    low = filter_name.lower()

    gender = "annet"
    if re.search(r"\b(mix|mixed)\b", low):
        gender = "mixed"
    elif re.search(r"\b(damer|dame|jenter|jente|kvinner)\b", low):
        gender = "damer"
    elif re.search(r"\b(herrer|herre|gutter|gutt|menn)\b", low):
        gender = "herrer"

    age = re.sub(
        r"\b(barebow|recurve|compound|tradisjonell|langbue|instinktiv|historisk|"
        r"damer|dame|jenter|jente|kvinner|herrer|herre|gutter|gutt|menn)\b",
        "",
        filter_name,
        flags=re.IGNORECASE,
    )
    age = clean_ws(re.sub(r"[-–/]+", " ", age))
    if not age:
        age = "Senior" if gender in ("damer", "herrer") else "Åpen"
    elif re.fullmatch(r"(50|60|70)\+?", age):
        age = f"{age.rstrip('+')}+"
    elif re.fullmatch(r"u\d+", age, flags=re.IGNORECASE):
        age = age.upper()
    elif age.lower() == "senior":
        age = "Senior"

    return bow, gender, age


def parse_result_chip(el) -> dict[str, Any] | None:
    raw = clean_ws(el.get_text(" ", strip=True))
    if not raw:
        return None
    link = el.find("a")
    href = link.get("href", "") if link else ""
    event_url = f"{NBF_BASE}{href}" if href.startswith("/") else href

    score_match = re.match(r"^(\d+)", raw)
    avg_match = re.search(r"\(([\d,\.]+)\)", raw)
    score = int(score_match.group(1)) if score_match else None
    avg = avg_match.group(1) if avg_match else ""

    return {
        "score": score,
        "avg": avg,
        "text": raw,
        "url": event_url,
    }


def fetch_nbf_filter_table(
    session: requests.Session,
    season: int,
    round_info: dict[str, str],
    flt: dict[str, Any],
) -> list[dict[str, Any]]:
    filter_id = str(flt.get("value") or "").strip()
    filter_name = clean_ws(str(flt.get("text") or ""))
    if not filter_id or not filter_name:
        return []

    resp = session.get(
        f"{NBF_BASE}/Ranking/ApplyFilterWA",
        params={
            "cRond": round_info["id"],
            "cFilter": filter_id,
            "cYear": str(season),
            "cRegion": "",
        },
        timeout=20,
    )
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")

    bow, gender, age = parse_nbf_filter_meta(filter_name)
    season_label = f"{season} ({season}–{season + 1})"
    entries: list[dict[str, Any]] = []

    for row in soup.select(".flexTable .fRow"):
        classes = row.get("class") or []
        if "fHeader" in classes or "noHiglight" in classes:
            continue

        rank_el = row.select_one(".flexRank")
        rank_txt = clean_ws(rank_el.get_text()) if rank_el else ""
        if not rank_txt.isdigit():
            continue

        subrows = row.select(".flexSubRowItem")
        if not subrows:
            continue

        info_cells = subrows[0].select(".flexItems")
        if not info_cells:
            continue

        archer_cell = info_cells[0]
        archer_link = archer_cell.find("a")
        archer_name = clean_ws(archer_cell.get_text(" ", strip=True))
        archer_href = archer_link.get("href", "") if archer_link else ""
        archer_url = f"{NBF_BASE}{archer_href}" if archer_href.startswith("/") else archer_href
        club_name = clean_ws(info_cells[1].get_text(" ", strip=True)) if len(info_cells) > 1 else ""

        results: list[dict[str, Any]] = []
        if len(subrows) > 1:
            for res_el in subrows[1].select(".flexItemFixedResult"):
                parsed = parse_result_chip(res_el)
                if parsed:
                    results.append(parsed)

        best_score = results[0]["score"] if results and results[0]["score"] is not None else None
        best_avg = results[0]["avg"] if results else ""

        entries.append(
            {
                "id": f"nbf-rank:{season}:{round_info['id']}:{filter_id}:{rank_txt}:{archer_name}",
                "season": str(season),
                "season_label": season_label,
                "round_id": round_info["id"],
                "round_name": round_info["name"],
                "discipline": round_info["discipline"],
                "filter_id": filter_id,
                "class_label": filter_name,
                "bow_class": bow,
                "gender": gender,
                "age": age,
                "rank": int(rank_txt),
                "archer": archer_name,
                "archer_url": archer_url,
                "club": club_name,
                "best_score": best_score,
                "best_avg": best_avg,
                "results_count": len(results),
                "top_results": results[:3],
                "taxonomy": {
                    "bow_class": [bow] if bow else [],
                    "discipline": [round_info["discipline"]],
                    "geography": ["norge"],
                },
            }
        )

    return entries


def fetch_nbf_rankings() -> dict[str, Any]:
    current_year = date.today().year
    seasons = [current_year, current_year - 1]
    session = requests.Session()
    session.headers.update(HEADERS)

    jobs: list[tuple[int, dict[str, str], dict[str, Any]]] = []
    for season in seasons:
        for round_info in NBF_ROUNDS:
            try:
                r = session.get(
                    f"{NBF_BASE}/Ranking/GetFilters",
                    params={"roundId": round_info["id"], "year": str(season)},
                    timeout=15,
                )
                r.raise_for_status()
                filters = r.json()
                if isinstance(filters, list):
                    for flt in filters:
                        if flt.get("value"):
                            jobs.append((season, round_info, flt))
            except Exception as exc:
                print(f"[NBF] Hoppet over filtre for {season} / {round_info['name']}: {exc}")

    print(f"[NBF] Henter {len(jobs)} rankingtabeller på tvers av sesongene {seasons}…")
    all_items: list[dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = [
            pool.submit(fetch_nbf_filter_table, session, season, round_info, flt)
            for season, round_info, flt in jobs
        ]
        for fut in as_completed(futures):
            try:
                all_items.extend(fut.result())
            except Exception as exc:
                print(f"[NBF] Feil under henting av tabell: {exc}")

    all_items.sort(
        key=lambda x: (
            -int(x["season"]),
            x["round_name"],
            x["class_label"],
            x["rank"],
        )
    )

    present_seasons = sorted({item["season"] for item in all_items}, reverse=True)
    present_rounds = [
        {"id": r["id"], "name": r["name"], "discipline": r["discipline"]}
        for r in NBF_ROUNDS
        if any(item["round_id"] == r["id"] for item in all_items)
    ]

    return {
        "source": "NBF Ranking",
        "source_url": f"{NBF_BASE}/Ranking/RankingWA",
        "updated_at": now_iso(),
        "seasons": [
            {"value": s, "label": f"{s} ({s}–{int(s) + 1})"} for s in present_seasons
        ],
        "rounds": present_rounds,
        "count": len(all_items),
        "items": all_items,
    }


def normalize_wa_entry(raw: dict[str, Any], cat_meta: dict[str, str]) -> dict[str, Any]:
    ath = raw.get("Athlete") or {}
    ath_id = str(ath.get("Id") or "")
    fname = clean_ws(str(ath.get("FName") or ""))
    gname = clean_ws(str(ath.get("GName") or ""))
    if ath.get("WNameOrd"):
        full_name = clean_ws(f"{fname} {gname}")
    else:
        full_name = clean_ws(f"{gname} {fname}")

    rank = int(raw.get("Rnk") or 0)
    rank_old = raw.get("RnkOld")
    rank_old_int = int(rank_old) if isinstance(rank_old, (int, float)) and rank_old > 0 else None
    delta = (rank_old_int - rank) if (rank_old_int is not None and rank > 0) else None
    noc = str(ath.get("NOC") or "").upper()

    return {
        "id": f"wa-rank:{cat_meta['code']}:{ath_id or full_name}",
        "cat_code": cat_meta["code"],
        "cat_label": cat_meta["label"],
        "bow_class": cat_meta["bow"],
        "gender": cat_meta["gender"],
        "rank": rank,
        "rank_old": rank_old_int,
        "delta": delta,
        "points": float(raw.get("Points") or 0),
        "issued_date": str(raw.get("RnkDtIssued") or ""),
        "since_date": str(raw.get("RnkDtSince") or ""),
        "athlete_id": ath_id,
        "archer": full_name or "Ukjent",
        "noc": noc,
        "url": f"https://www.worldarchery.sport/profile/{ath_id}" if ath_id else "",
        "taxonomy": {
            "bow_class": [cat_meta["bow"]],
            "discipline": ["skive"],
            "geography": ["norge", "internasjonalt"] if noc == "NOR" else ["internasjonalt"],
        },
    }


def fetch_wa_rankings() -> dict[str, Any]:
    session = requests.Session()
    session.headers.update(HEADERS)

    items: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()
    issued_date = ""

    for cat in WA_CATEGORIES:
        # Hent topp 150 + eget oppslag for norske skyttere (NOR)
        queries = [
            {"v": 4, "content": "WORLDRANKINGS", "CatCode": cat["code"], "RBP": 150},
            {"v": 4, "content": "WORLDRANKINGS", "CatCode": cat["code"], "NOC": "NOR", "RBP": 100},
        ]
        for params in queries:
            try:
                resp = session.get(WA_API_BASE, params=params, timeout=20)
                resp.raise_for_status()
                payload = resp.json()
                rows = payload if isinstance(payload, list) else payload.get("items", [])
                if not isinstance(rows, list):
                    continue
                for raw in rows:
                    if not isinstance(raw, dict) or not raw.get("Athlete"):
                        continue
                    entry = normalize_wa_entry(raw, cat)
                    dedup_key = (entry["cat_code"], entry["athlete_id"] or entry["archer"])
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    if entry["issued_date"] and entry["issued_date"] > issued_date:
                        issued_date = entry["issued_date"]
                    items.append(entry)
            except Exception as exc:
                print(f"[WA] Feil ved henting av {cat['code']}: {exc}")

    cat_order = {c["code"]: idx for idx, c in enumerate(WA_CATEGORIES)}
    items.sort(key=lambda x: (cat_order.get(x["cat_code"], 99), x["rank"] or 99999))

    return {
        "source": "World Archery World Rankings",
        "source_url": "https://www.worldarchery.sport/world-ranking",
        "updated_at": now_iso(),
        "issued_date": issued_date,
        "categories": WA_CATEGORIES,
        "count": len(items),
        "items": items,
    }


def save_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    nbf_data = fetch_nbf_rankings()
    save_json(NBF_OUT, nbf_data)
    print(f"[NBF] Lagret {nbf_data['count']} ranking-oppføringer til {NBF_OUT}")

    wa_data = fetch_wa_rankings()
    save_json(WA_OUT, wa_data)
    nor_count = sum(1 for x in wa_data["items"] if x["noc"] == "NOR")
    print(f"[WA] Lagret {wa_data['count']} verdensranking-oppføringer ({nor_count} NOR) til {WA_OUT}")


if __name__ == "__main__":
    main()