"""The card catalog, the AI fingerprints and the name index: copies of src/CardScanner.Core/Catalog/*.cs and
Recognition/{CardIndex,FingerprintIndex,Fingerprinter}.cs. Same files as the Windows app: the published
catalog-latest release (catalog.sqlite, fingerprints.bin, fingerprint_ids.txt, manifest.json) + model-v1."""
from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import sys
import unicodedata
import urllib.request
import zlib
from dataclasses import dataclass, field

import cv2
import numpy as np
import onnxruntime as ort
from rapidfuzz.distance import LCSseq
from rapidfuzz.process import cdist

import namesearch
from . import promo
from .ocr import lighter

F32 = np.float32
RELEASE_BASE = "https://github.com/MrWeasel42/mtg-card-scanner/releases/download"
MODEL_TAGS = {"dinov2s-224x308-v1": "model-v1"}
UA = "MTGCardScanner-Pi/1.0 (+https://github.com/MrWeasel42/mtg-card-scanner)"

LANGUAGE_NAMES = {"en": "English", "ja": "Japanese", "de": "German", "fr": "French", "it": "Italian", "es": "Spanish",
                  "pt": "Portuguese", "ru": "Russian", "ko": "Korean", "zhs": "Chinese Simplified",
                  "zht": "Chinese Traditional", "ph": "Phyrexian", "kl": "Klingon", "qkl": "Klingon", "tlh": "Klingon",
                  "qya": "Quenya", "la": "Latin"}


# ------------------------------------------------------------------------------------------------ files
def files_ready(d: str) -> bool:
    try:
        m = json.load(open(os.path.join(d, "manifest.json")))
    except (OSError, ValueError):
        return False
    return os.path.exists(os.path.join(d, "model.onnx")) and all(os.path.exists(os.path.join(d, f)) for f in m["files"])


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def _get(url: str, timeout=60) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=timeout).read()


def update_catalog(d: str, progress=lambda text: None) -> dict:
    """Downloads whatever is missing or out of date (each file checked against its SHA-256), like the PC app's
    CatalogUpdater. Nothing replaces the working files until everything has downloaded and checked out."""
    os.makedirs(d, exist_ok=True)
    remote = json.loads(_get(f"{RELEASE_BASE}/catalog-latest/manifest.json"))
    model = remote["model"]
    tag = MODEL_TAGS.get(model["version"])
    if tag is None:
        raise RuntimeError(f"This machine software doesn't know model '{model['version']}': press Update.")
    jobs = []
    if not (os.path.exists(os.path.join(d, model["file"])) and sha256(os.path.join(d, model["file"])) == model["sha256"]):
        jobs.append((model["file"], f"{RELEASE_BASE}/{tag}/{model['file']}", model["sha256"], model["size"]))
    for name, info in remote["files"].items():
        p = os.path.join(d, name)
        if not (os.path.exists(p) and sha256(p) == info["sha256"]):
            gz = info.get("gz_size")            # a packed copy: a quarter of the download for the card database
            jobs.append((name, f"{RELEASE_BASE}/catalog-latest/{name}" + (".gz" if gz else ""), info["sha256"], gz or info["size"]))
    staging = os.path.join(d, "staging")
    os.makedirs(staging, exist_ok=True)
    total, done = sum(j[3] for j in jobs) or 1, 0
    for name, url, sha, size in jobs:
        tmp = os.path.join(staging, name)
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        unpack = zlib.decompressobj(31) if url.endswith(".gz") else None
        with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(unpack.decompress(chunk) if unpack else chunk)
                done += len(chunk)
                progress(f"Downloading the card catalog: {done * 100 // total}%")
        if sha256(tmp) != sha:
            raise RuntimeError(f"{name} was corrupted during download. Try again.")
    for name, *_ in jobs:
        os.replace(os.path.join(staging, name), os.path.join(d, name))
    with open(os.path.join(d, "manifest.json"), "w") as f:
        json.dump(remote, f, indent=1)
    return remote


