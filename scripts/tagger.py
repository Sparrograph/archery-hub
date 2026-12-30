from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

# --- Regelsett (kompileres ved oppstart) ---

BOW_CLASS_RULES: dict[str, list[str]] = {
    "barebow": [
        r"\bbarebow\b",
        r"\bbar\s?bue\w*\b",
        r"\bstring\s?walk(?:ing|er)?\b",
        r"\bfixed\s?crawl\b",
    ],
    "recurve": [
        r"\brecurve\b",
        r"\bolympic\s+(?:archery|recurve)\b",
        r"\bol-?(?:bue|skyting)\b",
        r"\bfrisikte\b",
    ],
    "compound": [
        r"\bcompound\b",
        r"\btrinsebue\w*\b",
        r"\brelease\s+aid\b",
        r"\bpeep\s+sight\b",
        r"\bd-loop\b",
    ],
    "tradisjonell": [
        r"\btradisjonell\w*\b",
        r"\btraditional\b",
        r"\blangbue\w*\b",
        r"\blongbow\w*\b",
        r"\bhistorisk\w*\b",
        r"\bhistorical\b",
        r"\binstinktiv\w*\b",
        r"\binstinctive\b",
        r"\bhorsebow\w*\b",
        r"\brytterbue\w*\b",
        r"\basiatic\b",
        r"\bkyudo\b",
        r"\bselfbow\w*\b",
        r"\bflatbue\w*\b",
        r"\bflatbow\w*\b",
        r"\bwarbow\w*\b",
        r"\btrebue\w*\b",
        r"\btrad\s+(?:bow|archery)\b",
    ],
}

DISCIPLINE_RULES: dict[str, list[str]] = {
    "skive": [
        r"\bskive(?:skyting|stevne|nm|em|vm|runde)?\b",
        r"\btarget\s+(?:archery|round|championships?|competition|season)\b",
        r"\bwa\s?(?:70|60|50|720|1440)\b",
        r"\b(?:720|1440)-?runde\b",
        r"\bute-?(?:nm|em|vm)\b",
        r"\butendørs\s+skive\b",
        r"\boutdoor\s+(?:target|season|nationals?|championships?)\b",
        r"\b(?:70|60|50)\s?m\b",
        r"\bfita\b",
    ],
    "felt": [
        r"\bfelt(?:skyting|stevne|nm|em|vm|runde|løype)?\b",
        r"\b(?:nm|em|vm)\s+felt\b",
        r"\bfield\s+(?:archery|round|championships?|course|nationals?|target)\b",
        r"\b(?:wa|ifaa)\s+field\b",
        r"\b(?:efac|wfac)\b",
    ],
    "3d": [
        r"(?<![a-zæøå0-9])3-?d(?![a-zæøå0-9])",
        r"\bjakt(?:runde|stevne|skyting|nm|bue)?\b",
        r"\bbowhunter\w*\b",
        r"\b(?:ebhc|wbhc|ibo)\b",
        r"\basa\s+pro\b",
    ],
    "inne": [
        r"\binne(?:skyting|stevne|nm|em|vm|sesong\w*|serie\w*|mesterskap|-?runde)\b",
        r"\b(?:nm|em|vm|stevne|runde|cup|trening|serie|18\s?m|25\s?m)\s+inne\b",
        r"\binne\s+(?:18\s?m|25\s?m|nm|em|vm|stevne|runde|cup)\b",
        r"(?:^|[\s,(/-])inne(?=$|[.,)/-])",
        r"\binnendørs\w*\b",
        r"\bindoor\w*\b",
        r"\b(?:18|25)\s?m\b",
        r"\bvegas\s+(?:shoot|round|face)\b",
        r"\blancaster\s+classic\b",
        r"\bnimes\s+archery\b",
        r"\bhallstevne\w*\b",
        r"\bflint\s+round\b",
    ],
}

