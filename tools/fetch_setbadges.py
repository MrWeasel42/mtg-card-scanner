"""Work out which cards each set badge needs, for every paper set, and save it to app/data/setbadges.json:
    {"LTR": ["2023-06-23", {"main": ["1-281", "", 1], "art": ["302-451", "346-348,350", 1], ...}], ...}
A level is [the numbers it needs, those of them that were never printed in foil, whether it also has an all-foil badge].
Numbers in a row are written "1-281".
Run weekly by the Rules workflow. app/js/badges.js reads it.

Levels (Eric, Dec 30 2026, with The Lord of the Rings as his example):
    main      the main numbered cards (LTR 1-281)
    art       extended art, borderless, full art and alternate art (LTR 302-451)
    show      showcase frames (LTR's scrolls, 452-730)
    special   posters and cards that only exist in a special foil: surge, galaxy, textured... (LTR 731-823)
    serial    serialized cards; never needed for any other badge
Promos and starter deck cards numbered after the main set belong to no badge.

    python3 tools/fetch_setbadges.py              ask Scryfall (about 10 minutes)
    python3 tools/fetch_setbadges.py cards.jsonl  use cards saved earlier, one Scryfall card per line"""
import collections, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

UA = {"User-Agent": "SchmidtTCG set badge fetcher", "Accept": "application/json"}
API = "https://api.scryfall.com"
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "data", "setbadges.json")
LEVELS = ["main", "art", "show", "special", "serial"]
SKIP_TYPES = {"token", "memorabilia", "promo", "minigame", "vanguard"}
SKIP_LAYOUTS = {"token", "double_faced_token", "emblem", "art_series"}
# numbered after the main set, but from a deck, a store or an event rather than the set's own extra art
EXTRA = {"starterdeck", "planeswalkerdeck", "buyabox", "bundle", "prerelease", "promopack", "themepack", "startercollection", "beginnerbox",
         "brawldeck", "playpromo", "storechampionship", "tourney", "release", "datestamped", "gameday", "convention", "instore", "giftbox",
         "wizardsplaynetwork", "event", "setextension"}
SPECIAL_FOIL = {"surgefoil", "galaxyfoil", "ripplefoil", "rainbowfoil", "halofoil", "textured", "stepandcompleat", "manafoil", "raisedfoil", "gilded",
                "japanshowcase", "oilslick", "neonink", "confettifoil", "fracturefoil", "embossed", "invisibleink", "doublerainbow", "doubleexposure"}

# Eric's example puts these sets' borderless ring-frame showcases with the full arts, and only the scrolls under showcase
RING_FRAMES = {"ltr", "ltc"}
# the only copy in the world: needing it would make the badge impossible
ONE_OF_ONE = {("ltr", "0")}


def get(url):
    for again in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"data": []}
            time.sleep(35)
        except OSError:
            time.sleep(5)
    raise SystemExit("Scryfall isn't answering: " + url)


def all_cards():
    for year in ["<1998"] + [f"={y}" for y in range(1998, time.gmtime().tm_year + 2)]:
        url = f"{API}/cards/search?" + urllib.parse.urlencode({"q": f"game:paper year{year}", "unique": "prints", "order": "set", "include_extras": "true", "include_variations": "true"})
        while url:
            d = get(url)
            yield from d["data"]
            url = d.get("next_page") if d.get("has_more") else None
            time.sleep(0.6)


def num(c):
    """The number itself: 33 for "33", "33b" and "33★". None for The List's "2x2-106" and the like."""
    m = re.fullmatch(r"(\d+)[^\d-]*", c["collector_number"])
    return int(m.group(1)) if m else None


promos = lambda c: set(c.get("promo_types") or [])
effects = lambda c: set(c.get("frame_effects") or [])
serialized = lambda c: "serialized" in promos(c)
foil_only = lambda c: "nonfoil" not in c["finishes"]
special = lambda c: bool(foil_only(c) and promos(c) & SPECIAL_FOIL and "scroll" not in promos(c)) or "poster" in promos(c)


def main_end(cards, printed):
    """The last number of the main set: the printed size when it's known, else the last number before the extra art begins."""
    by = collections.defaultdict(list)
    for c in cards:
        if num(c) and not serialized(c):
            by[num(c)].append(c)
    top = max(by, default=0)
    if printed and printed >= 100:
        return printed
    end = 0
    for n in sorted(by):
        c = by[n][0]
        if promos(c) & EXTRA and not c["booster"] or promos(c) & {"boosterfun", "boxtopper"} or effects(c) & {"extendedart", "showcase"} or special(c):
            break
        # a modern set's main cards all come in boosters; the first one that doesn't is an add-on
        if any(x["booster"] for x in cards) and c["released_at"] >= "2019" and end and not c["booster"]:
            break
        end = n
    return end