# ------------------------------------------------------------------------------------------------ card info
@dataclass
class CardInfo:
    id: str
    name: str
    set_code: str
    set_name: str
    collector_number: str
    released_at: str
    frame: str
    finishes: str
    promo_types: str
    special_foil: str
    price_usd: float | None
    price_usd_foil: float | None
    price_usd_etched: float | None
    image_url: str
    rarity: str = ""
    colors: str = ""
    type_line: str = ""
    lang: str = "en"
    tcgplayer_id: str = ""
    tcgplayer_etched_id: str = ""
    set_type: str = ""
    cmc: float | None = None
    reserved: bool | None = None
    legal: str | None = None
    extra: dict = field(default_factory=dict)     # newer catalog columns (EXTRA_COLS), by camelCase name

    @property
    def layout(self) -> str | None:
        return self.extra.get("layout")

    @property
    def border_color(self) -> str:
        return self.extra.get("borderColor") or ""

    @property
    def language_name(self) -> str:
        return LANGUAGE_NAMES.get(self.lang, self.lang)

    @property
    def is_serialized(self) -> bool:
        return "serialized" in self.promo_types

    @property
    def is_list_reprint(self) -> bool:
        return self.set_code in ("plst", "ulst")

    def finish_keys(self) -> list[str]:
        k = [x.strip() for x in self.finishes.split(",") if x.strip()]
        return k or ["nonfoil", "foil"]

    def json(self) -> dict:
        """The same card JSON the PC app answers the machine with (IdentifyViewModel.Machine.cs CardJson)."""
        return {"id": self.id, "name": self.name, "setCode": self.set_code, "setName": self.set_name,
                "number": self.collector_number, "rarity": self.rarity, "colors": self.colors, "typeLine": self.type_line,
                "lang": self.lang, "finishes": [x.strip() for x in self.finishes.split(",") if x.strip()],
                "prices": {"nonfoil": self.price_usd, "foil": self.price_usd_foil, "etched": self.price_usd_etched},
                "imageUrl": self.image_url, "promoTypes": [x for x in self.promo_types.split(",") if x], "frame": self.frame, "tcgplayerId": self.tcgplayer_id, "tcgplayerEtchedId": self.tcgplayer_etched_id,
                "releasedAt": self.released_at, "setType": self.set_type, "manaValue": self.cmc,
                "reserved": self.reserved, "legal": None if self.legal is None else [x for x in self.legal.split(",") if x],
                **self.extra}


_BASE_COLUMNS = ("id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, "
                 "special_foil, price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line")


# newer catalog columns -> the card JSON key they're sent as (only those the catalog has)
EXTRA_COLS = {"layout": "layout", "oracle_id": "oracleId", "border_color": "borderColor", "full_art": "fullArt",
              "frame_effects": "frameEffects", "game_changer": "gameChanger", "banned": "banned", "mana_cost": "manaCost",
              "oracle_text": "oracleText", "power": "power", "toughness": "toughness", "loyalty": "loyalty",
              "keywords": "keywords", "tokens": "tokens", "edhrec_rank": "edhrecRank", "color_identity": "colorIdentity",
              "back_of": "backOf"}


# goes through the names only (they have an index), a third of the reading of "name LIKE ?" over every printing
NAMES_LIKE = "name IN (SELECT DISTINCT name FROM cards WHERE name LIKE ?)"


def _extra_value(col: str, v):
    if col in ("full_art", "game_changer"):
        return bool(v)
    if col in ("frame_effects", "banned", "keywords"):
        return [x for x in str(v).split(",") if x]
    if col == "tokens":
        try:
            return json.loads(v)
        except ValueError:
            return []
    return v


def _connect(path: str) -> sqlite3.Connection:
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, check_same_thread=False)
    return con