# Norske landsdeler -> gir automatisk også taggen "norge" ved treff
NORWAY_REGIONS: dict[str, list[str]] = {
    "østlandet": [
        r"\bøstlandet\b", r"\boslo\b", r"\bakershus\b", r"\bøstfold\b",
        r"\bbuskerud\b", r"\bvestfold\b", r"\btelemark\b", r"\binnlandet\b",
        r"\bdrammen\b", r"\blillestrøm\b", r"\basker\b", r"\bbærum\b",
        r"\bski\b", r"\bdrøbak\b", r"\bjessheim\b", r"\bmoss\b",
        r"\bfredrikstad\b", r"\bsarpsborg\b", r"\bhalden\b", r"\btønsberg\b",
        r"\bsandefjord\b", r"\blarvik\b", r"\bskien\b", r"\bporsgrunn\b",
        r"\bkongsberg\b", r"\bhønefoss\b", r"\bhamar\b", r"\bgjøvik\b",
        r"\blillehammer\b", r"\belverum\b", r"\bkongsvinger\b", r"\bsigdal\b",
    ],
    "sørlandet": [
        r"\bsørlandet\b", r"\bagder\b", r"\bkristiansand\b", r"\barendal\b",
        r"\bgrimstad\b", r"\bmandal\b", r"\bfarsund\b", r"\bflekkefjord\b",
        r"\blillesand\b", r"\bvennesla\b",
    ],
    "vestlandet": [
        r"\bvestlandet\b", r"\bvestland\b", r"\brogaland\b",
        r"\bmøre\s+og\s+romsdal\b", r"\bbergen\b", r"\bstavanger\b",
        r"\bsandnes\b", r"\bhaugesund\b", r"\bålesund\b", r"\bmolde\b",
        r"\bkristiansund\b", r"\bførde\b", r"\bsogndal\b", r"\bvoss\b",
        r"\bstord\b", r"\bkarmøy\b", r"\bbryne\b", r"\bsola\b",
    ],
    "trøndelag": [
        r"\btrøndelag\b", r"\btrondheim\b", r"\bsteinkjer\b", r"\bstjørdal\b",
        r"\blevanger\b", r"\bverdal\b", r"\bnamsos\b", r"\brøros\b",
        r"\borkanger\b", r"\boppdal\b", r"\bmelhus\b", r"\bmalvik\b",
    ],
    "nord-norge": [
        r"\bnord-norge\b", r"\bnordland\b", r"\btroms\b", r"\bfinnmark\b",
        r"\btromsø\b", r"\bbodø\b", r"\bnarvik\b", r"\bharstad\b",
        r"\balta\b", r"\bhammerfest\b", r"\bkirkenes\b", r"\bmo\s+i\s+rana\b",
        r"\bmosjøen\b", r"\bsortland\b", r"\bfauske\b", r"\bvadsø\b",
    ],
}

GEOGRAPHY_RULES: dict[str, list[str]] = {
    "norge": [
        r"\bnorge\b",
        r"\bnorsk\w*\b",
        r"\bnorway\b",
        r"\bnorwegian\b",
        r"\bnbf\b",
        r"\bnorgesmesterskap\w*\b",
        r"\bnorgescup\w*\b",
    ],
    "norden": [
        r"\bnorden\b",
        r"\bnordisk\w*\b",
        r"\bnordic\b",
        r"\bsverige\b",
        r"\bsweden\b",
        r"\bdanmark\b",
        r"\bdenmark\b",
        r"\bfinland\b",
        r"\bisland\b",
        r"\biceland\b",
    ],
    "europa": [
        r"\beuropa\b",
        r"\beurope\w*\b",
        r"\bwae\b",
        r"\beuropamesterskap\w*\b",
        r"\b(?:inne|ute|felt|3d)-?em\b",
        r"\bem\s+(?:i\s+bueskyting|inne|ute|felt|3d)\b",
        r"\bnimes\b",
        r"\bfrankrike\b",
        r"\bfrance\b",
        r"\btyskland\b",
        r"\bgermany\b",
        r"\bberlin\b",
        r"\bitalia\b",
        r"\bitaly\b",
        r"\bspania\b",
        r"\bspain\b",
        r"\bnederland\b",
        r"\bnetherlands\b",
        r"\bpolen\b",
        r"\bpoland\b",
        r"\btyrkia\b",
        r"\bturkey\b",
        r"\bantalya\b",
        r"\bsveits\b",
        r"\bswitzerland\b",
        r"\blausanne\b",
        r"\bstorbritannia\b",
        r"\bengland\b",
    ],
    "nord-amerika": [
        r"\busa\b",
        r"\bunited\s+states\b",
        r"\bcanada\b",
        r"\bmexico\b",
        r"\blas\s+vegas\b",
        r"\bvegas\s+shoot\b",
        r"\blancaster\b",
        r"\byankton\b",
        r"\bnfaa\b",
    ],
    "asia": [
        r"\basia\b",
        r"\bkorea\b",
        r"\bgwangju\b",
        r"\bshanghai\b",
        r"\bchina\b",
        r"\bkina\b",
        r"\bjapan\b",
        r"\bindia\b",
        r"\btaipei\b",
        r"\btaiwan\b",
        r"\bthailand\b",
    ],
    "internasjonalt": [
        r"\bworld\s+archery\b",
        r"\bworld\s+cup\b",
        r"\bworld\s+championships?\b",
        r"\bworld\s+ranking\w*\b",
        r"\bverdensmesterskap\w*\b",
        r"\bverdensranking\w*\b",
        r"\b(?:inne|ute|felt|3d)-?vm\b",
        r"\bvm\s+(?:i\s+bueskyting|inne|ute|felt|3d)\b",
        r"\bolympic\w*\b",
        r"\bparalympic\w*\b",
        r"\bifaa\b",
        r"\binternasjonalt?\b",
        r"\binternational\b",
        r"\bindoor\s+world\s+series\b",
    ],
    **NORWAY_REGIONS,
}


