"""Save every paper printing with an alternate name on it (Barrow-Downs is really Bojuka Bog) to app/data/altnames.json as
[alternate name, card name, set code, collector number, Scryfall id], so the app can find those printings by the name on
the card. Run weekly by the Rules workflow."""
import json, os, sys, time, urllib.parse, urllib.request

UA = {"User-Agent": "SchmidtTCG alternate name fetcher", "Accept": "application/json"}
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "data", "altnames.json")


def own_name(c):
    """"Birds of Paradise // Birds of Paradise" (the same card on both sides) is Birds of Paradise, as in oneCard in app/js/cards.js."""
    parts = c["name"].split(" // ")
    return " // ".join(parts[:-1]) if c.get("layout") == "reversible_card" and len(parts) > 1 and parts[-1] == parts[0] else c["name"]


def alt_name(c):
    """The name printed on this printing when it isn't the card's own name, else "". Same as alt_name in catalog-builder."""
    if c.get("flavor_name"):
        return c["flavor_name"]
    faces = c.get("card_faces") or []
    if not any(f.get("flavor_name") for f in faces):
        return ""
    return " // ".join(dict.fromkeys(f.get("flavor_name") or f.get("name", "") for f in faces))


def main():
    url = "https://api.scryfall.com/cards/search?" + urllib.parse.urlencode({"q": "has:flavorname game:paper", "unique": "prints", "order": "name"})
    rows = []
    while url:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
            d = json.load(r)
        rows += [[alt, own_name(c), c["set"].upper(), c["collector_number"], c["id"]] for c in d["data"] if (alt := alt_name(c))]
        url = d.get("next_page") if d.get("has_more") else None
        time.sleep(0.6)
    if len(rows) < 500:
        print("Too few alternate names found:", len(rows)); sys.exit(1)
    rows.sort()
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]\n")
    print("saved", len(rows), "printings with an alternate name")


if __name__ == "__main__":
    main()
