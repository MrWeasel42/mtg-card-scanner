"""Bin rules: the same rules as the Windows app (src/CardScanner.Core/Sorting/BinSorter.cs), so a setup made on
either one sorts the same way.

Bins are numbered from the feeder. Bins are tried in order (bin 1 first); the first bin whose rule fits gets the
card. The last bin in use is the end of the line: it takes Flagged cards and anything no other bin takes.

A setup is plain JSON (also what the Windows app saves):
    {"binsInUse": 3, "by": "Price", "priceBreaks": [1, 5, 10, 25, 50], "alphaRanges": ["A-F", ...],
     "setGroups": [], "rules": [ {rule for bin 1}, {bin 2}, ..., null, ... ]}
A rule: {"kind": "Price"|"Color"|"Letters"|"Rarity"|"Set"|"Type"|"ManaValue"|"Foil"|"Released"|"SetType"|"Legal"|
                  "Reserved"|"Language"|"Copies"|"List"|"Overflow"|"Anything"|"Deck", "name": "", "min": 1, "max": 5,
         "colors": ["W", "U"], "letters": "A-F, Q", "rarities": ["rare"], "sets": ["MH3"], "types": ["Creature"],
         "finishes": ["foil"], "setTypes": ["masters"], "formats": ["modern"], "languages": ["ja", "de"], "dupeBy": "exact"|"name",
         "deckList": "4 Lightning Bolt\n1 Sol Ring (CMM) 400", "exactPrinting": false,   (Deck: see parse_deck)
         "deckId": "", "deckName": "", "deckMissing": false,   (deckList is this deck from the Decks page: see use_decks)
         "not": false,        # the rule fits when the conditions below do NOT (a "False" bin)
         "trump": false,      # tried before every other bin, whatever its number
         "limit": null,       # lot size: the bin takes this many, then it is full (Empty bin starts it again)
         "also": [cond, ...], # every one of these must fit as well (AND); a cond is a rule's fields + "not"
         "orGroups": [[cond, ...], ...]}   # or any one of these groups (each group is an AND)
Extra setup keys: scanOnly, missingPrice, conditionPricing, conditionMultipliers, alertAbove, watch (and watchDeckId / Name / Missing), defaultCondition,
siftMin / thenBy (the "Sift" preset).
"""
from __future__ import annotations

import copy
import functools
import json
import re
import unicodedata

MAX_BINS = 10
SORT_BY = ["Price", "Color", "Type", "Alphabet", "Rarity", "Set", "Mana value", "Finish", "Sift"]   # preset menu order
KINDS = ["Price", "Color", "Letters", "Rarity", "Set", "Type", "ManaValue", "Foil", "Released", "SetType", "Legal",
         "Reserved", "Language", "GameChanger", "Banned", "Treatment", "Rotation", "Copies", "List", "Overflow", "Anything", "Deck"]
TREATMENTS = [("borderless", "Borderless"), ("showcase", "Showcase"), ("extendedart", "Extended art"), ("fullart", "Full art"),
              ("retro", "Retro / old frame"), ("serialized", "Serialized"), ("promo", "Promo (stamped, prerelease…)"),
              ("inverted", "Inverted"), ("etchedframe", "Etched frame"), ("textless", "Textless")]
TREATMENT_CODES = [c for c, _ in TREATMENTS]
LANGUAGES = [("en", "English"), ("ja", "Japanese"), ("de", "German"), ("fr", "French"), ("es", "Spanish"), ("it", "Italian"),
             ("pt", "Portuguese"), ("ru", "Russian"), ("ko", "Korean"), ("zhs", "Chinese (Simplified)"), ("zht", "Chinese (Traditional)"),
             ("other", "Other (Hebrew, Latin, ...)")]
LANGUAGE_CODES = [c for c, _ in LANGUAGES]
FINISH_NAMES = ["nonfoil", "foil", "etched"]
FORMAT_NAMES = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper"]
SET_TYPE_NAMES = ["core", "expansion", "masters", "commander", "draft_innovation", "funny", "promo", "token", "memorabilia"]
CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"]
CONDITION_MULTIPLIERS = {"Near Mint": 1.0, "Lightly Played": 0.85, "Moderately Played": 0.7, "Heavily Played": 0.5, "Damaged": 0.35}
COLOR_CODES = ["W", "U", "B", "R", "G", "M", "C", "L"]
COLOR_NAMES = ["White", "Blue", "Black", "Red", "Green", "Multicolor", "Colorless", "Lands"]
RARITY_CODES = ["common", "uncommon", "rare", "mythic", "special"]
TYPE_NAMES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle"]


# Share of all paper Magic printings by first letter of the name (Scryfall, Nov 2026), in %. Alphabetical bins are
# split so each gets about the same number of cards; the machine's own scanned cards are mixed in as they build up.
LETTER_SHARE = {"A": 5.56, "B": 5.49, "C": 6.92, "D": 5.61, "E": 3.49, "F": 5.07, "G": 5.03, "H": 3.16, "I": 3.2,
                "J": 1.15, "K": 2.47, "L": 3.11, "M": 6.37, "N": 2.11, "O": 2.01, "P": 5.09, "Q": 0.35, "R": 5.0,
                "S": 13.18, "T": 7.29, "U": 1.46, "V": 2.39, "W": 3.39, "X": 0.09, "Y": 0.46, "Z": 0.54}
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def balanced_cuts(w: list, groups: int) -> list[tuple[int, int]]:
    """Cuts w into `groups` runs (start, end) in order, keeping the biggest run's total as small as possible."""
    n = len(w)
    groups = max(1, min(groups, n))
    pre = [0.0]
    for x in w:
        pre.append(pre[-1] + x)
    INF = float("inf")
    # best[k][i]: smallest possible biggest group, splitting the first i items into k groups
    best = [[INF] * (n + 1) for _ in range(groups + 1)]
    cut = [[0] * (n + 1) for _ in range(groups + 1)]
    best[0][0] = 0.0
    for k in range(1, groups + 1):
        for i in range(k, n + 1):
            for j in range(k - 1, i):
                v = max(best[k - 1][j], pre[i] - pre[j])
                if v < best[k][i] - 1e-9:
                    best[k][i], cut[k][i] = v, j
    out, i = [], n
    for k in range(groups, 0, -1):
        j = cut[k][i]
        out.append((j, i))
        i = j
    return out[::-1]


