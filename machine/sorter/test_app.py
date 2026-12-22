"""Checks for the bin rules and machine sessions (no hardware needed):  python3 test_app.py"""
import csv, io, os, tempfile, zipfile
import rules
from sessions import Store


def card(name="Lightning Bolt", price=2.0, rarity="common", setc="M10", colors="R", foil=None):
    return {"id": name.lower().replace(" ", "-"), "name": name, "setCode": setc, "setName": setc, "number": "1",
            "rarity": rarity, "colors": colors, "typeLine": "Instant", "finishes": ["nonfoil", "foil"],
            "prices": {"nonfoil": price, "foil": foil}}


def ident(c, pinned=True, **kw):
    d = {"id": "m1", "noCard": False, "pinned": pinned, "card": c, "candidates": [c], "finish": "nonfoil",
         "finishes": [{"key": "nonfoil", "label": "Regular"}], "source": "sim"}
    d.update(kw)
    return d


def test_price_bins():
    s = rules.apply_preset(rules.normalize({"by": "Price", "priceBreaks": [1, 5]}, 3), "Price")
    f = lambda p: rules.choose(s, {"name": "X", "price": p})["bin"]
    assert f(0.5) == 1 and f(3) == 2
    assert f(20) == 2 and rules.flagged_bin(s) == 3  # Fill uses every bin but the end one (Up to $1 | Over $1)
    assert rules.choose(s, {"name": "X", "price": None})["label"] == "Flagged"
    assert rules.choose(s, {"name": "X", "price": 1}, flagged=True)["wanted"] == 0


def test_a_back_face_isnt_the_card_with_that_name():
    lore = "Naktamun Lorespinner // Wheel of Fortune"
    assert not rules.same_card("Wheel of Fortune", lore) and not rules.same_card(lore, "Wheel of Fortune")
    assert rules.same_card("Naktamun Lorespinner", lore) and rules.same_card(lore, lore)


def test_a_body_sent_in_pieces_is_read_whole():
    import app
    f = io.BytesIO(b'7\r\n{"name"\r\n5;x=1\r\n: "a"\r\n1\r\n}\r\n0\r\n\r\nGET /next')
    assert app.read_chunked(f) == b'{"name": "a"}' and f.read() == b"GET /next"


def test_letters_and_colors():
    s = rules.normalize({"by": "Alphabet", "alphaRanges": ["A-M", "N-Z"]}, 3)
    s = rules.apply_preset(s, "Alphabet")
    assert rules.choose(s, {"name": "Bolt"})["bin"] == 1
    assert rules.choose(s, {"name": "Zap"})["bin"] == 2
    assert rules.first_letter("Æther Vial") == "A"


def _deck_setup(text, exact=False):
    s = rules.normalize({"by": "Price", "priceBreaks": [1]}, 4)
    s["rules"] = [rules._rule({"kind": "Deck", "deckList": text, "exactPrinting": exact}), rules._rule({"kind": "Price", "max": 1}),
                  rules._rule({"kind": "Anything"}), None, None, None, None, None]
    return s


def test_deck_list_parse():
    d = rules.parse_deck("Deck\n4 Lightning Bolt\n1x Sol Ring (CMM) 400 *F*\nCounterspell\n// note\nSideboard\n2 Lightning Bolt\nMaybeboard\n1 Black Lotus")
    assert [(e["name"], e["qty"], e["set"], e["num"]) for e in d] == [
        ("Lightning Bolt", 6, None, None), ("Sol Ring", 1, "CMM", "400"), ("Counterspell", 1, None, None)]
    assert rules.parse_deck("1 Fire / Ice")[0]["name"] == "Fire // Ice"


def test_deck_bin_any_printing_and_counts():
    s = _deck_setup("2 Lightning Bolt\n1 Fire // Ice")
    bolt = {"name": "Lightning Bolt", "price": 50, "setCode": "LEA", "collectorNumber": "161"}
    found = {}
    for want in (1, 1, 3):                        # two copies wanted, the third goes on to the normal bins
        r = rules.choose(s, bolt, deck_found=found)
        assert r["bin"] == want, r
        if r["deckLine"] >= 0:
            found[(r["deckBin"], r["deckLine"])] = found.get((r["deckBin"], r["deckLine"]), 0) + 1
    assert rules.choose(s, {"name": "Fire", "price": 0.2}, deck_found={})["bin"] == 1     # front face of a split card
    assert rules.choose(s, {"name": "Shock", "price": 0.2})["bin"] == 2                    # not in the deck: price bin