def levels(cards, printed, kind):
    out = {k: [] for k in LEVELS}
    end = main_end(cards, printed)
    # a small set that is all one treatment (bonus sheets, Expeditions, Mystical Archive...): that treatment is its main set
    whole = not end
    plain = kind in ("expansion", "core", "masters", "draft_innovation")
    numbers = {c["collector_number"] for c in cards}
    for c in cards:
        n, p, fx = num(c), promos(c), effects(c)
        if serialized(c):
            if (c["set"], c["collector_number"]) not in ONE_OF_ONE:
                out["serial"].append(c)
        elif c["layout"] == "meld" and c["collector_number"].endswith("b"):
            pass                                    # the big card two others make: it's on their backs
        elif c["collector_number"].endswith("★") and foil_only(c) and c["collector_number"][:-1] in numbers:
            pass                                    # the foil of a card numbered without the star: badges.js knows
        elif kind == "box":
            out["main"].append(c)                   # Secret Lair and the like: one long list, no extra-art section
        elif n and n <= end and str(n) in numbers and c["collector_number"] not in (str(n), f"{n}★"):
            pass                                    # a variant of a main card that has its own plain number (BFZ 250a, 7ED 130s)
        elif n and n <= end and not c["collector_number"].endswith("★"):
            out["main"].append(c)
        elif whole and not special(c):
            out["main"].append(c)
        elif special(c):
            out["special"].append(c)
        elif "scroll" in p or "showcase" in fx and not (c["set"] in RING_FRAMES and c["border_color"] == "borderless"):
            out["show"].append(c)
        elif c["border_color"] == "borderless" or "extendedart" in fx or "boosterfun" in p or "boxtopper" in p or c["collector_number"].endswith("★"):
            out["art"].append(c)
        elif p & EXTRA and not c["booster"]:
            pass
        elif c.get("full_art") or c["booster"]:
            out["art"].append(c)
        elif not plain:
            out["main"].append(c)                   # a deck product's reprints come after its new cards' extra art
    if not out["main"] and out["special"]:
        out["main"], out["special"] = out["special"], []
    if out["art"] and 0 < len(out["special"]) < 3:
        out["art"], out["special"] = out["art"] + out["special"], []    # one odd card isn't a badge of its own
    return {k: v for k, v in out.items() if v}


def squeeze(numbers):
    """["1", "2", "3", "7a"] -> "1-3,7a" """
    plain = sorted({int(n) for n in numbers if re.fullmatch(r"[1-9]\d*", n)})
    out, k = [], 0
    while k < len(plain):
        j = k
        while j + 1 < len(plain) and plain[j + 1] == plain[j] + 1:
            j += 1
        out.append(str(plain[k]) if j == k else f"{plain[k]}-{plain[j]}")
        k = j + 1
    return ",".join(out + sorted({n.lower() for n in numbers if not re.fullmatch(r"[1-9]\d*", n)}))


def level(cards, stars, key):
    """[numbers, the ones never printed in foil, 1 if an all-foil badge makes sense: most come both ways]"""
    never = [c["collector_number"] for c in cards if "foil" not in c["finishes"] and "etched" not in c["finishes"] and c["collector_number"] not in stars]
    foil = key in ("main", "art") and any("nonfoil" in c["finishes"] for c in cards) and len(never) * 2 <= len(cards)
    return [squeeze([c["collector_number"] for c in cards]), squeeze(never) if foil else "", int(foil)]


def build(cards, sets):
    by = collections.defaultdict(list)
    for c in cards:
        s = sets.get(c["set"])
        if s and s["set_type"] not in SKIP_TYPES and not s.get("digital") and c["layout"] not in SKIP_LAYOUTS and not c.get("variation"):
            by[c["set"]].append(c)
    out = {}
    for code, cs in sorted(by.items()):
        lv = levels(cs, sets[code].get("printed_size"), sets[code]["set_type"])
        stars = {c["collector_number"][:-1] for c in cs if c["collector_number"].endswith("★") and foil_only(c)}
        out[code.upper()] = [sets[code].get("released_at") or "", {k: level(v, stars, k) for k, v in lv.items()}]
    return out


def main():
    sets = {s["code"]: s for s in get(API + "/sets")["data"]}
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8") as f:
            cards = [json.loads(line) for line in f]
    else:
        cards = list(all_cards())
    out = build(cards, sets)
    if len(cards) < 90000 or len(out) < 300:
        print("Too few cards found:", len(cards), "in", len(out), "sets"); sys.exit(1)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in out.items()) + "\n}\n")
    print("saved the badges of", len(out), "sets")


if __name__ == "__main__":
    main()
