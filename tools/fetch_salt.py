"""Save EDHREC's community salt scores (the yearly "saltiest cards" vote) to app/data/salt.json as {card name: salt},
for the app's deck salt score. Run weekly by the Rules workflow. Prints the JSON's shape so changes are easy to spot."""
import json, os, re, sys, urllib.request

UA = {"User-Agent": "Mozilla/5.0 (SchmidtTCG salt fetcher; github.com/MrWeasel42/mtg-card-scanner)"}
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "data")
BASE = "https://json.edhrec.com/pages/"


def get(path):
    with urllib.request.urlopen(urllib.request.Request(BASE + path, headers=UA), timeout=30) as r:
        return json.load(r)


def walk(o, found, more):
    """Collect {name: salt} from any card entries, and 'more' page links."""
    if isinstance(o, dict):
        n = o.get("name")
        s = o.get("salt")
        if s is None and isinstance(o.get("label"), str):
            m = re.search(r"Salt Score:\s*([0-9.]+)", o["label"])
            s = float(m.group(1)) if m else None
        if isinstance(n, str) and isinstance(s, (int, float)):
            found[n] = round(float(s), 2)
        if isinstance(o.get("more"), str):
            more.append(o["more"])
        for v in o.values():
            walk(v, found, more)
    elif isinstance(o, list):
        for v in o:
            walk(v, found, more)


def main():
    found, seen = {}, set()
    queue = ["top/salt.json"]
    while queue and len(seen) < 40:
        p = queue.pop(0)
        if p in seen:
            continue
        seen.add(p)
        try:
            d = get(p if p.endswith(".json") else p + ".json")
        except Exception as e:
            print("failed", p, e); continue
        if len(seen) == 1:
            print("top-level keys:", list(d.keys())[:20])
            print("sample:", json.dumps(d)[:1500])
        more = []
        before = len(found)
        walk(d, found, more)
        print(p, "->", len(found) - before, "cards", "more:", more[:3])
        queue += [m.lstrip("/") for m in more]
    if len(found) < 20:
        print("Too few salt scores found:", len(found)); sys.exit(1)
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "salt.json"), "w") as f:
        json.dump(dict(sorted(found.items(), key=lambda kv: -kv[1])), f, separators=(",", ":"))
    print("saved", len(found), "salt scores; top:", list(sorted(found.items(), key=lambda kv: -kv[1]))[:5])


main()