class CardCatalog:
    def __init__(self, db_path: str):
        self._con = _connect(db_path)
        self._loose: tuple = (None, [])
        self._names: list[str] | None = None          # every card name, read the first time a search needs it
        has = lambda sql: self._con.execute(sql).fetchone() is not None
        self._cols = _BASE_COLUMNS + (", lang" if has("SELECT 1 FROM pragma_table_info('cards') WHERE name = 'lang'") else ", 'en'")
        self._cols += (", tcgplayer_id, tcgplayer_etched_id"
                       if has("SELECT 1 FROM pragma_table_info('cards') WHERE name = 'tcgplayer_id'") else ", NULL, NULL")
        # newer catalogs also carry what the bin rules use (set type, mana value, Reserved List, formats)
        for col in ("set_type", "cmc", "reserved", "legal"):
            self._cols += f", {col}" if has(f"SELECT 1 FROM pragma_table_info('cards') WHERE name = '{col}'") else ", NULL"
        present = {r[0] for r in self._con.execute("SELECT name FROM pragma_table_info('cards')")}
        self._extra = [k for k in EXTRA_COLS if k in present]          # whatever this catalog has of the newer columns
        for k in self._extra:
            self._cols += f", {k}"
        self._alts = []                               # (alternate name, card name, id) of printings with another name on them
        if "flavor_name" in present:
            rows = self._con.execute("SELECT flavor_name, name, id, set_code, collector_number FROM cards WHERE flavor_name != '' "
                                     "ORDER BY released_at DESC").fetchall()
            self._alts = [tuple(r[:3]) for r in rows]
            namesearch.ALT_NAMES = {f"{r[3]}|{r[4]}".lower(): r[0] for r in rows}
        self.rotating = self._rotating_sets() if "legal" in present and "set_type" in present else None
        self.set_sizes: dict[str, set[int]] = {}
        if has("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'set_info'"):
            for code, size in self._con.execute("SELECT set_code, printed_size FROM set_info WHERE printed_size > 0"):
                self.set_sizes.setdefault(code.lower(), set()).add(int(size))

    def sets(self) -> list[dict]:
        """Every set in the catalog, newest first: for the set picker (type a name or a code)."""
        st = ("set_type" if self._con.execute("SELECT 1 FROM pragma_table_info('cards') WHERE name = 'set_type'").fetchone() else "''")
        rows = self._con.execute(f"SELECT set_code, MAX(set_name), MAX({st}), MAX(released_at), COUNT(*) FROM cards "
                                 "WHERE layout IS NULL OR layout NOT IN ('token','double_faced_token','token_back','emblem') "
                                 "GROUP BY set_code ORDER BY MAX(released_at) DESC").fetchall()
        return [{"code": r[0].upper(), "name": r[1] or r[0].upper(), "type": r[2] or "", "released": (r[3] or "")[:10], "cards": r[4]} for r in rows]

    def _read(self, r) -> CardInfo:
        info = self._read_base(r)
        info.extra = {EXTRA_COLS[k]: _extra_value(k, v) for k, v in zip(self._extra, r[24:]) if v not in (None, "")}
        if self.rotating is not None:
            info.extra["rotatesNext"] = info.set_code.lower() in self.rotating and "standard" in (info.legal or "")
        return info

    def _rotating_sets(self, n: int = 4) -> set | None:
        """The oldest Standard-legal main sets: the ones that rotate out next (a best guess from the catalog's
        legality data; Wizards announces the actual date)."""
        try:
            rows = self._con.execute("SELECT set_code, MIN(released_at) FROM cards WHERE legal LIKE '%standard%' AND "
                                     "set_type IN ('expansion', 'core') GROUP BY set_code ORDER BY MIN(released_at)").fetchall()
        except sqlite3.Error:
            return None
        return {r[0].lower() for r in rows[:n]} if rows else None

    @staticmethod
    def _read_base(r) -> CardInfo:
        s = lambda v: "" if v is None else str(v)
        f = lambda v: None if v is None else float(v)
        return CardInfo(r[0], r[1], r[2], r[3], r[4], s(r[5]), s(r[6]), s(r[7]), s(r[8]), s(r[9]), f(r[10]), f(r[11]),
                        f(r[12]), s(r[13]), s(r[14]), s(r[15]), s(r[16]), s(r[17]) or "en",
                        s(r[18]) if len(r) > 18 else "", s(r[19]) if len(r) > 19 else "", s(r[20]) if len(r) > 20 else "",
                        f(r[21]) if len(r) > 21 else None, None if len(r) < 23 or r[22] is None else bool(r[22]),
                        None if len(r) < 24 or r[23] is None else s(r[23]))

    def get_many(self, ids) -> dict[str, CardInfo]:
        ids = list(ids)
        if not ids:
            return {}
        q = f"SELECT {self._cols} FROM cards WHERE id IN ({','.join('?' * len(ids))})"
        return {c.id: c for c in map(self._read, self._con.execute(q, ids))}

    def get(self, cid: str) -> CardInfo | None:
        return self.get_many([cid]).get(cid)

    def printings_of(self, name: str) -> list[CardInfo]:
        return [self._read(r) for r in self._con.execute(
            f"SELECT {self._cols} FROM cards WHERE name = ? ORDER BY released_at", (name,))]

    def _alt_hits(self, text: str) -> list[tuple]:
        """Printings whose alternate name fits the text better than the card's real name, best first."""
        hits = [(r, a) for a in self._alts if (r := namesearch.name_rank(a[0], text)) < namesearch.name_rank(a[1], text)]
        return [a for _, a in sorted(hits, key=lambda x: x[0])]

    def search_names(self, text: str, limit: int = 12) -> list[CardInfo]:
        """One printing per card name, plus every printing with that alternate name on it (Barrow-Downs for Bojuka Bog)."""
        text = (text or "").strip()
        if not text:
            return []
        alts = self._alt_hits(text)
        if not alts and self._alts and not self._con.execute(f"SELECT 1 FROM cards WHERE {NAMES_LIKE} LIMIT 1", (f"%{text}%",)).fetchone():
            close = self._loose_names(text, limit)            # misspelled: it may be an alternate name
            alts = [a for n in close for a in self._alts if a[0] == n]
        found = self.get_many([a[2] for a in alts[:limit]])
        out = [found[a[2]] for a in alts[:limit] if a[2] in found]
        names = [c for c in self._search_real(text, limit) if c.id not in found]
        first = [c for c in names if namesearch.name_rank(c.name, text) == 0]        # a card really called that stays on top
        return (first + out + [c for c in names if c not in first])[:limit]

    def _search_real(self, text: str, limit: int) -> list[CardInfo]:
        out, seen = [], set()
        for r in self._con.execute(f"SELECT {self._cols} FROM cards WHERE {NAMES_LIKE} ORDER BY (name LIKE ?) DESC, "
                                   "length(name), released_at DESC", (f"%{text}%", f"{text}%")):
            c = self._read(r)
            if c.name.lower() not in seen:
                seen.add(c.name.lower())
                out.append(c)
                if len(out) >= limit:
                    break
        if not out:
            out = [ps[-1] for n in self._loose_names(text, limit) if (ps := self.printings_of(n))]
        return out

    def _loose_names(self, text: str, limit: int) -> list[str]:
        """Names typed without their apostrophe or accents, else the closest ones to a misspelled name."""
        if self._names is None:
            self._names = [r[0] for r in self._con.execute("SELECT DISTINCT name FROM cards WHERE layout IS NULL OR layout NOT IN "
                                                           "('token','double_faced_token','token_back','emblem','art_series')")]
            self._names += sorted({a[0] for a in self._alts} - set(self._names))
        if self._loose[0] != (text, limit):       # one search can ask twice
            self._loose = (text, limit), namesearch.find(text, self._names, limit) or namesearch.close_names(text, self._names, limit)
        return list(self._loose[1])

    def rulings(self, oracle_id: str) -> list[dict]:
        try:
            rows = self._con.execute("SELECT published, source, comment FROM rulings WHERE oracle_id = ? ORDER BY published", (oracle_id,))
            return [{"date": r[0], "source": r[1], "text": r[2]} for r in rows]
        except sqlite3.Error:                     # an older catalog has no rulings table
            return []

    def name_suggest(self, text: str, limit: int = 10) -> list[str]:
        """Card names for autocomplete: names that start with the text first, then names containing it."""
        text = (text or "").strip()
        if len(text) < 2:
            return []
        rows = self._con.execute(f"SELECT DISTINCT name FROM cards WHERE {NAMES_LIKE} AND (layout IS NULL OR layout NOT IN "
                                 "('token','double_faced_token','token_back','emblem','art_series')) "
                                 "ORDER BY (name LIKE ?) DESC, length(name), name LIMIT ?", (f"%{text}%", f"{text}%", limit))
        names = [r[0] for r in rows] + [a[1] for a in self._alt_hits(text)]                    # Barrow-Downs suggests Bojuka Bog
        if not names:
            real = {a[0]: a[1] for a in self._alts}
            names = [real.get(n, n) for n in self._loose_names(text, limit)]
        return list(dict.fromkeys(names))[:limit]

    def type_words(self) -> dict:
        """Every card type/supertype and subtype in the catalog (for the type pickers)."""
        types, subs = set(), set()
        for (tl,) in self._con.execute("SELECT DISTINCT type_line FROM cards WHERE type_line IS NOT NULL"):
            for face in tl.split(" // "):
                left, _, right = face.partition("—")
                types.update(w for w in left.split() if w[:1].isupper())
                subs.update(w for w in right.replace("’", "'").split() if w[:1].isupper())
        return {"types": sorted(types), "subtypes": sorted(subs)}