def alpha_split(groups: int, counts: dict | None = None) -> list[str]:
    """A-Z cut into `groups` runs of letters with as even a number of cards in each as possible.
    counts = cards seen per first letter on this machine; they count for more as they pile up."""
    seen = sum((counts or {}).values())
    w = [LETTER_SHARE[c] / 100 * 1000 + (counts or {}).get(c, 0) for c in LETTERS] if seen else [LETTER_SHARE[c] for c in LETTERS]
    return [LETTERS[j] if i - j == 1 else f"{LETTERS[j]}-{LETTERS[i - 1]}" for j, i in balanced_cuts(w, min(groups, 26))]


# Filling from a preset uses every bin but the end one ("sorting bins" = bins in use - 1), and picking a different
# number of bins fills them again. Price brackets for each number of sorting bins:
PRICE_LADDER = {1: [], 2: [1], 3: [1, 10], 4: [1, 5, 25], 5: [1, 5, 10, 50], 6: [1, 5, 10, 25, 50],
                7: [0.5, 1, 5, 10, 25, 50], 8: [0.5, 1, 5, 10, 25, 50, 100],
                9: [0.5, 1, 2, 5, 10, 25, 50, 100]}
# Rough share of a typical bulk pile per category, per mille (estimates, same in BinSorter.cs). With fewer bins than
# categories, neighbors are merged so no bin gets swamped; with more, the biggest (commons, uncommons, non-foils)
# get extra bins, split A-Z.
COLOR_SHARE = [140, 140, 140, 140, 140, 130, 70, 100]
RARITY_SHARE = [550, 280, 130, 30, 10]
# Card types for Fill: planeswalkers and battles are few, so they share a bin (Battle moved up next to them).
TYPE_GROUPS = [["Creature"], ["Instant"], ["Sorcery"], ["Artifact"], ["Enchantment"], ["Planeswalker", "Battle"], ["Land"]]
TYPE_SHARE = [460, 120, 100, 90, 100, 20, 110]
MANA_SHARE = [90, 120, 210, 200, 150, 100, 60, 70]     # mana value 0, 1, ..., 6, 7+
FINISH_SHARE = [800, 180, 20]


def share_plan(share: list, bins: int) -> list[tuple[int, int, int]]:
    """(first category, last category, bins it gets) for each run: categories merged when bins are short, the
    biggest ones split over several bins when there are bins to spare."""
    n, bins = len(share), max(1, bins)
    if bins < n:
        return [(j, i - 1, 1) for j, i in balanced_cuts(share, bins)]
    got = [1] * n
    for _ in range(bins - n):
        k = max(range(n), key=lambda x: (share[x] / got[x], -x))
        got[k] += 1
    return [(i, i, got[i]) for i in range(n)]


def _scaled(kind: str, field: str, codes: list, share: list, bins: int, counts: dict | None) -> list:
    """codes: one entry per category (a list = several codes in one category)."""
    rules = []
    for a, b, parts in share_plan(share, bins):
        if kind == "ManaValue":
            base = {"kind": kind, "min": a, "max": b if b < len(codes) - 1 else None}
        else:
            base = {"kind": kind, field: [x for c in codes[a:b + 1] for x in (c if isinstance(c, list) else [c])]}
        if parts == 1:
            rules.append(_rule(base))
        else:
            for rng in alpha_split(parts, counts):
                rules.append(_rule(dict(base, also=[{"kind": "Letters", "letters": rng}])))
    return rules


def _money(d: float) -> str:
    return f"${d:.0f}" if float(d) == int(d) else f"${d:.2f}".rstrip("0").rstrip(".")


SETUP_DEFAULTS = {"scanOnly": False, "missingPrice": None, "conditionPricing": False, "alertAbove": None, "watch": "",
                  "watchDeckId": "", "watchDeckName": "", "watchDeckMissing": False,
                  "defaultCondition": "Near Mint", "siftMin": 10, "thenBy": "Color", "binTargets": {}}


def default_setup(bins_in_use: int = 3) -> dict:
    s = {"binsInUse": bins_in_use, "by": "Price", "priceBreaks": [1, 5, 10, 25, 50],
         "alphaRanges": ["A-F", "G-K", "L-R", "S-Z"], "setGroups": [], "rules": [],
         "conditionMultipliers": dict(CONDITION_MULTIPLIERS), **SETUP_DEFAULTS}
    s["priceBreaks"] = list(PRICE_LADDER[max(1, min(MAX_BINS, bins_in_use) - 1)])
    s["rules"] = preset_rules(s, scaled=True)
    return s


def _num(v):
    try:
        return None if v in (None, "") else float(v)
    except (TypeError, ValueError):
        return None


