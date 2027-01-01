"""Normal basic lands stay out of the collection: not in its list, count or value, and a session's basics aren't added to it. Full arts and other
special printings (not in app/js/basics_list.js), foils, marked ones and anything worth $1 or more are cards like any other.
The same rules as plainBasic in app/js/views_library.js and BasicLands.cs: change them together. Cases: tools/app-check/basics_cases.json."""
from __future__ import annotations

import functools
import json
import os
import re

NAMES = ("Plains", "Island", "Swamp", "Mountain", "Forest")
WORTH = 1.0
LIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "app", "js", "basics_list.js")
# the collection lines that are normal basics (listed_basic: see Inventory)
SQL = ("(name IN ('" + "','".join(NAMES) + f"') AND COALESCE(finish, 'nonfoil') IN ('', 'nonfoil') AND COALESCE(price, 0) < {WORTH} AND grade IS NULL "
       "AND COALESCE(altered, 0) = 0 AND COALESCE(misprint, 0) = 0 AND COALESCE(signed, 0) = 0 AND listed_basic(set_code, number))")


@functools.lru_cache(1)
def _sets() -> dict:
    try:
        with open(LIST, encoding="utf-8") as f:
            t = f.read()
        t = t[t.index("= {") + 2:t.rindex("}") + 1]
        raw = json.loads(t)
    except (OSError, ValueError):
        return {}                                     # no list: nothing is left out
    out = {}
    for s, ns in raw.items():
        out[s] = have = set()
        for p in ns.split(","):
            m = re.fullmatch(r"(\d+)-(\d+)", p)
            have.update(map(str, range(int(m[1]), int(m[2]) + 1)) if m else [p])
    return out


def listed(set_code, number) -> bool:
    return str(number or "").lower() in _sets().get((set_code or "").upper(), ())


def plain(name, set_code, number, finish="nonfoil", price=None, special=False) -> bool:
    """special: signed, altered, misprint or graded."""
    return name in NAMES and (finish or "nonfoil") == "nonfoil" and not special and (price or 0) < WORTH and listed(set_code, number)