# ------------------------------------------------------------------------------------------------ name index
_SPACES = re.compile(" {2,}")


def normalize(s: str) -> str:
    """Lowercase, Æ -> ae, accents and punctuation removed, single spaces (CardIndex.Normalize)."""
    s = unicodedata.normalize("NFD", s.replace("Æ", "Ae").replace("æ", "ae"))
    out = []
    for ch in s:
        if unicodedata.category(ch) == "Mn":
            continue
        c = ch.lower()
        if len(c) == 1 and ("a" <= c <= "z" or "0" <= c <= "9" or c == " "):
            out.append(c)
    return _SPACES.sub(" ", "".join(out)).strip()


def similarity(a: str, b: str) -> float:
    """2 * LCS / (len a + len b), same as rapidfuzz's fuzz.ratio / 100."""
    if not a and not b:
        return 1.0
    return 2.0 * LCSseq.similarity(a, b) / (len(a) + len(b))


def collector_key(set_code: str, number: str) -> str:
    return set_code.lower() + "|" + number.lower().lstrip("0")


@dataclass(frozen=True, slots=True)
class PrintingKey:
    id: str
    name: str = ""
    set_code: str = ""
    number: str = ""
    layout: str = ""
    set_type: str = ""
    border_color: str = ""
    release_year: int = 0
    lang: str = "en"
    stamped: bool = False                # the promo pack version of a regular card (see promo.py)
    frame: str = ""
    serialized: bool = False             # one of a few hundred, otherwise looks like the regular one

    @property
    def old_frame(self) -> bool:
        return self.frame in ("1993", "1997", "")

    @property
    def is_unlikely(self) -> bool:
        return self.serialized or self.set_type == "memorabilia" or self.set_code in ("sum", "ath", "brb", "btd", "dkm")