def normalize(s: dict | None, bins_in_use: int | None = None) -> dict:
    """Fills in anything missing (also accepts the Windows app's PascalCase JSON)."""
    s = copy.deepcopy(s or {})
    low = {k[:1].lower() + k[1:]: v for k, v in s.items()}
    out = default_setup()
    out.update({k: v for k, v in low.items() if k in out})
    out["rules"] = [_rule(r) for r in (low.get("rules") or [])]
    if not out["rules"]:
        out["rules"] = preset_rules(out)
    out["binsInUse"] = max(2, min(MAX_BINS, int(out["binsInUse"])))
    if bins_in_use is not None:
        out = rescale(out, bins_in_use)
    out["scanOnly"] = bool(out["scanOnly"])
    out["conditionPricing"] = bool(out["conditionPricing"])
    out["missingPrice"] = _num(out["missingPrice"])
    out["alertAbove"] = _num(out["alertAbove"])
    out["siftMin"] = _num(out["siftMin"]) or 10
    if out["thenBy"] not in ("Alphabet", "Color", "Rarity", "Set", "Type", "Mana value", "Finish"):
        out["thenBy"] = "Color"
    if out["defaultCondition"] not in CONDITIONS:
        out["defaultCondition"] = "Near Mint"
    mult = dict(CONDITION_MULTIPLIERS)
    for k, v in (out.get("conditionMultipliers") or {}).items():
        if k in mult and _num(v) is not None and 0 < _num(v) <= 2:
            mult[k] = _num(v)
    out["conditionMultipliers"] = mult
    for k in ("watch", "watchDeckId", "watchDeckName"):
        out[k] = str(out[k] or "")
    out["watchDeckMissing"] = bool(out["watchDeckMissing"])
    # where each bin's cards go in the collection: {"3": {"name": "Green box", "kind": "box"}} (binders/boxes from the app)
    tg = {}
    for k, v in (out.get("binTargets") or {}).items():
        try:
            b = int(k)
        except (TypeError, ValueError):
            continue
        if isinstance(v, dict):
            v = {k2.lower(): x for k2, x in v.items()}              # the Windows app writes Name / Kind
        name = (v.get("name") if isinstance(v, dict) else v) or ""
        if 1 <= b <= out["binsInUse"] and str(name).strip():
            kind = v.get("kind") if isinstance(v, dict) else ""
            tg[str(b)] = {"name": str(name).strip()[:80], "kind": kind if kind in ("binder", "box", "trade", "list", "wishlist", "deckbox") else "box"}
    out["binTargets"] = tg
    return out


def bin_target(setup: dict | None, c: dict) -> dict | None:
    """The binder/box a sorted card goes to: its bin's target (the bin it physically dropped into), or None."""
    b = c.get("dropped") or c.get("bin")
    return ((setup or {}).get("binTargets") or {}).get(str(b)) if b else None


def _cond(r) -> dict | None:
    """One condition (a rule's own fields without the bin options)."""
    if not r:
        return None
    r = {k[:1].lower() + k[1:]: v for k, v in r.items()}
    kind = r.get("kind", "Price")
    if isinstance(kind, int):
        kind = KINDS[kind]
    if kind not in KINDS:
        kind = "Anything"
    return {"kind": kind, "min": _num(r.get("min")), "max": _num(r.get("max")),
            "colors": list(r.get("colors") or []), "letters": r.get("letters") or "",
            "rarities": list(r.get("rarities") or []), "sets": [x.upper() for x in (r.get("sets") or [])],
            "types": list(r.get("types") or []), "finishes": [x for x in (r.get("finishes") or []) if x in FINISH_NAMES],
            "setTypes": list(r.get("setTypes") or []), "formats": [x for x in (r.get("formats") or []) if x in FORMAT_NAMES],
            "languages": [x for x in (r.get("languages") or []) if x in LANGUAGE_CODES],
            "treatments": [x for x in (r.get("treatments") or []) if x in TREATMENT_CODES],
            "dupeBy": "name" if r.get("dupeBy") == "name" else "exact", "deckList": r.get("deckList") or "",
            "deckId": r.get("deckId") or "", "deckName": r.get("deckName") or "", "deckMissing": bool(r.get("deckMissing")),
            "not": bool(r.get("not"))}


def _rule(r) -> dict | None:
    if not r:
        return None
    low = {k[:1].lower() + k[1:]: v for k, v in r.items()}
    out = _cond(low)
    lim = _num(low.get("limit"))
    out.update({"name": low.get("name") or "", "exactPrinting": bool(low.get("exactPrinting")),
                "trump": bool(low.get("trump")), "limit": int(lim) if lim and lim > 0 else None,
                "also": [c for c in (_cond(x) for x in (low.get("also") or [])) if c],
                "orGroups": [g for g in ([c for c in (_cond(x) for x in grp) if c] for grp in (low.get("orGroups") or [])) if g]})
    return out


def new_rule(kind: str = "Price") -> dict:
    return _rule({"kind": kind})


