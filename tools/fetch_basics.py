"""Which printings are normal basic lands, for app/js/basics_list.js. The apps keep those out of the collection (Eric, Jan 1 2027); full arts
and other special ones are tracked like any card. A printing that isn't on the list counts as special, so nothing gets lost by mistake.
    {"DMU": "262-276", ...}     set code: its normal basics' numbers
Run weekly by the Rules workflow. Read by app/js/views_library.js, src/CardScanner.Core/Collection/BasicLands.cs and machine/sorter/basics.py.

    python3 tools/fetch_basics.py             ask Scryfall (half a minute)
    python3 tools/fetch_basics.py cards.json  use a saved list of Scryfall cards"""
import collections, json, os, sys, time, urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_setbadges import API, get, squeeze

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "js", "basics_list.js")
NAMES = ["Plains", "Island", "Swamp", "Mountain", "Forest"]            # not Wastes or the snow-covered ones: those are worth keeping


def normal(c):
    return (c["name"] in NAMES and not c.get("full_art") and not c.get("textless") and c["border_color"] in ("black", "white")
            and not c.get("frame_effects") and c["set_type"] not in ("promo", "memorabilia") and c["set"] != "sld"
            and not set(c.get("promo_types") or []) & {"boosterfun", "sldbonus"})


def main():
    if len(sys.argv) > 1:
        cards = json.load(open(sys.argv[1], encoding="utf-8"))
    else:
        cards, q = [], "(" + " or ".join(f'!"{n}"' for n in NAMES) + ") game:paper"
        url = f"{API}/cards/search?" + urllib.parse.urlencode({"q": q, "unique": "prints", "order": "set", "include_extras": "true", "include_variations": "true"})
        while url:
            d = get(url)
            cards += d["data"]
            url = d.get("next_page") if d.get("has_more") else None
            time.sleep(0.6)
    by, special = collections.defaultdict(set), set()
    for c in cards:
        if normal(c):
            by[c["set"].upper()].add(c["collector_number"])
        else:
            special.add((c["set"].upper(), c["collector_number"]))
    out = {s: squeeze([n for n in ns if (s, n) not in special]) for s, ns in sorted(by.items())}
    if len(out) < 150:
        raise SystemExit(f"Only {len(out)} sets: that can't be right, nothing saved")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("/* Normal basic lands by set. Made by tools/fetch_basics.py, don't edit. After the = it's plain JSON: the Windows app and the sorter read it too. */\n"
                "window.BASIC_LIST = " + json.dumps(out, separators=(",", ":")) + ";\n")
    print(len(out), "sets")


if __name__ == "__main__":
    main()