NOT_REAL_CARDS = {"token", "double_faced_token", "emblem", "art_series"}


class CardIndex:
    def __init__(self, db_path: str):
        con = _connect(db_path)
        has_lang = con.execute("SELECT 1 FROM pragma_table_info('cards') WHERE name = 'lang'").fetchone() is not None
        rows = con.execute("SELECT id, name, set_code, collector_number, layout, set_type, border_color, released_at"
                           + (", lang" if has_lang else ", 'en'") + ", promo_types, frame FROM cards")
        self.by_name: dict[str, list[PrintingKey]] = {}
        self.by_collector: dict[str, list[PrintingKey]] = {}
        self.by_id: dict[str, PrintingKey] = {}
        self.by_set: dict[str, list[PrintingKey]] = {}
        n = 0
        one = sys.intern                  # the same few names, sets and frames over and over: each text kept once
        for r in rows:
            rel = r[7] or ""
            year = int(rel[:4]) if len(rel) >= 4 and rel[:4].isdigit() else 0
            p = PrintingKey(r[0], one(r[1]), one(r[2]), one(r[3]), one(r[4] or ""), one(r[5] or ""), one(r[6] or ""), year, one(r[8] or "en"),
                            "stamped" in (r[9] or "") and r[3].endswith("p") and promo.printed(r[2], r[3])[0] != r[2], one(r[10] or ""), "serialized" in (r[9] or ""))
            n += 1
            self.by_id[p.id] = p
            if p.layout not in NOT_REAL_CARDS and p.lang == "en":
                faces = p.name.split(" // ") + [p.name]
                for face in dict.fromkeys(faces):
                    key = normalize(face)
                    if key:
                        self.by_name.setdefault(key, []).append(p)
            self.by_set.setdefault(p.set_code.lower(), []).append(p)
            self.by_collector.setdefault(collector_key(p.set_code, p.number), []).append(p)
        con.close()
        self.count = n
        names = list(self.by_name)
        # Fuzzy matching goes through names by length, then in catalog order (the C# loop): the first best wins.
        order = sorted(range(len(names)), key=lambda i: (len(names[i]), i))
        self._names = [names[i] for i in order]
        self._lens = np.array([len(x) for x in self._names])

    def by_id_get(self, cid: str) -> PrintingKey | None:
        return self.by_id.get(cid)

    def printings_in_set(self, code: str) -> list[PrintingKey]:
        return self.by_set.get(code.lower(), [])

    def printings_of_name(self, key: str) -> list[PrintingKey]:
        return self.by_name.get(key, [])

    def printings_at(self, set_code: str, number: str) -> list[PrintingKey]:
        return self.by_collector.get(collector_key(set_code, number), [])

    def versions(self, p: PrintingKey) -> list[PrintingKey]:
        """Every version that prints the same name, set code and number: regular, promo pack, prerelease. Only this one without a regular."""
        s, n = promo.printed(p.set_code, p.number)
        fits = lambda x: x.name == p.name and x.lang == p.lang
        plain = [x for x in self.printings_at(s, n) if fits(x)]
        return plain + [x for x in self.printings_at("p" + s, n + "p") + self.printings_at("p" + s, n + "s") if fits(x)] if plain else [p]

    def match_name(self, text: str, min_score: float = 0.8):
        q = normalize(text)
        if len(q) < 3:
            return None
        if q in self.by_name:
            return q, 1.0
        import math
        lo = int(math.ceil(len(q) * min_score / (2 - min_score)))
        hi = int(math.floor(len(q) * (2 - min_score) / min_score))
        a, b = np.searchsorted(self._lens, lo, "left"), np.searchsorted(self._lens, hi, "right")
        if a >= b:
            return None
        cand = self._names[a:b]
        lcs = cdist([q], cand, scorer=LCSseq.similarity, dtype=np.int32)[0]
        scores = 2.0 * lcs / (len(q) + self._lens[a:b])
        i = int(np.argmax(scores))                         # first maximum, like the C# "s > best" loop
        if scores[i] > min_score:
            return cand[i], float(scores[i])
        return None


