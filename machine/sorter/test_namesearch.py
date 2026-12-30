"""The search cases the web app and the Windows app run too (tools/app-check/typo_cases.json):  python3 test_namesearch.py"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import namesearch  # noqa: E402

CASES = json.load(open(os.path.join(HERE, "..", "..", "tools", "app-check", "typo_cases.json"), encoding="utf-8"))


def test_ranks():
    for q, name, rank in CASES["ranks"]:
        assert namesearch.name_rank(name, q) == rank, (q, name, namesearch.name_rank(name, q))


def test_close_names():
    fast = namesearch.OSA
    for osa in (fast, None):                      # with and without rapidfuzz
        namesearch.OSA = osa
        for q, want in CASES["close"]:
            assert namesearch.close_names(q, CASES["names"])[:max(1, len(want))] == want, q
    namesearch.OSA = fast


def test_alternate_names(tmp_path=None):
    """Barrow-Downs is the name printed on the LTC Bojuka Bog. Same as Alternate_names_find_their_printings (Windows)."""
    import sqlite3
    import tempfile
    import inventory
    from engine.catalog import CardCatalog
    with tempfile.TemporaryDirectory() as d:
        con = sqlite3.connect(os.path.join(d, "c.sqlite"))
        con.execute("CREATE TABLE cards (id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, special_foil, "
                    "price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line, lang, layout, flavor_name)")
        for cid, name, st, no, alt in [("p358", "Bojuka Bog", "ltc", "358", "Barrow-Downs"), ("p388", "Bojuka Bog", "ltc", "388", "Barrow-Downs"),
                                       ("std", "Bojuka Bog", "fdc", "296", None), ("fog", "Fog on the Barrow-Downs", "ltr", "16", None)]:
            con.execute(f"INSERT INTO cards VALUES ({','.join('?' * 20)})", (cid, name, st, st, no, "2023-06-23", "2015", "nonfoil", "", "", 1, 2, None, "", "rare", "", "Land", "en", "normal", alt))
        con.commit()
        con.close()
        before = namesearch.ALT_NAMES
        cat = CardCatalog(os.path.join(d, "c.sqlite"))
        try:
            for q in ("barrow dow", "Barrow-Downs", "barow downs"):
                assert sorted(c.id for c in cat.search_names(q)) == ["fog", "p358", "p388"], q
                assert "Bojuka Bog" in cat.name_suggest(q), q
            assert sorted(c.id for c in cat.search_names("barrow downs")[:2]) == ["p358", "p388"]
            assert len(cat.search_names("bojuka")) == 1
            inv = inventory.Inventory(":memory:")
            for no, st in (("358", "ltc"), ("388", "ltc"), ("296", "fdc")):
                inv.con.execute("INSERT INTO items (name, set_code, number, qty, price) VALUES ('Bojuka Bog', ?, ?, 1, 1)", (st, no))
            for q in ("barrow dow", "barow downs"):
                assert sorted(i["number"] for i in inv.query({"q": q})["items"]) == ["358", "388"], q
            assert len(inv.query({"q": "bojuka"})["items"]) == 3
        finally:
            namesearch.ALT_NAMES = before
            cat._con.close()


if __name__ == "__main__":
    test_alternate_names()
    test_ranks()
    test_close_names()
    print("name search: ok")
