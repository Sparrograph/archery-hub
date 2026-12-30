# Bueskytter-hub

Uavhengig, automatisk oppdatert samleside for bueskyting – med søkbart arkiv for nyheter og videoer, NBF-terminliste (med `.ics`-eksport), World Archery-stevner, norske rekorder og statistikk.

**Nettside:** `https://sparrograph.github.io/archery-hub/`

## Datakilder

Alle oppføringer lenker videre til originalkilden:

- **Norges Bueskytterforbund (NBF):** Terminliste (iCal), nyhetsarkiv og norske rekorder (`bueskyting.no` / `rekord.bueskyting.no`)
- **World Archery:** Internasjonal stevnekalender (åpent API)
- **RSS & YouTube:** Utvalgte åpne nyhetsstrømmer og bueskytterkanaler

## Lokal kjøring

```bash
pip install -r requirements.txt
python scripts/fetch_archery_data.py
python scripts/scrape_nbf.py
python scripts/tagger.py
python -m http.server 8000 --bind 127.0.0.1