# ------------------------------------------------------------------------------------------------ fingerprints
class FingerprintIndex:
    def __init__(self, bin_path: str, ids_path: str, dim: int):
        ids = [l for l in open(ids_path, encoding="utf-8").read().splitlines() if l]
        v = np.memmap(bin_path, dtype="<f2", mode="r").astype(F32)      # not read into memory twice
        if v.size != len(ids) * dim:
            raise ValueError(f"Fingerprint file has {v.size // max(dim, 1)} rows but {len(ids)} ids")
        self.ids = ids
        self.vectors = v.reshape(len(ids), dim)
        self.row = {cid: i for i, cid in enumerate(ids)}
        self.dim = dim

    def contains(self, cid: str) -> bool:
        return cid in self.row

    def similarity(self, q: np.ndarray, cid: str) -> float:
        r = self.row.get(cid)
        return 0.0 if r is None else float(np.dot(self.vectors[r], q))

    def search(self, q: np.ndarray, k: int = 5) -> list[tuple[str, float]]:
        scores = self.vectors @ q
        k = min(k, len(scores))
        top = np.argpartition(-scores, k - 1)[:k]
        top = top[np.lexsort((top, -scores[top]))]
        return [(self.ids[i], float(scores[i])) for i in top]


class Fingerprinter:
    """RGB, bicubic resize, /255, (x - mean) / std, CHW: must match catalog-builder/builder/fingerprints.py."""

    def __init__(self, model_path: str, info: dict, threads: int):
        o = ort.SessionOptions()
        o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        o.intra_op_num_threads = threads
        lighter(o)
        self._s = ort.InferenceSession(model_path, o, providers=["CPUExecutionProvider"])
        self.w, self.h = int(info.get("width", 224)), int(info.get("height", 308))
        self.mean = np.array(info.get("mean", [0.485, 0.456, 0.406]), F32)
        self.std = np.array(info.get("std", [0.229, 0.224, 0.225]), F32)
        self.input = info.get("input_name", "image")
        self.dim = int(info.get("dim", 384))

    def embed_batch(self, cards) -> np.ndarray:
        batch = []
        for c in cards:
            r = cv2.resize(c, (self.w, self.h), interpolation=cv2.INTER_CUBIC)
            rgb = r[:, :, ::-1].astype(F32)
            batch.append(((rgb / F32(255) - self.mean) / self.std).transpose(2, 0, 1))
        out = self._s.run(None, {self.input: np.ascontiguousarray(np.stack(batch))})[0]
        return out[:, :self.dim].astype(F32)