def preset_rules(s: dict, letter_counts: dict | None = None, scaled: bool = False) -> list:
    """Rules for bins 1..9 from s["by"]. scaled (what Fill does): spread over every sorting bin (bins in use - 1).
    Not scaled: the old fixed layout, for setups saved before bins had their own rules."""
    by = s.get("by", "Price")
    k = max(1, min(MAX_BINS, int(s.get("binsInUse", 3))) - 1)
    rules: list = []
    if by == "Price":
        if scaled:
            s["priceBreaks"] = list(PRICE_LADDER[k])
        b = sorted({float(x) for x in s.get("priceBreaks", []) if float(x) > 0})
        if not b:
            rules.append(new_rule("Price"))
        else:
            rules.append(_rule({"kind": "Price", "max": b[0]}))
            for lo, hi in zip(b, b[1:]):
                rules.append(_rule({"kind": "Price", "min": lo, "max": hi}))
            rules.append(_rule({"kind": "Price", "min": b[-1]}))
    elif by == "Alphabet":
        # every bin but the end one gets a run of A-Z; names starting with a number go to the end bin
        s["alphaRanges"] = alpha_split(k, letter_counts)
        for r in s["alphaRanges"]:
            rules.append(_rule({"kind": "Letters", "letters": r}))
    elif by == "Color":
        if scaled:
            rules = _scaled("Color", "colors", COLOR_CODES, COLOR_SHARE, k, letter_counts)
        else:
            for c in COLOR_CODES:
                rules.append(_rule({"kind": "Color", "colors": [c]}))
    elif by == "Rarity":
        if scaled:
            rules = _scaled("Rarity", "rarities", RARITY_CODES, RARITY_SHARE, k, letter_counts)
        else:
            for r in RARITY_CODES:
                rules.append(_rule({"kind": "Rarity", "rarities": [r]}))
    elif by == "Type":
        # one bin per card type, first match wins (an Artifact Creature goes to Creature)
        if scaled:
            rules = _scaled("Type", "types", TYPE_GROUPS, TYPE_SHARE, k, letter_counts)
        else:
            for t in TYPE_NAMES:
                rules.append(_rule({"kind": "Type", "types": [t]}))
    elif by == "Mana value":
        if scaled:
            rules = _scaled("ManaValue", "", list(range(8)), MANA_SHARE, k, letter_counts)
        else:
            rules.append(_rule({"kind": "ManaValue", "max": 1}))
            for n in (2, 3, 4, 5):
                rules.append(_rule({"kind": "ManaValue", "min": n, "max": n}))
            rules.append(_rule({"kind": "ManaValue", "min": 6}))
    elif by == "Finish":
        if scaled:
            rules = _scaled("Foil", "finishes", FINISH_NAMES, FINISH_SHARE, k, letter_counts)
        else:
            for f in FINISH_NAMES:
                rules.append(_rule({"kind": "Foil", "finishes": [f]}))
    elif by == "Sift":
        # the valuable cards come out first (bin 1, whatever else would take them), the rest are sorted by thenBy
        lo = _num(s.get("siftMin")) or 10
        rules.append(_rule({"kind": "Price", "min": lo, "trump": True, "name": f"Sift: {_money(lo)} and up"}))
        then = s.get("thenBy") if s.get("thenBy") in ("Alphabet", "Color", "Rarity", "Set", "Type", "Mana value", "Finish") else "Color"
        sub = dict(s, by=then, binsInUse=max(2, int(s.get("binsInUse", 3)) - 1))
        rules.extend(preset_rules(sub, letter_counts, scaled)[:MAX_BINS - 2])
        s["alphaRanges"] = sub.get("alphaRanges", s.get("alphaRanges"))
    elif by == "Set":
        for g in s.get("setGroups", []):
            codes = []
            for x in g.replace(";", ",").replace("/", ",").replace(" ", ",").split(","):
                if x.strip() and x.strip().upper() not in codes:
                    codes.append(x.strip().upper())
            if codes:
                rules.append(_rule({"kind": "Set", "sets": codes}))
        rules.append(_rule({"kind": "Anything", "name": "Other sets"}))
    return rules[:MAX_BINS - 1]


def apply_preset(s: dict, by: str, letter_counts: dict | None = None) -> dict:
    s = copy.deepcopy(s)
    s["by"] = by
    s["rules"] = preset_rules(s, letter_counts, scaled=True)
    return s


def _trimmed(rules: list) -> list:
    out = [_rule(r) for r in (rules or [])][:MAX_BINS - 1]
    while out and out[-1] is None:
        out.pop()
    return out


def is_preset(s: dict, letter_counts: dict | None = None) -> bool:
    """Are the bins still exactly what Fill made for this many bins (nothing edited by hand)?"""
    if s.get("by") == "Set" or not s.get("rules"):
        return False
    return _trimmed(s["rules"]) == _trimmed(apply_preset(s, s.get("by", "Price"), letter_counts)["rules"])


def rescale(s: dict, bins_in_use: int, letter_counts: dict | None = None) -> dict:
    """A different number of bins: bins filled from a preset are filled again to use them all; bins set up by
    hand are left as they are (any past the end bin just aren't used)."""
    s = copy.deepcopy(s)
    n = max(2, min(MAX_BINS, int(bins_in_use)))
    if n != int(s.get("binsInUse", n)) and is_preset(s, letter_counts):
        s["binsInUse"] = n
        return apply_preset(s, s.get("by", "Price"), letter_counts)
    s["binsInUse"] = n
    return s


def effective_rules(s: dict) -> list:
    rules = list(s.get("rules") or preset_rules(s))[:MAX_BINS - 1]
    return rules + [None] * (MAX_BINS - 1 - len(rules))


def letter_ranges(letters: str) -> list[str]:
    out = []
    for part in letters.upper().replace(";", ",").replace(" ", ",").split(","):
        p = "".join(ch for ch in part if ch.isalpha() or ch in "-#")
        if p:
            out.append(p)
    return out


def _range_text(lo, hi, fmt) -> str:
    if lo is None and hi is None:
        return "any"
    if lo is None:
        return f"up to {fmt(hi)}"
    if hi is None:
        return f"{fmt(lo)}+"
    return fmt(lo) if lo == hi else f"{fmt(lo)}–{fmt(hi)}"


