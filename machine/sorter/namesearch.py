"""Finding cards by a typed name, forgiving about apostrophes, accents, spaces and small typing mistakes. The same rules
as NameSearch.cs (Windows app) and nameRank / closeNames in app/js/cards.js: change them together. All three run the
cases in tools/app-check/typo_cases.json."""
from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

try:                                              # much faster over the whole catalog; the machine has it, a bare PC may not
    from rapidfuzz.distance import OSA
except ImportError:
    OSA = None

NOT_IN_NAME = 7
_NO = 9


def words(s: str) -> str:
    """Lower case, accents off, punctuation as spaces: "Witch-king" -> "witch king"."""
    s = unicodedata.normalize("NFKD", (s or "").lower().replace("æ", "ae"))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", "".join(c for c in s if not unicodedata.combining(c))).split())


def tight(s: str) -> str:
    """The same with apostrophes dropped instead: "Gaea's" -> "gaeas"."""
    return words(re.sub("['‘’]", "", s or ""))


@lru_cache(maxsize=60000)
def _forms(name: str):
    faces, t = name.split(" // "), tight(name)
    parts = t.split()
    return (words(name), [words(f) for f in faces], t, [tight(f) for f in faces], parts,
            [tight(f).replace(" ", "") for f in faces], ["".join(parts[i:]) for i in range(len(parts))] or [""])


@lru_cache(maxsize=64)
def _typed(q: str):
    t = tight(q)
    return words(q), t, t.replace(" ", "")


def _fit(t: str, full: str, faces: list[str]) -> int:
    if full == t:
        return 0
    if t in faces:
        return 1
    if any(f.startswith(t + " ") for f in faces):
        return 2
    if any(f.startswith(t) for f in faces):
        return 3
    if f" {t} " in f" {full} ":
        return 4
    return 5 if f" {t}" in f" {full}" else 6 if t in full else NOT_IN_NAME


def name_rank(name: str, q: str) -> int:
    """How well a card's name fits a search, best first: 0 the name, 1 one face of it, 2 starts with it as whole words,
    3 starts with it, 4 whole words inside, 5 a word starts with it, 6 anywhere, 7 not in the name (found by its set, a
    tag...)."""
    norm, t, run = _typed(q or "")
    if not norm:
        return NOT_IN_NAME
    n_norm, n_faces, n_tight, t_faces, _, runs, starts = _forms(name or "")
    best = min(_fit(norm, n_norm, n_faces), _fit(t, n_tight, t_faces) if t else NOT_IN_NAME)
    if best <= 1 or len(run) < 5:
        return best
    return min(best, 0 if starts[0] == run else 1 if run in runs else 3 if any(x.startswith(run) for x in runs)
               else 5 if any(x.startswith(run) for x in starts) else NOT_IN_NAME)


ALT_NAMES: dict[str, str] = {}
"""Alternate names printed on special versions, by printing: "ltc|358" -> Barrow-Downs (really Bojuka Bog). Filled in when
the card catalog loads; empty with catalogs from before Dec 2026."""


def alt_of(set_code, number) -> str:
    return ALT_NAMES.get(f"{set_code or ''}|{number or ''}".lower(), "")


def card_rank(name: str, set_code: str, number: str, q: str) -> int:
    """name_rank by the card's real name or the alternate one printed on it, whichever fits better."""
    r, alt = name_rank(name, q), alt_of(set_code, number)
    return min(r, name_rank(alt, q)) if alt else r


def find(q: str, names, limit: int = 30) -> list[str]:
    """The names that have the typed text in them, best match first (then shortest)."""
    hits = [(r, len(n), n) for n in names if (r := name_rank(n, q)) < NOT_IN_NAME]
    return [n for _, _, n in sorted(hits)[:limit]]


def close_names(q: str, names, limit: int = 30) -> list[str]:
    """Names that almost match typed text, closest first, for when nothing has it as typed: "gaeas youch" -> Gaea's Touch.
    Every typed word must be in the name with at most 1 mistake (2 from 8 letters on, none under 3). Empty when some name
    does match as typed."""
    typed = tight(q)
    ws = typed.split()
    if not ws or len(words(q)) < 3 or any(name_rank(n, q) < NOT_IN_NAME for n in names):
        return []
    known: list[dict] = [{} for _ in ws]

    def cost(i: int, x: str) -> float:
        c = known[i].get(x)
        if c is not None:
            return c
        w = ws[i]
        most = 2 if len(w) >= 8 else 1 if len(w) >= 4 or (len(w) == 3 and len(ws) > 1 and w[0] == x[0]) else 0
        c = 0 if x == w else 0.1 if x.startswith(w) else typos(w, x, most) if most else _NO
        if c > most > 0 and i == len(ws) - 1 and len(x) > len(w):          # still typing the last word
            c = typos(w, x[:len(w)], most) + 0.5
        known[i][x] = c = _NO if c > most + 0.5 else c
        return c

    hits = []
    for n in names:
        total = 0
        for i in range(len(ws)):
            total += min((cost(i, x) for x in _forms(n)[4]), default=_NO)
            if total >= _NO:
                break
        if total <= (3 if len(ws) > 2 else 2.5):
            hits.append((total, n))
    if not hits:                                                           # spaces in the wrong place too: "lightnigbolt"
        run = "".join(ws)
        most = 2 if len(run) > 8 else 1 if len(run) > 5 else 0
        if most:
            hits = [(c, n) for n in names if (c := min(typos(run, x, most) for x in _forms(n)[5])) <= most]
    if not hits:
        return []
    best = min(c for c, _ in hits)
    hits = sorted((c, abs(len(_forms(n)[2]) - len(typed)), n) for c, n in hits if c <= best + 1)
    return [n for _, _, n in hits[:limit]]


def typos(a: str, b: str, most: int) -> int:
    """Typing mistakes between two words: letters missing, added, wrong, or two swapped. Stops counting past most."""
    if abs(len(a) - len(b)) > most:
        return most + 1
    if OSA:
        return OSA.distance(a, b, score_cutoff=most)
    before, last = [], list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        row = [i]
        for j in range(1, len(b) + 1):
            v = min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] != b[j - 1]))
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                v = min(v, before[j - 2] + 1)
            row.append(v)
        if min(row) > most:
            return most + 1
        before, last = last, row
    return last[-1]
