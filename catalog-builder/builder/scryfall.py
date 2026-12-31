"""Downloads Scryfall's bulk card data and turns each printing into a clean record."""

from __future__ import annotations

import gzip
import json
import time
import unicodedata
from pathlib import Path
from typing import Iterator

import requests
from tqdm import tqdm

BULK_INDEX_URL = "https://api.scryfall.com/bulk-data"

# Special foil treatments Scryfall records in "promo_types".
SPECIAL_FOILS = {
    "surgefoil": "Surge Foil",
    "galaxyfoil": "Galaxy Foil",
    "halofoil": "Halo Foil",
    "textured": "Textured Foil",
    "gilded": "Gilded Foil",
    "confettifoil": "Confetti Foil",
    "doublerainbow": "Double Rainbow Foil",
    "rainbowfoil": "Rainbow Foil",
    "raisedfoil": "Raised Foil",
    "neonink": "Neon Ink Foil",
    "oilslick": "Oil Slick Foil",
    "stepandcompleat": "Step-and-Compleat Foil",
    "silverfoil": "Silver Foil",
    "ripplefoil": "Ripple Foil",
    "fracturefoil": "Fracture Foil",
    "manafoil": "Mana Foil",
    "firstplacefoil": "First Place Foil",
    "dragonscalefoil": "Dragonscale Foil",
    "singularityfoil": "Singularity Foil",
    "cosmicfoil": "Cosmic Foil",
    "chocobotrackfoil": "Chocobo Track Foil",
}

# Layouts that aren't real playable/collectible card faces we want to match.
SKIP_LAYOUTS = {"art_series"}