def _int(v) -> str:
    return str(int(v))


def describe_cond(r: dict) -> str:
    """Words for one condition (without the rule's name / lot size)."""
    k = r["kind"]
    if k == "Price":
        lo, hi = r.get("min"), r.get("max")
        if lo is None and hi is None:
            return "Any price"
        if lo is None:
            return f"Up to {_money(hi)}"
        if hi is None:
            return f"Over {_money(lo)}"
        return f"{_money(lo)}–{_money(hi)[1:]}"
    if k == "Color":
        cs = [COLOR_NAMES[i] for i, c in enumerate(COLOR_CODES) if c in r["colors"]]
        return " + ".join(cs) if cs else "No colors picked"
    if k == "Letters":
        parts = ["Numbers / symbols" if x == "#" else (f"{x[0]}–{x[2]}" if len(x) == 3 else x) for x in letter_ranges(r["letters"])]
        return ", ".join(parts) if parts else "No letters set"
    if k == "Rarity":
        rs = ["Special / bonus" if x == "special" else x.capitalize() for x in RARITY_CODES if x in r["rarities"]]
        return " + ".join(rs) if rs else "No rarity picked"
    if k == "Set":
        return ", ".join(x.upper() for x in r["sets"]) if r["sets"] else "No sets listed"
    if k == "Type":
        ts = [t for t in TYPE_NAMES if t in r["types"]] + [t for t in r["types"] if t not in TYPE_NAMES]
        return " + ".join(ts) if ts else "No types picked"
    if k == "ManaValue":
        return "Mana value " + _range_text(r.get("min"), r.get("max"), _int)
    if k == "Foil":
        names = {"nonfoil": "Non-foil", "foil": "Foil", "etched": "Etched foil"}
        fs = [names[f] for f in FINISH_NAMES if f in r.get("finishes", [])]
        return " + ".join(fs) if fs else "No finish picked"
    if k == "Released":
        return "Released " + _range_text(r.get("min"), r.get("max"), _int)
    if k == "SetType":
        return " + ".join(t.replace("_", " ").capitalize() for t in r.get("setTypes", [])) + " sets" if r.get("setTypes") else "No set type picked"
    if k == "Legal":
        return "Legal in " + ", ".join(f.capitalize() for f in r.get("formats", [])) if r.get("formats") else "No format picked"
    if k == "Reserved":
        return "Reserved List"
    if k == "GameChanger":
        return "Commander Game Changers"
    if k == "Banned":
        return "Banned in " + ", ".join(f.capitalize() for f in r.get("formats", [])) if r.get("formats") else "No format picked"
    if k == "Treatment":
        names = dict(TREATMENTS)
        ts = [names[x] for x in TREATMENT_CODES if x in r.get("treatments", [])]
        return " + ".join(ts) if ts else "No treatment picked"
    if k == "Rotation":
        return "Standard: next sets to rotate"
    if k == "Language":
        names = dict(LANGUAGES)
        ls = [names[x] for x in LANGUAGE_CODES if x in r.get("languages", [])]
        return " + ".join(ls) if ls else "No language picked"
    if k == "Copies":
        lo, hi = r.get("min"), r.get("max")
        what = "same name" if r.get("dupeBy") == "name" else "same printing"
        if (lo, hi) == (None, 0) or (lo, hi) == (0, 0):
            return f"First copy ({what})"
        if hi is None:
            return f"Copy {_int((lo or 0) + 1)}+ ({what})"
        return f"Copies {_int((lo or 0) + 1)}–{_int(hi + 1)} ({what})"
    if k == "List":
        d = parse_deck(r.get("deckList"))
        if r.get("deckId"):
            return _deck_label(r, d)
        return f"On list ({len(d)} cards)" if d else "Empty card list"
    if k == "Overflow":
        return "Overflow"
    if k == "Deck":
        d = parse_deck(r.get("deckList"))
        if r.get("deckId"):
            return _deck_label(r, d)
        return f"Deck ({sum(e['qty'] for e in d)} cards)" if d else "Empty deck list"
    return "Everything else"


def describe(r: dict | None) -> str:
    if r is None:
        return "(empty)"
    name = (r.get("name") or "").strip()
    if name:
        text = name
    else:
        main = describe_cond(r)
        text = ("Not " if r.get("not") and r["kind"] not in ("Anything",) else "") + main
        for x in r.get("also") or []:
            text += " and " + ("not " if x.get("not") else "") + describe_cond(x)
        for g in r.get("orGroups") or []:
            text += " or " + " and ".join(("not " if x.get("not") else "") + describe_cond(x) for x in g)
    if r.get("limit"):
        text += f" · lot of {r['limit']}"
    return text


def flagged_bin(s: dict) -> int:
    return max(1, min(MAX_BINS, int(s["binsInUse"])))


def catches_all(s: dict) -> bool:
    """A bin before the end takes every card left over ("Everything else" with no lot size and no AND), so the end
    bin only gets the Flagged cards."""
    rules = effective_rules(s)
    end = flagged_bin(s)
    return any(r and r["kind"] == "Anything" and not r.get("limit") and not r.get("also") for r in rules[:end - 1])


def has_spare_bin(s: dict, b: int, full) -> bool:
    """Bin b is full but its cards can go on to another bin with the same rule that isn't (so no need to stop)."""
    rules = effective_rules(s)
    end = flagged_bin(s)
    if b >= end or not rules[b - 1]:
        return False
    return any(o != b and o not in full for o in shared_bins(rules, b - 1, end))


