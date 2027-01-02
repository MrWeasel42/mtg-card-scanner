"""Cheap basic lands stay out of the collection: not in its list, count or value, and a session's cheap basics aren't added to it. Two amounts, set in
the web app and synced: a normal basic (app/js/basics_list.js) counts when it's worth more than "over", any other printing (full arts) when it's worth
more than "art"; 0 counts them all. The art picks the amount, foil or not, and the price is that copy's own. No price known and marked ones always count.
The same rules as offBasic in app/js/views_library.js and BasicLands.cs: change them together. Cases: tools/app-check/basics_cases.json."""
from __future__ import annotations

import functools
import json
import os
import re

NAMES = ("Plains", "Island", "Swamp", "Mountain", "Forest")
RULE = (0.5, 0.0)                                      # over, art: until the cloud says otherwise
LIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "app", "js", "basics_list.js")
def sql(rule) -> str:
    """The collection lines that stay out (listed_basic: see Inventory). Never NULL: a line without a price isn't one."""
    over, art = (float(x) if x > 0 else -1.0 for x in rule)
    return ("(name IN ('" + "','".join(NAMES) + f"') AND COALESCE(price, 1e9) <= CASE WHEN listed_basic(set_code, number) THEN {over} ELSE {art} END "
            "AND grade IS NULL AND COALESCE(altered, 0) = 0 AND COALESCE(misprint, 0) = 0 AND COALESCE(signed, 0) = 0)")


def rule_of(data) -> tuple:
    """The amounts in the cloud's row (its "data"); what's missing or odd is the usual amount."""
    out = []
    for k, usual in zip(("over", "art"), RULE):
        v = (data or {}).get(k)
        out.append(float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 else usual)
    return tuple(out)


@functools.lru_cache(1)
def _sets() -> dict:
    try:
        with open(LIST, encoding="utf-8") as f:
            t = f.read()
        t = t[t.index("= {") + 2:t.rindex("}") + 1]
        raw = json.loads(t)
    except (OSError, ValueError):
        return {}                                     # no list: all go by the full art amount
    out = {}
    for s, ns in raw.items():
        out[s] = have = set()
        for p in ns.split(","):
            m = re.fullmatch(r"(\d+)-(\d+)", p)
            have.update(map(str, range(int(m[1]), int(m[2]) + 1)) if m else [p])
    return out


def listed(set_code, number) -> bool:
    return str(number or "").lower() in _sets().get((set_code or "").upper(), ())


def stays_out(name, set_code, number, price=None, special=False, rule=RULE) -> bool:
    """special: signed, altered, misprint or graded."""
    if name not in NAMES or price is None or special:
        return False
    top = rule[0] if listed(set_code, number) else rule[1]
    return top > 0 and price <= top