def test_deck_bin_exact_printing():
    s = _deck_setup("1 Sol Ring (CMM) 400\n1 Counterspell", exact=True)
    sol = lambda st, n: {"name": "Sol Ring", "price": 3, "setCode": st, "collectorNumber": n}
    assert rules.choose(s, sol("CMM", "400"))["bin"] == 1
    assert rules.choose(s, sol("C21", "263"))["bin"] != 1                                  # wrong printing
    assert rules.choose(s, {"name": "Counterspell", "price": 3, "setCode": "ZZZ"})["bin"] == 1   # list names no printing
    s2 = _deck_setup("1 Sol Ring (CMM) 400", exact=False)
    assert rules.choose(s2, sol("C21", "263"))["bin"] == 1


def test_session_flow():
    with tempfile.TemporaryDirectory() as d:
        st = Store(d)
        sess = st.new("Test box", "Catalog", rules.apply_preset(rules.normalize({"by": "Price", "priceBreaks": [1]}, 3), "Price"))
        a = sess.add_card(b"\xff\xd8jpeg", ident(card(price=0.25)))
        b = sess.add_card(b"\xff\xd8jpeg", ident(card("Black Lotus", 9000, "rare"), pinned=False))
        nc = sess.add_card(b"\xff\xd8jpeg", {"noCard": True})
        assert not a["flagged"] and a["bin"] == 1
        assert b["flagged"] and nc["flagged"]
        assert [c["n"] for c in sess.to_review()] == [2, 3]
        sess.review(2, "ok")
        assert not sess.cards[1]["flagged"] and sess.cards[1]["bin"] == rules.flagged_bin(sess.setup)  # bin stays put
        sess.review(3, "wrong")
        files = sess.finish()
        assert files, "no CSVs written"
        rows = list(csv.DictReader(open(os.path.join(sess.folder, files[0]), encoding="utf-8")))
        names = sorted(r.get("Name") or r.get("name") for r in rows)
        assert names == ["Black Lotus", "Lightning Bolt"], names
        z = zipfile.ZipFile(io.BytesIO(sess.zip_bytes()))
        assert any(n.endswith(".csv") for n in z.namelist())
        assert st.get(sess.id) and st.delete(sess.id) and not st.get(sess.id)



def test_same_review_and_exports_as_windows():
    """Set lock, notlisted, altered/misprint, tabs, mark-all-pinned and the six export formats (exports.py)."""
    import exports
    with tempfile.TemporaryDirectory() as d:
        st = Store(d)
        sess = st.new("Merge", "Catalog", rules.apply_preset(rules.normalize({"by": "Price", "priceBreaks": [1]}, 3), "Price"),
                      set_lock=["m10"], assume_nonfoil=True)
        a = sess.add_card(b"\xff\xd8jpeg", ident(card(price=0.25)))
        b = sess.add_card(b"\xff\xd8jpeg", ident(card("Opt", 0.1, setc="DOM")))
        c = sess.add_card(b"\xff\xd8jpeg", ident(card("Shock", 0.2), finishUnsure=True))
        assert not a["flagged"] and b["flagReason"] == "not from the locked sets" and not c["flagged"]   # assume non-foil
        assert [x["n"] for x in sess.cards_for("pinned")] == [1, 3]
        assert sess.confirm_pinned() == 2 and not sess.cards_for("pinned")
        sess.review(2, "notlisted", altered=True)
        assert sess.cards[1]["altered"] and sess.cards[1]["flagReason"] == "right card, printing not listed"
        sess.review(1, None, misprint=True)                    # a tag alone isn't a review answer
        assert sess.cards[0]["verdict"] == "ok" and sess.cards[0]["misprint"]
        assert len(sess.cards_for("reviewed")) == 3
        sess.review(3, None, signed=True, signed_by=" Christopher Rush (artist) ")
        assert sess.cards[2]["signedBy"] == "Christopher Rush (artist)"
        files = sess.export(exports.KEYS)
        assert [f.split(" - ")[1] for f in files] == [f[3] for f in exports.FORMATS], files
        mb = list(csv.DictReader(open(os.path.join(sess.folder, files[0]), encoding="utf-8")))
        assert sorted(r["Name"] for r in mb) == ["Lightning Bolt", "Shock"]      # notlisted left out
        assert [r["Misprint"] for r in mb if r["Name"] == "Lightning Bolt"] == ["true"]
        assert [(r["Signed"], r["Signed By"]) for r in mb] == [("false", ""), ("true", "Christopher Rush (artist)")]
        sess.review(3, None, signed=False)
        assert not sess.cards[2]["signed"] and sess.cards[2]["signedBy"] == ""
        tcg = open(os.path.join(sess.folder, files[3]), encoding="utf-8").read()
        assert "1 Lightning Bolt [M10]" in tcg
        roca = list(csv.DictReader(open(os.path.join(sess.folder, files[4]), encoding="utf-8")))
        assert roca[0]["Output Bin ID"] == "REJECT" and roca[0]["Card Name"] == ""