def end_label(s: dict) -> str:
    return "Flagged" if catches_all(s) else "Flagged + everything else"


def bin_labels(s: dict) -> list[str]:
    """Label for bins 1..binsInUse."""
    rules = effective_rules(s)
    end = flagged_bin(s)
    return [end_label(s) if b == end else describe(rules[b - 1]) for b in range(1, end + 1)]


def _same_rule(a: dict, b: dict) -> bool:
    """Two bins with the same rule (their names aside)."""
    key = lambda r: json.dumps({k: v for k, v in r.items() if k != "name"}, sort_keys=True)
    return key(a) == key(b)


def shared_bins(rules: list, i: int, end: int) -> list[int]:
    """Bins (1-based, before the end bin) that share bin i+1's rule: several bins with the same rule and no lot size
    fill in order, the first until it is full, then the next ("Everything else" over bins 4 to 8). A bin is full
    when its level sensor says so (the machine passes those bins in ctx["full"])."""
    r = rules[i]
    if not r or r.get("limit") or r["kind"] in ("Deck", "Overflow"):
        return [i + 1]
    return [j + 1 for j, o in enumerate(rules[:end - 1]) if o and not o.get("limit") and _same_rule(o, r)] or [i + 1]


def _name_key(name: str) -> str:
    from planner import name_key
    return name_key(name)


def first_letter(name: str) -> str:
    name = name.replace("Æ", "AE").replace("æ", "ae").replace("Œ", "OE").replace("œ", "oe")
    for ch in unicodedata.normalize("NFD", name):
        if ch.isalpha():
            return ch.upper()
        if ch.isdigit():
            return ""
    return ""


def color_index(colors: str, type_line: str) -> int:
    """0 White .. 4 Green, 5 Multicolor, 6 Colorless, 7 Lands (front face)."""
    front = (type_line or "").split(" // ")[0]
    if "land" in front.lower():
        return 7
    cs = [c for c in "WUBRG" if c in (colors or "")]
    return 6 if not cs else ("WUBRG".index(cs[0]) if len(cs) == 1 else 5)


def _in_range(c: str, r: str) -> bool:
    if not c:
        return False
    parts = [p for p in r.split("-") if p]
    if not parts:
        return False
    if len(parts[0]) > 1 or len(parts[-1]) > 1:          # prefix ranges from the full-sort planner: "SA-SH", "SOL"
        lo, hi = parts[0], parts[-1]
        return c[:len(lo)] >= lo and c[:len(hi)] <= hi
    lo, hi = parts[0][0], parts[-1][0]
    return lo <= c[:1] <= hi


def _bounds(v, r) -> bool:
    return (r.get("min") is None or v >= r["min"]) and (r.get("max") is None or v <= r["max"])


@functools.lru_cache(maxsize=64)
def _deck_names(text: str) -> tuple:
    return tuple(parse_deck(text))


def _kind_fits(r: dict, c: dict, ctx: dict) -> bool | None:
    """True / False, or None when the card doesn't carry the fact (an old catalog has no mana value): that never
    fits, not even when the condition is turned around."""
    k = r["kind"]
    if k == "Price":
        p = c.get("price")
        return None if p is None else _bounds(p, r)
    if k == "ManaValue":
        v = c.get("manaValue")
        return None if v is None else _bounds(v, r)
    if k == "Released":
        v = c.get("releasedYear")
        return None if v is None else _bounds(v, r)
    if k == "Color":
        return COLOR_CODES[color_index(c.get("colors", ""), c.get("typeLine", ""))] in r["colors"]
    if k == "Letters":
        f = first_letter(c.get("name", ""))
        key = _name_key(c.get("name", ""))
        return any((f == "" if x == "#" else (f != "" and _in_range(key, x))) for x in letter_ranges(r["letters"]))
    if k == "Rarity":
        rr = (c.get("rarity") or "").lower()
        if rr not in ("common", "uncommon", "rare", "mythic"):
            rr = "special"
        return rr in r["rarities"]
    if k == "Set":
        return (c.get("setCode") or "").upper() in [x.upper() for x in r["sets"]]
    if k == "Type":
        words = set((c.get("typeLine") or "").split(" // ")[0].replace("—", " ").lower().split())   # types and subtypes
        return any(t.lower() in words for t in r["types"])
    if k == "Foil":
        return (c.get("finish") or "nonfoil") in r.get("finishes", [])
    if k == "SetType":
        st = c.get("setType")
        return None if not st else st.lower() in [t.lower() for t in r.get("setTypes", [])]
    if k == "Legal":
        lg = c.get("legal")
        return None if lg is None else any(f in lg for f in r.get("formats", []))
    if k == "GameChanger":
        v = c.get("gameChanger")
        return None if v is None and c.get("layout") is None else bool(v)    # an old catalog can't tell
    if k == "Banned":
        b = c.get("banned")
        return None if b is None and c.get("layout") is None else any(f in (b or []) for f in r.get("formats", []))
    if k == "Treatment":
        if c.get("layout") is None and c.get("borderColor") is None:
            return None                                       # an old catalog: no frame data
        fe, pt = c.get("frameEffects") or [], c.get("promoTypes") or []
        have = {"borderless": c.get("borderColor") == "borderless", "showcase": "showcase" in fe, "extendedart": "extendedart" in fe,
                "fullart": bool(c.get("fullArt")), "retro": c.get("frame") in ("1993", "1997"), "serialized": "serialized" in pt,
                "promo": bool(set(pt) - {"boosterfun", "serialized"}) or c.get("setType") == "promo", "inverted": "inverted" in fe,
                "etchedframe": "etched" in fe, "textless": "textless" in pt or "textless" in fe}
        return any(have.get(t) for t in r.get("treatments", []))
    if k == "Rotation":
        v = c.get("rotatesNext")
        return None if v is None else bool(v)
    if k == "Language":
        lg = (c.get("lang") or "en").lower()
        return (lg if lg in LANGUAGE_CODES else "other") in r.get("languages", [])
    if k == "Reserved":
        v = c.get("reserved")
        return None if v is None else bool(v)
    if k == "Copies":
        n = ctx.get("copiesName" if r.get("dupeBy") == "name" else "copiesExact", 0)
        return _bounds(n, r)
    if k == "List":
        return any(same_card(e["name"], c.get("name", "")) for e in _deck_names(r.get("deckList") or ""))
    if k in ("Overflow", "Deck"):
        return False
    return True