def _session(user_agent: str) -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": user_agent, "Accept": "application/json;q=0.9,*/*;q=0.8"})
    return s


def _download_url(item: dict) -> str | None:
    """Scryfall has offered the file as one JSON array (download_uri) and, more recently,
    as JSON Lines (jsonl_download_uri). Either works; iter_raw_cards reads both."""
    return item.get("download_uri") or item.get("jsonl_download_uri")


def get_bulk_info(user_agent: str, bulk_type: str) -> dict:
    """Ask Scryfall where today's bulk file lives and when it was last updated."""
    s = _session(user_agent)
    last_seen = None
    for attempt in range(6):
        r = s.get(BULK_INDEX_URL, timeout=30)
        r.raise_for_status()
        items = [i for i in r.json().get("data", []) if i.get("type") == bulk_type]
        for item in items:
            last_seen = item
            if not _download_url(item) and item.get("uri"):
                # Ask for the single bulk object directly; it may carry the full details.
                detail = s.get(item["uri"], timeout=30)
                if detail.ok:
                    item = {**item, **detail.json()}
            if _download_url(item):
                return item
        # The file may be mid-regeneration on Scryfall's side; wait and try again.
        print(f"Bulk file not ready yet (attempt {attempt + 1}); keys seen: {sorted(last_seen or {})}")
        time.sleep(60)
    raise RuntimeError(f"Scryfall bulk type '{bulk_type}' has no download link right now: {last_seen}")


def download_bulk(user_agent: str, bulk_type: str, dest: Path) -> tuple[Path, str]:
    """Download the bulk JSON if Scryfall has a newer one. Returns (path, updated_at)."""
    info = get_bulk_info(user_agent, bulk_type)
    updated_at = info["updated_at"]
    stamp = dest.with_suffix(".updated_at")
    if dest.exists() and stamp.exists() and stamp.read_text().strip() == updated_at:
        print(f"Card data already up to date ({updated_at}).")
        return dest, updated_at

    size = info.get("size") or info.get("compressed_size") or 0
    print(f"Downloading Scryfall card data ({size / 1e6:.0f} MB)...")
    tmp = dest.with_suffix(".part")
    s = _session(user_agent)
    for attempt in range(3):
        try:
            with s.get(_download_url(info), stream=True, timeout=60) as r:
                r.raise_for_status()
                total = int(r.headers.get("content-length", 0)) or None
                with open(tmp, "wb") as f, tqdm(total=total, unit="B", unit_scale=True) as bar:
                    for chunk in r.iter_content(chunk_size=1 << 20):
                        f.write(chunk)
                        bar.update(len(chunk))
            break
        except requests.RequestException as e:
            if attempt == 2:
                raise
            print(f"Download hiccup ({e}); retrying...")
            time.sleep(5)
    tmp.replace(dest)
    stamp.write_text(updated_at)
    return dest, updated_at


def _open_maybe_gzip(path: Path):
    with open(path, "rb") as f:
        magic = f.read(2)
    if magic == b"\x1f\x8b":
        return gzip.open(path, "rb")
    return open(path, "rb")


def iter_raw_cards(bulk_path: Path) -> Iterator[dict]:
    """Stream cards out of the (large) bulk file without loading it all into memory.
    Handles a JSON array or JSON Lines, plain or gzip-compressed."""
    with _open_maybe_gzip(bulk_path) as f:
        first = b""
        while not first.strip():
            first = f.read(1)
            if not first:
                return
    with _open_maybe_gzip(bulk_path) as f:
        if first.strip() == b"[":
            import ijson

            yield from ijson.items(f, "item", use_float=True)
        else:
            for line in f:
                line = line.strip().rstrip(b",")
                if line and line not in (b"[", b"]"):
                    yield json.loads(line)


def sort_name(name: str) -> str:
    """Name used for alphabetical sorting: front face only, 'Æ' -> 'Ae', accents removed."""
    front = name.split(" // ")[0]
    front = front.replace("Æ", "Ae").replace("æ", "ae")
    front = unicodedata.normalize("NFKD", front)
    front = "".join(c for c in front if not unicodedata.combining(c))
    return front.strip()


LEGAL_FORMATS = ("standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper")


def _price(prices: dict, key: str) -> float | None:
    v = (prices or {}).get(key)
    try:
        return float(v) if v is not None else None
    except (TypeError, ValueError):
        return None


# English cards, plus Japanese-only printings that come in English products (Strixhaven/SOA Mystical
# Archive, War of the Spark alt-art planeswalkers...). Scryfall's default_cards only lists a Japanese
# printing when there's no English one with the same set and number, so nothing is duplicated.
LANGUAGES = {"en", "ja"}


SETS_URL = "https://api.scryfall.com/sets"


def get_set_sizes(user_agent: str) -> dict[str, int]:
    """Printed set size per set code (the "280" in "124/280"), falling back to the card count."""
    s = _session(user_agent)
    sizes: dict[str, int] = {}
    url = SETS_URL
    while url:
        r = s.get(url, timeout=60)
        r.raise_for_status()
        j = r.json()
        for st in j.get("data", []):
            n = st.get("printed_size") or st.get("card_count") or 0
            if n:
                sizes[st["code"]] = int(n)
        url = j.get("next_page") if j.get("has_more") else None
    return sizes


def english_set_codes(bulk_path) -> set[str]:
    """Sets that have English printings (English products)."""
    return {c.get("set") for c in iter_raw_cards(bulk_path) if c.get("lang") == "en"}


def booster_max_numbers(bulk_path) -> dict[str, int]:
    """Highest plain collector number among each set's booster cards: what most cards print after the slash
    ("124/280" in M20, whose Scryfall printed_size of 345 also counts the cards that aren't in boosters)."""
    best: dict[str, int] = {}
    for c in iter_raw_cards(bulk_path):
        n = c.get("collector_number", "")
        if c.get("booster") and n.isdigit():
            best[c["set"]] = max(best.get(c["set"], 0), int(n))
    return best


def alt_name(card: dict) -> str:
    """The name printed on this printing when it isn't the card's own ("Barrow-Downs" on the LTC Bojuka Bog), else "".
    Same as alt_name in tools/fetch_altnames.py."""
    if card.get("flavor_name"):
        return card["flavor_name"]
    faces = card.get("card_faces") or []
    if not any(f.get("flavor_name") for f in faces):
        return ""
    return " // ".join(dict.fromkeys(f.get("flavor_name") or f.get("name", "") for f in faces))


def one_card(card: dict) -> dict:
    """The same card on both sides (the Lorwyn Eclipsed borderless shock lands, some Secret Lairs): Scryfall names it
    "Overgrown Tomb // Overgrown Tomb" and keeps its rules on the sides. We store it as Overgrown Tomb, a printing like
    any other, so it's listed and counted with the rest. Same as oneCard in app/js/cards.js."""
    parts = card["name"].split(" // ")
    if card.get("layout") != "reversible_card" or len(parts) < 2 or parts[-1] != parts[0]:
        return card
    faces = list({f.get("name"): f for f in reversed(card.get("card_faces") or [])}.values())[::-1]

    def both(key: str, by: str) -> str:
        return card[key] if card.get(key) is not None else by.join(f.get(key) or "" for f in faces)

    cmc = card.get("cmc")
    return {**card, "name": " // ".join(parts[:-1]), "type_line": both("type_line", " // "), "mana_cost": both("mana_cost", " // "),
            "oracle_text": both("oracle_text", "\n//\n"), "cmc": cmc if cmc is not None else (faces[0].get("cmc") if faces else None)}


def to_record(card: dict, languages: set[str] = LANGUAGES, english_sets: set[str] | None = None) -> dict | None:
    """Convert a raw Scryfall card into the record we store. Returns None to skip it.
    Other-language printings are kept when they belong to a set with English printings: default_cards only
    lists a non-English printing when that set + number was never printed in English, so these are cards
    found in English boosters (Klingon cards in Star Trek, Phyrexian cards in ONE, ...). Their `name` is the
    English name; `lang` says what's printed on the card."""
    lang = card.get("lang")
    if lang not in languages and not (english_sets is not None and card.get("set") in english_sets):
        return None
    if card.get("digital") or "paper" not in (card.get("games") or []):
        return None
    if card.get("layout") in SKIP_LAYOUTS:
        return None

    card = one_card(card)
    faces = card.get("card_faces") or []
    front = faces[0] if faces else {}

    image_uris = card.get("image_uris") or front.get("image_uris") or {}
    image_url = image_uris.get("normal") or image_uris.get("large")
    if not image_url:
        return None

    colors = card.get("colors")
    if colors is None:
        colors = front.get("colors", [])
    type_line = card.get("type_line") or front.get("type_line") or ""

    promo_types = card.get("promo_types") or []
    special = [SPECIAL_FOILS[p] for p in promo_types if p in SPECIAL_FOILS]
    finishes = card.get("finishes") or []
    prices = card.get("prices") or {}

    return {
        "id": card["id"],
        "oracle_id": card.get("oracle_id") or front.get("oracle_id"),
        "name": card["name"],
        "sort_name": sort_name(card["name"]),
        "set_code": card["set"],
        "set_name": card.get("set_name", ""),
        "set_type": card.get("set_type", ""),
        "collector_number": card["collector_number"],
        "released_at": card.get("released_at", ""),
        "rarity": card.get("rarity", ""),
        "layout": card.get("layout", ""),
        "type_line": type_line,
        "colors": "".join(colors),
        "color_identity": "".join(card.get("color_identity") or []),
        "frame": card.get("frame", ""),
        "border_color": card.get("border_color", ""),
        "full_art": int(bool(card.get("full_art"))),
        "finishes": ",".join(finishes),
        "promo_types": ",".join(promo_types),
        "special_foil": ",".join(special),
        "price_usd": _price(prices, "usd"),
        "price_usd_foil": _price(prices, "usd_foil"),
        "price_usd_etched": _price(prices, "usd_etched"),
        "image_url": image_url,
        "image_status": card.get("image_status", ""),
        "lang": card.get("lang", "en"),
        # TCGplayer's product IDs (what TCGplayer's own imports and the ROCA sorter match on); etched foils are a separate product
        "tcgplayer_id": str(card["tcgplayer_id"]) if card.get("tcgplayer_id") else None,
        "tcgplayer_etched_id": str(card["tcgplayer_etched_id"]) if card.get("tcgplayer_etched_id") else None,
        # for the machine's bin rules (mana value, Reserved List, formats it may be played in)
        "cmc": card.get("cmc"),
        "reserved": int(bool(card.get("reserved"))),
        "legal": ",".join(f for f in LEGAL_FORMATS if (card.get("legalities") or {}).get(f) in ("legal", "restricted")),
        "back_of": None,
        "game_changer": int(bool(card.get("game_changer"))),
        "banned": ",".join(f for f, v in (card.get("legalities") or {}).items() if v == "banned"),
        "frame_effects": ",".join(card.get("frame_effects") or []),
        "mana_cost": card.get("mana_cost") if "mana_cost" in card else " // ".join(f.get("mana_cost", "") for f in faces),
        "oracle_text": card.get("oracle_text") if "oracle_text" in card else "\n//\n".join(f.get("oracle_text", "") for f in faces),
        "power": card.get("power") or front.get("power"),
        "toughness": card.get("toughness") or front.get("toughness"),
        "loyalty": card.get("loyalty") or front.get("loyalty"),
        "keywords": ",".join(card.get("keywords") or []),
        # the tokens this card makes (Scryfall's related cards): [{"id", "name"}]
        "tokens": json.dumps(toks) if (toks := [{"id": p.get("id"), "name": p.get("name")} for p in card.get("all_parts") or []
                                                if p.get("component") == "token"]) else None,
        "edhrec_rank": card.get("edhrec_rank"),
        "flavor_name": alt_name(card) or None,
        # for the card pages in the web app (inside the Windows and phone apps)
        "artist": card.get("artist") or front.get("artist"),
        "price_eur": _price(prices, "eur"),
        "price_eur_foil": _price(prices, "eur_foil"),
        # the other formats, apart from "legal": that one is searched for "standard", which "standardbrawl" would match
        "legal_more": ",".join(f for f, v in (card.get("legalities") or {}).items() if f not in LEGAL_FORMATS and v in ("legal", "restricted")),
    }


def to_back_record(card: dict, front: dict) -> dict | None:
    """The back face of a double-faced token (Pirate // Treasure) as its own row, so the machine can match a
    flipped token by its picture. id is "<front id>:b" and `back_of` points at the front's id. Other double-faced
    cards aren't given back rows: only tokens are scanned from both sides."""
    faces = card.get("card_faces") or []
    if card.get("layout") != "double_faced_token" or len(faces) < 2:
        return None
    back = faces[1]
    uris = back.get("image_uris") or {}
    url = uris.get("normal") or uris.get("large")
    if not url:
        return None
    colors = back.get("colors")
    rec = dict(front)
    rec.update({
        "id": front["id"] + ":b", "name": back.get("name") or front["name"], "sort_name": sort_name(back.get("name") or front["name"]),
        "layout": "token_back", "type_line": back.get("type_line") or front["type_line"],
        "colors": "".join(colors) if colors is not None else front["colors"], "image_url": url, "back_of": front["id"],
    })
    return rec