def _compile_rules(
    rules: dict[str, list[str]],
) -> dict[str, list[re.Pattern[str]]]:
    return {
        tag: [re.compile(pattern, re.IGNORECASE) for pattern in patterns]
        for tag, patterns in rules.items()
    }


COMPILED_BOW_CLASSES = _compile_rules(BOW_CLASS_RULES)
COMPILED_DISCIPLINES = _compile_rules(DISCIPLINE_RULES)
COMPILED_GEOGRAPHY = _compile_rules(GEOGRAPHY_RULES)

# Alle standardiserte taksonomi-tagger samlet (brukes ved ryddig re-tagging)
ALL_TAXONOMY_TAGS: set[str] = (
    set(BOW_CLASS_RULES) | set(DISCIPLINE_RULES) | set(GEOGRAPHY_RULES)
)


def _match_category(
    text: str,
    compiled_rules: dict[str, list[re.Pattern[str]]],
) -> list[str]:
    matches: list[str] = []
    for tag, patterns in compiled_rules.items():
        if any(p.search(text) for p in patterns):
            matches.append(tag)
    return sorted(matches)


def classify_record(record: dict[str, Any]) -> dict[str, list[str]]:
    """
    Analyserer tittel, beskrivelse/utdrag og sted, og returnerer
    standardisert taksonomi for bueklasse, gren og geografi.
    """
    parts = [
        str(record.get("title") or ""),
        str(record.get("description") or ""),
        str(record.get("summary") or ""),
        str(record.get("location") or ""),
    ]
    text = " \n ".join(p for p in parts if p.strip())
    source = str(record.get("source") or "").strip().lower()

    bow_classes = _match_category(text, COMPILED_BOW_CLASSES)
    disciplines = _match_category(text, COMPILED_DISCIPLINES)
    geography = set(_match_category(text, COMPILED_GEOGRAPHY))

    # Kildebasert kontekst
    if source == "nbf":
        geography.add("norge")
    elif source == "world archery":
        geography.add("internasjonalt")

    # Treff på en norsk landsdel impliserer alltid "norge"
    if geography & set(NORWAY_REGIONS):
        geography.add("norge")

    return {
        "bow_class": bow_classes,
        "discipline": disciplines,
        "geography": sorted(geography),
    }


def enrich_record(
    record: dict[str, Any],
    *,
    preserve_existing_tags: bool = True,
) -> dict[str, Any]:
    """
    Returnerer en kopi av oppføringen med oppdatert 'taxonomy'-blokk
    og standardiserte tagger flettet inn i 'tags'.
    """
    enriched = dict(record)
    taxonomy = classify_record(enriched)
    enriched["taxonomy"] = taxonomy

    auto_tags = (
        set(taxonomy["bow_class"])
        | set(taxonomy["discipline"])
        | set(taxonomy["geography"])
    )

    if preserve_existing_tags:
        existing_tags = {
            str(t).strip().lower()
            for t in (enriched.get("tags") or [])
            if str(t).strip()
        }
        merged_tags = sorted(existing_tags | auto_tags)
    else:
        # Beholder ikke-taksonomiske kildetagger (f.eks. "utstyr", "teknikk"),
        # men erstatter gamle auto-tagger slik at justerte regler slår gjennom.
        non_taxonomy_tags = {
            str(t).strip().lower()
            for t in (enriched.get("tags") or [])
            if str(t).strip() and str(t).strip().lower() not in ALL_TAXONOMY_TAGS
        }
        merged_tags = sorted(non_taxonomy_tags | auto_tags)

    enriched["tags"] = merged_tags
    return enriched


def enrich_file(
    filename: str,
    *,
    preserve_existing_tags: bool = True,
) -> tuple[int, Counter[str]]:
    """Leser en JSON-liste i data/, tagger alle elementer og skriver tilbake."""
    path = DATA_DIR / filename
    if not path.exists():
        print(f"  [Hopper over] Fant ikke {path}")
        return 0, Counter()

    records = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(records, list):
        print(f"  [Advarsel] {filename} er ikke en liste – hopper over.")
        return 0, Counter()

    updated_records: list[dict[str, Any]] = []
    stats: Counter[str] = Counter()

    for rec in records:
        enriched = enrich_record(
            rec,
            preserve_existing_tags=preserve_existing_tags,
        )
        updated_records.append(enriched)
        for cat_tags in enriched["taxonomy"].values():
            stats.update(cat_tags)

    path.write_text(
        json.dumps(updated_records, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return len(updated_records), stats


def main() -> None:
    targets = [
        "media_feed.json",
        "nbf_calendar.json",
        "nbf_news.json",
        "nbf_records.json",
        "wa_competitions.json",
    ]

    for filename in targets:
        print(f"=== Tagger {filename} ===")
        count, stats = enrich_file(filename, preserve_existing_tags=True)
        print(f"Behandlet {count} oppføringer.")
        if stats:
            top = ", ".join(f"{tag}: {n}" for tag, n in stats.most_common(10))
            print(f"Mest brukte taksonomi-tagger: {top}")
        print()


if __name__ == "__main__":
    main()