def cond_matches(r: dict, c: dict, ctx: dict | None = None) -> bool:
    v = _kind_fits(r, c, ctx or {})
    if v is None:
        return False
    return (not v) if r.get("not") and r["kind"] != "Anything" else v


def matches(r: dict, c: dict, ctx: dict | None = None) -> bool:
    """Does this bin's rule fit the card? Its own condition AND every `also`; or any one of its orGroups."""
    groups = [[r] + list(r.get("also") or [])] + [g for g in (r.get("orGroups") or []) if g]
    return any(all(cond_matches(x, c, ctx) for x in g) for g in groups)


def _why(r: dict, c: dict, ctx: dict | None = None) -> str:
    k = r["kind"]
    if k == "Price":
        return f"${c['price']:.2f}" if c.get("price") is not None else describe(r)
    if k == "Color":
        return COLOR_NAMES[color_index(c.get("colors", ""), c.get("typeLine", ""))]
    if k == "Letters":
        f = first_letter(c.get("name", ""))
        return f"starts with {f}" if f else "starts with a number / symbol"
    if k == "Rarity":
        return (c.get("rarity") or "").capitalize()
    if k == "Set":
        return (c.get("setCode") or "").upper()
    if k == "Type":
        return (c.get("typeLine") or "").split(" // ")[0]
    if k == "ManaValue":
        return f"mana value {int(c['manaValue'])}" if c.get("manaValue") is not None else describe(r)
    if k == "Foil":
        return c.get("finish") or "nonfoil"
    if k == "Released":
        return f"released {c.get('releasedYear')}"
    if k == "Copies":
        n = (ctx or {}).get("copiesName" if r.get("dupeBy") == "name" else "copiesExact", 0)
        return f"copy {n + 1} of {c.get('name', '')}"
    if r.get("also") or r.get("orGroups"):
        return describe(r)
    return describe_cond(r)


# ---- deck bins ----------------------------------------------------------------------------------------------------
# Same as src/CardScanner.Core/Sorting/DeckList.cs: a pasted deck list in any common text format.
_DECK_LINE = re.compile(r"^\s*(?:(?P<qty>\d+)\s*[xX]?\s+)?(?P<name>.+?)\s*(?:\((?P<set>[A-Za-z0-9]{2,6})\)\s*(?P<num>[A-Za-z0-9\-★]+)?)?\s*(?:\*[A-Za-z]\*)?\s*$")
_DECK_HEADERS = {"deck", "main", "maindeck", "mainboard", "commander", "companion", "sideboard", "side", "about", "name"}


def parse_deck(text) -> list[dict]:
    """[{name, qty, set, num}] from a pasted list. Bare names = 1 copy; headers and // # comments skipped; a
    Maybeboard header ends the list; the same card + printing twice becomes one line."""
    out: list[dict] = []
    for raw in (text or "").split("\n"):
        s = raw.strip()
        if not s or s.startswith("//") or s.startswith("#"):
            continue
        if s.lower().startswith("maybeboard"):
            break
        if s[:3].upper() == "SB:":
            s = s[3:].strip()
        if s.rstrip(":").strip().lower() in _DECK_HEADERS:
            continue
        m = _DECK_LINE.match(s)
        if not m:
            continue
        name = m.group("name").strip().replace(" / ", " // ")
        if not name or name.lower() in _DECK_HEADERS:
            continue
        qty = int(m.group("qty")) if m.group("qty") else 1
        if qty <= 0:
            continue
        st = m.group("set").upper() if m.group("set") else None
        num = m.group("num") or None
        for e in out:
            if e["name"].lower() == name.lower() and e["set"] == st and e["num"] == num:
                e["qty"] += qty
                break
        else:
            out.append({"name": name, "qty": qty, "set": st, "num": num})
    return out


def _deck_label(r: dict, d: list) -> str:
    return f"{r.get('deckName')} ({sum(e['qty'] for e in d)} {'missing' if r.get('deckMissing') else 'cards'})"


def _deck_conds(s: dict) -> list:
    return [c for r in s.get("rules") or [] if r for c in [r, *r["also"], *(c for g in r["orGroups"] for c in g)]
            if c.get("deckId") and c["kind"] in ("Deck", "List")]


def uses_decks(s: dict) -> bool:
    return bool(s.get("watchDeckId") or _deck_conds(s))


def use_decks(s: dict, deck) -> dict:
    """Fills every list that comes from a deck (deckId) with the deck as it is now. deck(id, only_missing) gives
    (name, list) or None: a deck that can't be found (deleted, or signed out) keeps the list it had."""
    for c in _deck_conds(s):
        got = deck(c["deckId"], c["deckMissing"])
        if got:
            c["deckName"], c["deckList"] = got
    got = deck(s["watchDeckId"], s["watchDeckMissing"]) if s.get("watchDeckId") else None
    if got:
        s["watchDeckName"], s["watch"] = got
    return s


