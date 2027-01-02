"""Every supertype, card type and subtype in the game, for app/js/types_list.js: the suggestions under "Type line" on the filter page.
Run weekly by the Rules workflow, so new creature types show up by themselves. Read by app/js/views_search.js and app/js/cards.js.

    python3 tools/fetch_types.py"""
import json, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_setbadges import API, get

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "js", "types_list.js")
KINDS = {"super": ["supertypes"], "type": ["card-types"],
         "sub": ["creature-types", "planeswalker-types", "land-types", "artifact-types", "enchantment-types", "spell-types", "battle-types"]}


def main():
    out, seen = {}, set()
    for kind, lists in KINDS.items():
        words = set()
        for name in lists:
            got = get(f"{API}/catalog/{name}")["data"]
            if not got:
                sys.exit(f"Scryfall's {name} list came back empty: keeping the old file")
            words |= set(got)
            time.sleep(0.6)
        out[kind] = sorted(words - seen)
        seen |= words
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("/* Every card type by kind. Made by tools/fetch_types.py, don't edit. */\nwindow.CARD_TYPES = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print({k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