def test_signed_collection():
    """A signed copy keeps its own collection line, an older collection file gets the new columns, bulk edit and filter."""
    import sqlite3
    from inventory import Inventory
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "inv.sqlite")
        inv = Inventory(p)
        inv.con.execute("ALTER TABLE items DROP COLUMN signed"); inv.con.execute("ALTER TABLE items DROP COLUMN signed_by")
        inv.con.commit(); inv.con.close()
        inv = Inventory(p)
        sess = Store(d).new("S", "Catalog", rules.apply_preset(rules.normalize({"by": "Price", "priceBreaks": [1]}, 3), "Price"))
        for _ in range(4):
            sess.add_card(b"\xff\xd8jpeg", ident(card()))
        sess.review(2, "ok", signed=True, signed_by="Elijah Wood")
        sess.review(3, "ok", signed=True, signed_by="elijah wood")
        inv.commit_session(sess)
        got = sorted((i["qty"], i["signed"], i["signed_by"]) for i in inv.query({})["items"])
        assert got == [(2, False, ""), (2, True, "Elijah Wood")], got
        assert inv.query({"special": "signed"})["cards"] == 2 and inv.query({"q": "elijah"})["cards"] == 2
        assert ",true,near_mint," in inv.export({"special": "signed"}, ["ManaBox"])[0][1]
        inv.bulk_edit({"special": "signed"}, {"signed": False})
        assert all(not i["signed"] and i["signed_by"] == "" for i in inv.query({})["items"])
        inv.con.close()


def test_looks_signed_waits_in_review():
    """The signature hint puts a sure card in the review without touching its bin or its Signed mark."""
    with tempfile.TemporaryDirectory() as d:
        sess = Store(d).new("S", "Catalog", rules.apply_preset(rules.normalize({"by": "Price", "priceBreaks": [1]}, 3), "Price"))
        for _ in range(2):
            sess.add_card(b"\xff\xd8jpeg", ident(card()))
        before = sess.cards[0]["bin"]
        sess.mark_looks_signed(1, "another card")                  # identified as something else meanwhile
        assert not sess.to_review()
        sess.mark_looks_signed(1, sess.cards[0]["card"]["id"])
        assert [c["n"] for c in sess.to_review()] == [1] and [c["n"] for c in sess.cards_for("pinned")] == [2]
        assert (sess.cards[0]["bin"], sess.cards[0]["signed"], sess.cards[0]["flagged"]) == (before, False, False)
        assert sess.confirm_pinned() == 1 and sess.summary()["toReview"] == 1
        sess.review(1, "ok", signed=True, signed_by="Brian Snoddy")
        assert not sess.to_review()


def test_signature_check_runs_in_the_background():
    import queue
    import threading
    from types import SimpleNamespace
    from app import Machine
    with tempfile.TemporaryDirectory() as d:
        sess = Store(d).new("S", "Catalog", rules.apply_preset(rules.normalize({"by": "Price", "priceBreaks": [1]}, 3), "Price"))
        for _ in range(3):
            sess.add_card(b"\xff\xd8jpeg", ident(card()))
        asked = []

        def looks_signed(jpeg, card_id):
            asked.append(card_id)
            if len(asked) == 2:
                raise ValueError("bad photo")                       # the others are still checked
            return len(asked) == 3
        m = SimpleNamespace(_signed_lock=threading.Lock(), _signed_queue=None, local=SimpleNamespace(looks_signed=looks_signed))
        m._signed_loop = lambda: Machine._signed_loop(m)
        for c in sess.cards:
            Machine.check_signed(m, sess, c)
        assert isinstance(m._signed_queue, queue.Queue)
        m._signed_queue.join()
        assert [bool(c.get("looksSigned")) for c in sess.cards] == [False, False, True]


if __name__ == "__main__":
    for k, f in list(globals().items()):
        if k.startswith("test_"):
            f(); print("ok", k)