@functools.lru_cache(maxsize=20000)
def _norm(s: str) -> str:
    s = unicodedata.normalize("NFD", (s or "").replace("Æ", "AE").replace("æ", "ae"))
    return "".join(ch.lower() if ch not in "/" else "/" for ch in s if (ch.isalnum() or ch == "/") and not unicodedata.combining(ch))


def same_card(deck_name: str, card_name: str) -> bool:
    """A two-faced card matches its full name or its front. Not its back: that can be another card's whole name
    (Naktamun Lorespinner // Wheel of Fortune isn't a Wheel of Fortune)."""
    d, c = _norm(deck_name), _norm(card_name)
    if d == c:
        return True
    df, cf = [x for x in d.split("//") if x], [x for x in c.split("//") if x]
    if len(df) == 1 and len(cf) > 1:
        return d == cf[0]
    if len(cf) == 1 and len(df) > 1:
        return c == df[0]
    return False


def deck_line_matches(e: dict, c: dict, exact: bool) -> bool:
    if not same_card(e["name"], c.get("name", "")):
        return False
    if not exact or not e["set"]:
        return True
    if e["set"] != (c.get("setCode") or "").upper():
        return False
    return not e["num"] or e["num"].lstrip("0").lower() == str(c.get("collectorNumber") or "").lstrip("0").lower()


def choose(s: dict, c: dict, flagged: bool = False, flag_reason: str | None = None, deck_found: dict | None = None,
           ctx: dict | None = None) -> dict:
    """{bin, label, wanted, reason, deckBin, deckLine}; wanted 0 = Flagged. deck_found = {(bin, line): copies
    already put in that deck bin}; a deck bin takes a card only while its list still needs a copy, and is tried
    before every other bin. deckLine is -1 unless the card went to a deck bin.
    ctx = {"counts": {bin: cards in it now}, "copiesExact": n, "copiesName": n}: what the session already holds,
    for lot sizes (a full bin passes the card on) and for the Copies condition (duplicates)."""
    end = flagged_bin(s)
    ctx = ctx or {}
    counts = ctx.get("counts") or {}
    out = lambda b, label, wanted, why, db=0, dl=-1: {"bin": b, "label": label, "wanted": wanted, "reason": why,
                                                       "deckBin": db, "deckLine": dl}
    if flagged:
        return out(end, "Flagged", 0, flag_reason or "flagged")
    if s.get("scanOnly"):
        return out(end, "Scan only", end, "scan only: nothing is sorted")
    rules = effective_rules(s)
    for i, r in enumerate(rules):
        if not r or r["kind"] != "Deck":
            continue
        wanted = i + 1
        for ln, e in enumerate(parse_deck(r.get("deckList"))):
            if not deck_line_matches(e, c, r.get("exactPrinting", False)):
                continue
            have = (deck_found or {}).get((wanted, ln), 0)
            if have >= e["qty"]:
                continue
            why = f"{e['name']} ({have + 1} of {e['qty']})"
            if wanted < end:
                return out(wanted, describe(r), wanted, why, wanted, ln)
            note = "shares the end bin with Flagged" if wanted == end else f"bin {wanted} is off"
            return out(end, describe(r), wanted, f"{why} · {note}", wanted, ln)
    live = [i for i, r in enumerate(rules) if r and r["kind"] not in ("Deck", "Overflow")]
    order = [i for i in live if rules[i].get("trump")] + [i for i in live if not rules[i].get("trump")]
    full_first = None                                # the first bin that fitted but was full
    for i in order:
        r = rules[i]
        if not matches(r, c, ctx):
            continue
        wanted = i + 1
        if r.get("limit") and wanted < end and counts.get(wanted, 0) >= r["limit"]:
            full_first = full_first or (wanted, r)
            continue
        why = _why(r, c, ctx)
        if wanted < end:
            group = shared_bins(rules, i, end)
            if len(group) > 1:                       # same rule in several bins: the first one that isn't full
                full = set(ctx.get("full") or ())
                wanted = next((b for b in group if b not in full), group[0])
                why += f" · bins {', '.join(map(str, group))} fill in order"
            return out(wanted, describe(r), wanted, why)
        note = "shares the end bin with Flagged" if wanted == end else f"bin {wanted} is off"
        return out(end, describe(r), wanted, f"{why} · {note}")
    if full_first:
        wanted, r = full_first
        why = f"bin {wanted} is full (lot of {r['limit']})"
        for j, o in enumerate(rules):
            if o and o["kind"] == "Overflow" and j + 1 < end and not (o.get("limit") and counts.get(j + 1, 0) >= o["limit"]):
                return out(j + 1, describe(o), j + 1, f"{why} · overflow")
        return out(end, "Everything else", end, f"{why} · no overflow bin")
    if c.get("price") is None and any(r and r["kind"] == "Price" for r in rules):
        return out(end, "Flagged", 0, "no price")
    return out(end, "Everything else", end, "no bin's rule fits")


def parse_sets(v) -> list[str]:
    """A set lock as typed ("HOB, hoc  spg") or a list -> ["hob", "hoc", "spg"] (blank = every set)."""
    if not v:
        return []
    if isinstance(v, str):
        v = re.split(r"[\s,;/]+", v)
    out = []
    for x in v:
        x = str(x).strip().lower()
        if x and x not in out:
            out.append(x)
    return out
