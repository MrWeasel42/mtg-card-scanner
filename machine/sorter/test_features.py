"""Checks for the bin-logic, workflow, collection and alert features added from the competitor comparison.
No hardware needed:  python3 -m pytest test_features.py"""
import copy
import json
import os
import tempfile
import threading
import urllib.request

import exports
import inventory
import namesearch
import ops
import rules
from sessions import Store


def card(name="Lightning Bolt", price=2.0, rarity="common", setc="M10", colors="R", cid=None, mv=1.0, finish="nonfoil",
         typeline="Instant", **kw):
    d = {"id": cid or name.lower().replace(" ", "-") + "-" + setc.lower(), "name": name, "setCode": setc, "setName": setc,
         "number": "1", "rarity": rarity, "colors": colors, "typeLine": typeline, "finishes": ["nonfoil", "foil"],
         "prices": {"nonfoil": price, "foil": None if price is None else price * 3}, "manaValue": mv, "releasedAt": "2009-07-17", "lang": "en",
         "setType": "core", "legal": ["modern", "legacy"], "reserved": False}
    d.update(kw)
    return d


def ident(c, pinned=True, **kw):
    d = {"id": "m1", "noCard": False, "pinned": pinned, "card": c, "candidates": [c], "finish": "nonfoil",
         "finishes": [{"key": "nonfoil", "label": "Regular"}], "source": "sim"}
    d.update(kw)
    return d


def setup(rule_list, bins=5, **extra):
    s = rules.normalize({"by": "Price"}, bins)
    s["rules"] = [rules._rule(r) for r in rule_list] + [None] * (8 - len(rule_list))
    s.update(extra)
    return s


def pick(s, c, **ctx):
    return rules.choose(s, c, ctx=ctx or None)


# ------------------------------------------------------------------------------------------ bin logic
def test_and_groups():
    s = setup([{"kind": "Rarity", "rarities": ["rare"], "also": [{"kind": "Price", "min": 10}]},
               {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "A", "rarity": "rare", "price": 20})["bin"] == 1
    assert pick(s, {"name": "A", "rarity": "rare", "price": 2})["bin"] == 2        # rare but cheap: not bin 1
    assert pick(s, {"name": "A", "rarity": "common", "price": 20})["bin"] == 2


def test_or_groups_and_not():
    s = setup([{"kind": "Color", "colors": ["R"], "orGroups": [[{"kind": "Color", "colors": ["G"]}, {"kind": "Price", "min": 5}]]},
               {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "A", "colors": "R", "price": 1})["bin"] == 1
    assert pick(s, {"name": "A", "colors": "G", "price": 9})["bin"] == 1            # the OR group: green AND $5+
    assert pick(s, {"name": "A", "colors": "G", "price": 1})["bin"] == 2
    # "must not match": every card that is NOT a land
    s = setup([{"kind": "Type", "types": ["Land"], "not": True}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "A", "typeLine": "Instant"})["bin"] == 1
    assert pick(s, {"name": "A", "typeLine": "Basic Land — Forest"})["bin"] == 2


def test_not_never_matches_an_unknown_fact():
    s = setup([{"kind": "ManaValue", "min": 3, "not": True}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "A", "manaValue": 1})["bin"] == 1
    assert pick(s, {"name": "A", "manaValue": 5})["bin"] == 2
    assert pick(s, {"name": "A"})["bin"] == 2                  # an old catalog without mana value: not a "not 3+"
    s = setup([{"kind": "Price", "max": 1, "not": True}, {"kind": "Anything"}], bins=3)
    assert rules.choose(s, {"name": "A", "price": None})["bin"] == 2


def test_trump_goes_first():
    s = setup([{"kind": "Color", "colors": ["R"]}, {"kind": "Price", "min": 10, "trump": True}, {"kind": "Anything"}], bins=4)
    assert pick(s, {"name": "A", "colors": "R", "price": 50})["bin"] == 2
    assert pick(s, {"name": "A", "colors": "R", "price": 5})["bin"] == 1


def test_new_kinds():
    s = setup([{"kind": "ManaValue", "min": 0, "max": 1}, {"kind": "Foil", "finishes": ["foil", "etched"]},
               {"kind": "Released", "max": 2003}, {"kind": "SetType", "setTypes": ["masters"]},
               {"kind": "Legal", "formats": ["standard"]}, {"kind": "Reserved"}, {"kind": "Anything"}], bins=8)
    base = {"name": "A", "manaValue": 4, "finish": "nonfoil", "releasedYear": 2015, "setType": "core", "legal": ["modern"],
            "reserved": False}
    assert pick(s, {**base, "manaValue": 1})["bin"] == 1
    assert pick(s, {**base, "finish": "foil"})["bin"] == 2
    assert pick(s, {**base, "releasedYear": 1999})["bin"] == 3
    assert pick(s, {**base, "setType": "masters"})["bin"] == 4
    assert pick(s, {**base, "legal": ["standard", "modern"]})["bin"] == 5
    assert pick(s, {**base, "reserved": True})["bin"] == 6
    assert pick(s, base)["bin"] == 7


def test_card_list_rule_and_describe():
    s = setup([{"kind": "List", "deckList": "Lightning Bolt\nCounterspell"}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "Counterspell"})["bin"] == 1
    assert pick(s, {"name": "Shock"})["bin"] == 2
    r = rules._rule({"kind": "Rarity", "rarities": ["rare"], "also": [{"kind": "Price", "min": 10}], "limit": 20})
    assert rules.describe(r) == "Rare and Over $10 · lot of 20"


def test_lot_limit_overflows():
    s = setup([{"kind": "Rarity", "rarities": ["common"], "limit": 2}, {"kind": "Rarity", "rarities": ["common"]},
               {"kind": "Overflow"}, {"kind": "Anything"}], bins=5)
    c = {"name": "A", "rarity": "common"}
    assert pick(s, c, counts={1: 1})["bin"] == 1
    assert pick(s, c, counts={1: 2})["bin"] == 2                         # bin 1 is full: the next bin that fits
    s2 = setup([{"kind": "Rarity", "rarities": ["common"], "limit": 2}, {"kind": "Overflow"}], bins=4)
    r = pick(s2, c, counts={1: 2})
    assert r["bin"] == 2 and "full" in r["reason"]
    s3 = setup([{"kind": "Rarity", "rarities": ["common"], "limit": 2}], bins=3)
    assert pick(s3, c, counts={1: 2})["bin"] == 3                        # no overflow bin: the end bin


def test_copies_condition():
    s = setup([{"kind": "Copies", "min": 1, "dupeBy": "exact", "trump": True}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "A"}, copiesExact=0)["bin"] == 2
    assert pick(s, {"name": "A"}, copiesExact=1)["bin"] == 1
    s = setup([{"kind": "Copies", "min": 3, "dupeBy": "name"}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "A"}, copiesName=2)["bin"] == 2 and pick(s, {"name": "A"}, copiesName=3)["bin"] == 1
    assert rules.describe(rules._rule({"kind": "Copies", "min": 1})) == "Copy 2+ (same printing)"


def test_scan_only_and_flagged():
    s = setup([{"kind": "Price", "max": 1}, {"kind": "Anything"}], bins=3, scanOnly=True)
    assert rules.choose(s, {"name": "A", "price": 0.2})["bin"] == 3
    assert rules.choose(s, {"name": "A", "price": 0.2}, flagged=True)["wanted"] == 0


def test_presets_new_sorts():
    base = rules.default_setup(8)
    mv = rules.apply_preset(base, "Mana value")
    assert [rules.choose(mv, {"name": "A", "manaValue": v})["bin"] for v in (0, 1, 2, 3, 4, 5, 6, 9)] == [1, 2, 3, 4, 5, 6, 7, 7]
    fin = rules.apply_preset(base, "Finish")
    assert rules.choose(fin, {"name": "A", "finish": "foil"})["bin"] == 6       # non-foils get bins 1-5 (A-Z)
    sift = rules.apply_preset(dict(base, siftMin=10, thenBy="Rarity"), "Sift")
    assert sift["rules"][0]["trump"] and sift["rules"][0]["min"] == 10
    assert rules.choose(sift, {"name": "A", "price": 30, "rarity": "common"})["bin"] == 1
    assert rules.choose(sift, {"name": "A", "price": 1, "rarity": "uncommon"})["label"].startswith("Uncommon")
    sift_a = rules.apply_preset(dict(base, thenBy="Alphabet", binsInUse=4), "Sift")
    assert rules.choose(sift_a, {"name": "Zap", "price": 1})["bin"] != 1


def test_fill_uses_every_bin_and_follows_the_bin_count():
    labels = lambda s: rules.bin_labels(s)[:s["binsInUse"]]
    p9 = rules.apply_preset(rules.default_setup(9), "Price")
    assert labels(p9) == ["Up to $0.5", "$0.5–1", "$1–5", "$5–10", "$10–25", "$25–50", "$50–100", "Over $100", "Flagged + everything else"]
    assert labels(rules.rescale(p9, 4)) == ["Up to $1", "$1–10", "Over $10", "Flagged + everything else"]
    r9 = rules.apply_preset(rules.default_setup(9), "Rarity")
    assert labels(r9)[:8] == ["Common and A–F", "Common and G–Q", "Common and R–Z", "Uncommon and A–L", "Uncommon and M–Z",
                              "Rare", "Mythic", "Special / bonus"]
    pick = lambda s, **c: rules.choose(s, dict({"name": "A"}, **c))["bin"]
    assert pick(r9, name="Zap", rarity="common") == 3 and pick(r9, name="Bolt", rarity="uncommon") == 4
    assert labels(rules.rescale(r9, 5))[:4] == ["Common", "Uncommon", "Rare", "Mythic + Special / bonus"]
    for by in rules.SORT_BY:
        if by != "Set":
            for n in range(2, 10):
                s = rules.apply_preset(rules.default_setup(n), by)
                assert len([r for r in s["rules"][:n - 1] if r]) == n - 1, (by, n)     # no empty bins
    hand = copy.deepcopy(r9)
    hand["rules"][0]["name"] = "My commons"
    assert rules.rescale(hand, 5)["rules"][:2] == hand["rules"][:2]                    # edited by hand: left alone
    assert rules.normalize(r9, 5)["rules"] == rules.rescale(r9, 5)["rules"]          # the machine's own bin count


def test_normalize_keeps_new_fields_and_windows_json():
    s = rules.normalize({"BinsInUse": 4, "ScanOnly": True, "MissingPrice": "0.1", "AlertAbove": 25,
                         "Rules": [{"Kind": "Price", "Min": 1, "Trump": True, "Limit": 5, "Also": [{"Kind": "Rarity", "Rarities": ["rare"]}]}]})
    assert s["scanOnly"] and s["missingPrice"] == 0.1 and s["alertAbove"] == 25 and s["binsInUse"] == 4
    r = s["rules"][0]
    assert r["trump"] and r["limit"] == 5 and r["also"][0]["kind"] == "Rarity"
    json.dumps(s)
    assert rules.normalize(rules.normalize(s)) == rules.normalize(s)


# ------------------------------------------------------------------------------------------ sessions
def test_session_lots_empty_bin_and_copies():
    with tempfile.TemporaryDirectory() as d:
        st = Store(d)
        s = setup([{"kind": "Color", "colors": ["R"], "limit": 2}, {"kind": "Overflow"}], bins=4)
        sess = st.new("Lots", "Sort", s)
        bins = [sess.add_card(b"\xff\xd8x", ident(card(f"Red {i}", 1.0, cid=f"r{i}")))["bin"] for i in range(4)]
        assert bins == [1, 1, 2, 2]
        sess.empty_bin(1)                                                  # bin 1 emptied by hand: lot starts over
        assert sess.add_card(b"\xff\xd8x", ident(card("Red 9", 1.0, cid="r9")))["bin"] == 1
        assert sess.summary()["binNow"][1] == 1 and sess.summary()["lots"] == {1: 2}
        s2 = setup([{"kind": "Copies", "min": 1, "dupeBy": "name", "trump": True, "name": "Duplicates"}, {"kind": "Anything"}], bins=3)
        sess2 = st.new("Dupes", "Sort", s2)
        out = [sess2.add_card(b"\xff\xd8x", ident(card("Bolt", 1.0, setc=sc, cid="b-" + sc)))["bin"] for sc in ("M10", "M11", "LEA")]
        assert out == [2, 1, 1]
        sess2.review(1, "wrong")                                           # re-deciding doesn't count itself or later cards
        assert sess2.cards[0]["bin"] == 2


def test_missing_price_condition_pricing_and_default_condition():
    with tempfile.TemporaryDirectory() as d:
        st = Store(d)
        s = setup([{"kind": "Price", "max": 5}, {"kind": "Anything"}], bins=3, missingPrice=0.25, conditionPricing=True,
                  defaultCondition="Lightly Played")
        sess = st.new("Pricing", "Catalog", rules.normalize(s, 3))
        c = card("No price", None, cid="np")
        c["prices"] = {"nonfoil": None, "foil": None}
        a = sess.add_card(b"\xff\xd8x", ident(c))
        assert a["price"] == 0.25 and a["priceAssumed"] and a["bin"] == 1 and a["condition"] == "Lightly Played"
        b = sess.add_card(b"\xff\xd8x", ident(card("Dear", 10.0, cid="dear")))
        assert b["price"] == 8.5                                           # $10 x Lightly Played 0.85
        sess.review(2, "ok", condition="Heavily Played")
        assert sess.cards[1]["price"] == 5.0


def test_alerts_valuable_watch_lot():
    with tempfile.TemporaryDirectory() as d:
        st = Store(d)
        s = setup([{"kind": "Price", "max": 100, "limit": 2}, {"kind": "Anything"}], bins=3, alertAbove=20,
                  watch="Black Lotus\nSol Ring")
        sess = st.new("Alerts", "Sort", s)
        a = sess.add_card(b"\xff\xd8x", ident(card("Shock", 30.0, cid="s")))
        assert [x["kind"] for x in a["alerts"]] == ["valuable"]
        b = sess.add_card(b"\xff\xd8x", ident(card("Sol Ring", 1.0, cid="sr")))
        kinds = [x["kind"] for x in b["alerts"]]
        assert "watch" in kinds and "lot" in kinds                         # the second card fills the lot of 2
        assert not sess.add_card(b"\xff\xd8x", ident(card("Opt", 0.1, cid="o")))["alerts"]


def test_confirm_pinned_up_to_a_price():
    with tempfile.TemporaryDirectory() as d:
        sess = Store(d).new("Pins", "Catalog", rules.default_setup(3))
        sess.add_card(b"\xff\xd8x", ident(card("Cheap", 0.5, cid="c")))
        sess.add_card(b"\xff\xd8x", ident(card("Dear", 50.0, cid="d")))
        assert sess.confirm_pinned(max_price=5) == 1
        assert [c["n"] for c in sess.cards_for("pinned")] == [2]


# ------------------------------------------------------------------------------------------ collection
def _session_with_cards(d, n_dupes=2):
    sess = Store(os.path.join(d, "s")).new("Box 1", "Catalog", rules.default_setup(3))
    for _ in range(n_dupes):
        sess.add_card(b"\xff\xd8x", ident(card("Lightning Bolt", 2.0, cid="bolt")))
    sess.add_card(b"\xff\xd8x", ident(card("Sol Ring", 30.0, "uncommon", "CMM", "", cid="sol", typeline="Artifact", mv=1.0)))
    sess.add_card(b"\xff\xd8x", ident(card("Maybe", 1.0, cid="maybe"), pinned=False))
    sess.add_card(b"\xff\xd8x", {"noCard": True})
    return sess


def test_cheap_basics_stay_out():
    import basics
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools", "app-check", "basics_cases.json"), encoding="utf-8") as f:
        for what, *c, over, art, want in json.load(f):
            assert basics.stays_out(*c, (over, art)) == want, what
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        def land(number, price, sid):
            c = card("Island", price, "common", "DMU", "", cid=sid, typeline="Basic Land — Island"); c["number"] = number; return ident(c)
        def scans():
            s = _session_with_cards(d, 1)
            for _ in range(3):
                s.add_card(b"\xff\xd8x", land("265", 0.2, "isl"))
            s.add_card(b"\xff\xd8x", land("9999", 0.2, "art"))           # not a normal one
            return s
        r = inv.commit_session(scans(), "", "", [])
        assert (r["added"], r["basics"]) == (3, 3) and inv.stats()["cards"] == 3
        inv.con.execute("CREATE TABLE IF NOT EXISTS cloud_folders (id TEXT PRIMARY KEY, name TEXT, kind TEXT, deleted INTEGER)")
        inv.con.execute("INSERT INTO cloud_folders VALUES ('b', 'Eluge', 'deckbox', 0)")
        r = inv.commit_session(scans(), "", "Eluge", [])
        assert (r["added"], r["basics"]) == (6, 0)                         # a deck keeps its basics, and the collection doesn't count them
        assert inv.query({"location": "Eluge"})["cards"] == 6 and inv.query({})["cards"] == inv.stats()["cards"] == 6
        assert inventory.daily_value(inv)["cards"] == 6
        for rule, n in (((0.1, 0), 9), ((0, 0.2), 7), ((0.5, 0.2), 4)):      # 3 cheap Islands, 2 cheap special ones, 4 other cards
            inv.set_basic_rule(rule); assert (inv.query({})["cards"], inv.stats()["cards"]) == (n, n), rule
        assert basics.rule_of({"over": 1, "art": "x"}) == (1.0, 0.0) and basics.rule_of(None) == basics.RULE


def test_collection_commit_filter_edit_export():
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        sess = _session_with_cards(d)
        r = inv.commit_session(sess, "Main shop", "Shelf A", ["bulk", "box1"])
        assert r == {"added": 2 + 1, "needsReview": 1, "basics": 0, "proxies": 0}                     # 2 bolts + sol ring; the unsure one waits
        assert inv.commit_session(sess, "Main shop", "Shelf A", [])["added"] == 0     # twice is safe
        q = inv.query({})
        assert q["lines"] == 2 and q["cards"] == 3 and q["value"] == 34.0
        bolt = next(i for i in q["items"] if i["name"] == "Lightning Bolt")
        assert bolt["qty"] == 2 and bolt["tags"] == ["bulk", "box1"] and bolt["store"] == "Main shop"
        sess.review(4, "ok")                                               # now the unsure card is reviewed
        assert inv.commit_session(sess, "Main shop", "Shelf B", [])["added"] == 1
        assert inv.query({"location": "Shelf B"})["lines"] == 1
        assert inv.query({"q": "sol"})["lines"] == 1 and inv.query({"type": "Artifact"})["lines"] == 1
        assert inv.query({"minPrice": 10})["lines"] == 1 and inv.query({"tag": "box1"})["lines"] == 2
        assert inv.query({"sort": "price", "dir": "desc"})["items"][0]["name"] == "Sol Ring"
        assert [namesearch.name_rank(n, "fear") for n in ("Fear", "Fire // Fear", "Fear of the Dark", "Fearless Skald", "Primal Fear",
                "Akiri, Fearless Voyager", "Unfeared", "Opt")] == [0, 1, 2, 3, 4, 5, 6, 7]
        assert namesearch.name_rank("Witch-king, Sky Scourge", "witch king") == 2 and namesearch.name_rank("Opt", "!") == 7
        # closest name first, before the chosen sort; punctuation doesn't matter
        for i, n in enumerate(("Akiri, Fearless Voyager", "Fearless Skald", "Fear")):
            inv.con.execute("INSERT INTO items (name, set_code, set_name, tags, note, signed_by, qty, price, altered, misprint, signed, location) VALUES (?,'x','X','','','',1,?,0,0,0,'rank')", (n, 9 - i))
        ranked = [x["name"] for x in inv.query({"q": "fear", "sort": "price", "dir": "desc"})["items"]]
        assert ranked == ["Fear", "Fearless Skald", "Akiri, Fearless Voyager"]
        assert inv.query({"q": "akiri fearless"})["lines"] == 1
        miss = inv.query({"q": "feerless", "sort": "price", "dir": "desc"})          # misspelled: the closest names, and it says so
        assert miss["close"] and sorted(x["name"] for x in miss["items"]) == ["Akiri, Fearless Voyager", "Fearless Skald"]
        assert not inv.query({"q": "fearless"})["close"] and inv.query({"q": "zzzz"})["lines"] == 0
        inv.con.execute("DELETE FROM items WHERE location = 'rank'")
        assert inv.query({"limit": 1, "offset": 1})["items"][0]["name"] != inv.query({"limit": 1})["items"][0]["name"]
        f = inv.facets()
        assert f["stores"] == ["Main shop"] and set(f["locations"]) == {"Shelf A", "Shelf B"} and "bulk" in f["tags"]
        ids = [bolt["id"]]
        assert inv.bulk_edit({"ids": ids}, {"condition": "Lightly Played", "location": "Shelf C", "addTags": "sale",
                                           "removeTags": ["bulk"], "priceFactor": 0.5}) >= 1
        b2 = inv.query({"ids": ids})["items"][0]
        assert b2["condition"] == "Lightly Played" and b2["location"] == "Shelf C" and "sale" in b2["tags"] \
            and "bulk" not in b2["tags"] and b2["price"] == 1.0
        out = dict(inv.export({}, ["ManaBox", "Moxfield", "TCGplayer", "General"]))
        assert "ManaBox.csv" in out and "Lightning Bolt" in out["ManaBox.csv"] and "General" not in " ".join(out)
        assert "2 Lightning Bolt [M10]" in out["TCGplayer Mass Entry.txt"]
        assert inv.bulk_edit({"ids": ids}, {"delete": True}) == 1 and inv.stats()["lines"] == 2
        inv.add_name("store", "Online")
        assert "Online" in inv.facets()["stores"]


def test_an_edit_can_change_one_copy_and_an_added_copy_never_changes_the_others(tmp_path):
    inv = inventory.Inventory(tmp_path / "one.sqlite")
    with inv.lock:
        for n, q in (("A", 3), ("B", 1)):
            inv.con.execute("INSERT INTO items (card_id, name, finish, condition, price, qty, tags, location) VALUES (?, ?, 'nonfoil', 'Near Mint', 1, ?, '', 'Red box')", (n, n, q))
        inv.con.commit()

    def look():
        return sorted((r["name"], r["qty"], r["finish"], r["condition"], r["price"], r["location"]) for r in inv.con.execute("SELECT * FROM items"))
    a = {"ids": [1]}
    assert inv.bulk_edit(a, {"finish": "foil", "every": False}, lambda c, f: 5.0) == 1
    assert look() == [("A", 1, "foil", "Near Mint", 5.0, "Red box"), ("A", 2, "nonfoil", "Near Mint", 1.0, "Red box"), ("B", 1, "nonfoil", "Near Mint", 1.0, "Red box")]
    assert inv.bulk_edit(a, {"finish": "nonfoil", "every": False}) == 1 and look()[1][1] == 2 and len(look()) == 3       # nothing different: no extra line
    # the bug: one normal copy, set the count to 2 and the finish to foil
    for every in (True, False):
        inv.bulk_edit({"ids": [2]}, {"qty": 2, "finish": "foil", "every": every}, lambda c, f: 7.0)
        assert [x[1:5] for x in look() if x[0] == "B"] == [(1, "foil", "Near Mint", 7.0), (1, "nonfoil", "Near Mint", 1.0)]
        inv.con.execute("DELETE FROM items WHERE name = 'B' AND finish = 'foil'")
    assert inv.bulk_edit({"ids": [2]}, {"qty": 4}) == 1 and [x[1] for x in look() if x[0] == "B"] == [4]
    assert inv.bulk_edit({"ids": [1, 2]}, {"delete": True, "every": False}) == 2 and [x[1] for x in look()] == [1, 1, 3]
    assert inv.bulk_edit({"ids": [1]}, {"condition": "Damaged"}) == 1 and ("A", 1, "nonfoil", "Damaged", 1.0, "Red box") in look()
    inv.con.close()


def test_collection_edit_keeps_its_lines_when_the_filtered_field_changes(tmp_path):
    inv = inventory.Inventory(str(tmp_path / "inv.sqlite"))
    for n in ("A", "B"):
        inv.con.execute("INSERT INTO items (card_id, name, qty, location, tags) VALUES (?, ?, 1, 'Shelf A', '')", (n, n))
    assert inv.bulk_edit({"location": "Shelf A"}, {"location": "Shelf B", "addTags": "moved"}) == 2
    assert [i["tags"] for i in inv.query({"location": "Shelf B"})["items"]] == [["moved"], ["moved"]]
    assert inv.bulk_edit({"location": "Shelf B"}, {"addTags": "x"}) == 2


def test_changing_the_finish_changes_the_price(tmp_path):
    inv = inventory.Inventory(str(tmp_path / "inv.sqlite"))
    prices = {("leaf", "nonfoil"): 0.31, ("leaf", "foil"): 183.7, ("bolt", "nonfoil"): 2.0}
    for cid, fin, price in (("leaf", "foil", 183.7), ("bolt", "nonfoil", 1.5)):
        inv.con.execute("INSERT INTO items (card_id, name, finish, price, qty, tags) VALUES (?, ?, ?, ?, 1, '')", (cid, cid, fin, price))

    def edit(ch):
        inv.bulk_edit({}, ch, lambda cid, fin: prices.get((cid, fin)))
        return {i["name"]: i["price"] for i in inv.query({})["items"]}
    assert edit({"finish": "nonfoil"}) == {"leaf": 0.31, "bolt": 1.5}       # bolt already was: its price stays
    assert edit({"condition": "Damaged"}) == {"leaf": 0.31, "bolt": 1.5}
    assert edit({"finish": "foil"}) == {"leaf": 183.7, "bolt": None}        # not known: blank, not the other finish's
    assert edit({"finish": "nonfoil", "priceSet": 9}) == {"leaf": 9, "bolt": 9}


def test_collection_filters_are_safe():
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "x", "y", [])
        assert inv.query({"q": "'; DROP TABLE items; --"})["lines"] == 0
        assert inv.query({"sort": "name; DROP TABLE items"})["lines"] >= 1
        assert inv.stats()["lines"] >= 1


# ------------------------------------------------------------------------------------------ notifications & systems check
def test_notify_only_for_chosen_kinds_and_reports_problems():
    s = {"notifyKinds": ["stop"], "notifyEmail": "me@example.com", "smtpHost": "127.0.0.1", "smtpPort": 1}
    assert ops.notify(s, "valuable", "t", "b", wait=True) == []           # not turned on: nothing sent
    probs = ops.notify(s, "stop", "t", "b", wait=True)
    assert probs and "Email failed" in probs[0]                            # no server there: says so, doesn't crash
    assert ops.send_email({}, "x", "y").startswith("Email isn't set up")
    assert ops.send_ntfy({}, "x", "y") == "No ntfy topic set."


def test_notify_email_is_sent():
    sent = []

    class FakeSMTP:
        def __init__(self, host, port, timeout=0): sent.append(("connect", host, port))
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def starttls(self): sent.append("tls")
        def login(self, u, p): sent.append(("login", u))
        def send_message(self, msg): sent.append(("msg", msg["To"], msg["Subject"]))
    real, ops.smtplib.SMTP = ops.smtplib.SMTP, FakeSMTP
    try:
        s = {"notifyKinds": ["stop"], "notifyEmail": "me@example.com", "smtpHost": "mail.example.com", "smtpUser": "u", "smtpPassword": "p"}
        assert ops.notify(s, "stop", "Jam", "Card jammed", wait=True) == []
    finally:
        ops.smtplib.SMTP = real
    assert ("msg", "me@example.com", "Jam") in sent and "tls" in sent and ("login", "u") in sent


# ------------------------------------------------------------------------------------------ the API, end to end (sim)
def _server(tmp):
    import app
    import yaml
    cfg = yaml.safe_load(open(os.path.join(os.path.dirname(app.__file__), "config.yaml")))
    m = app.Machine(cfg, True, tmp)
    app.Handler.machine = m
    srv = app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return m, srv, f"http://127.0.0.1:{srv.server_port}"


def _call(base, path, body=None):
    req = urllib.request.Request(base + path, data=None if body is None else json.dumps(body).encode(),
                                 method="GET" if body is None else "POST")
    try:
        r = urllib.request.urlopen(req, timeout=10)
        data = r.read()
        return json.loads(data) if r.headers.get("Content-Type", "").startswith("application/json") else data.decode()
    except urllib.error.HTTPError as e:
        return json.loads(e.read())


def test_api_end_to_end():
    with tempfile.TemporaryDirectory() as d:
        m, srv, base = _server(d)
        try:
            opts = _call(base, "/api/setup-options")
            assert "Sift" in opts["presets"] and "Mana value" in opts["presets"] and "Copies" in opts["kinds"]
            sess = m.store.new("API box", "Catalog", rules.default_setup(3))
            sess.add_card(b"\xff\xd8x", ident(card("Lightning Bolt", 2.0, cid="bolt")))
            sess.add_card(b"\xff\xd8x", ident(card("Sol Ring", 30.0, cid="sol", typeline="Artifact")))
            sess.d["state"] = "stopped"
            sess.save()
            r = _call(base, f"/api/sessions/{sess.id}/commit", {"store": "Shop", "location": "Box 1", "tags": "a, b"})
            assert r["ok"] and r["added"] == 2 and r["collection"]["cards"] == 2
            col = _call(base, "/api/collection?q=bolt&sort=price&dir=desc")
            assert col["lines"] == 1 and col["items"][0]["tags"] == ["a", "b"]
            assert _call(base, "/api/collection/facets")["stores"] == ["Shop"]
            assert not _call(base, "/api/collection/edit", {"filter": {}, "changes": {"delete": True}})["ok"]   # never "everything" by accident
            assert _call(base, "/api/collection/edit", {"filter": {"q": "bolt"}, "changes": {"location": "Box 2"}})["changed"] == 1
            csv_text = _call(base, "/api/collection/export/ManaBox?location=Box%202")
            assert "Lightning Bolt" in csv_text and "Sol Ring" not in csv_text
            assert _call(base, "/api/collection/export/Roca")["ok"] is False
            assert _call(base, "/api/sessions?q=api")["sessions"][0]["name"] == "API box"
            assert _call(base, "/api/sessions?q=zzz")["sessions"] == []
            assert _call(base, f"/api/sessions/{sess.id}/rerun", {})["ok"]
            assert _call(base, "/api/setup-options")["lastName"] == "API box"
            m.session = sess
            e = _call(base, "/api/bins/empty", {"bin": 1})
            assert e["ok"] and sess.d["emptied"]["1"] == 2
            chk = _call(base, "/api/systems-check")
            assert chk["ok"] and any(c["name"] == "Storage" for c in chk["checks"]) and chk["problems"] == 0
            assert _call(base, "/api/lists/save", {"name": "Bulk wants", "text": "Sol Ring"})["lists"]["Bulk wants"] == "Sol Ring"
            st = _call(base, "/api/settings", {"notifyKinds": ["stop", "bogus", "lot"], "smtpPort": "2525", "smtpPassword": "secret",
                                               "notifyEmail": "me@example.com", "smtpHost": "127.0.0.1", "alertSound": False})
            pub = st["settings"]
            assert pub["notifyKinds"] == ["stop", "lot"] and pub["smtpPort"] == 2525 and pub["alertSound"] is False and pub["smtpPasswordSet"] is True
            assert "smtpPassword" not in pub and "secret" not in json.dumps(_call(base, "/api/state"))
            _call(base, "/api/settings", {"smtpPassword": ""})
            assert m.settings["smtpPassword"] == "secret"                  # blank keeps the saved one
            t = _call(base, "/api/notify/test", {})
            assert t["ok"] is False and "Email" in t["error"]               # no mail server in the test: a clear message
            m.notice("valuable", "Sol Ring is worth $30.00")
            assert _call(base, "/api/state")["notices"][-1]["text"].startswith("Sol Ring")
        finally:
            srv.shutdown()


def test_language_rule():
    s = setup([{"kind": "Language", "languages": ["ja", "de", "other"]}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "X", "price": 1, "lang": "ja"})["bin"] == 1
    assert pick(s, {"name": "X", "price": 1, "lang": "he"})["bin"] == 1        # any other language counts as "other"
    assert pick(s, {"name": "X", "price": 1, "lang": "en"})["bin"] == 2        # an English printing (even a Japanese-art showcase)
    assert pick(s, {"name": "X", "price": 1})["bin"] == 2                       # nothing known: English
    assert "Japanese" in rules.describe(s["rules"][0]) if hasattr(rules, "describe") else True


def test_game_changer_banned_treatment_rotation():
    s = setup([{"kind": "GameChanger"}, {"kind": "Banned", "formats": ["commander"]},
               {"kind": "Treatment", "treatments": ["borderless", "showcase"]}, {"kind": "Rotation"}, {"kind": "Anything"}], bins=6)
    base = {"name": "X", "price": 1, "layout": "normal"}
    assert pick(s, {**base, "gameChanger": True})["bin"] == 1
    assert pick(s, {**base, "banned": ["commander"]})["bin"] == 2
    assert pick(s, {**base, "borderColor": "borderless"})["bin"] == 3
    assert pick(s, {**base, "frameEffects": ["showcase"]})["bin"] == 3
    assert pick(s, {**base, "rotatesNext": True})["bin"] == 4
    assert pick(s, {**base})["bin"] == 5
    assert pick(s, {"name": "X", "price": 1})["bin"] == 5            # old catalog: no data, never matches


def test_full_sort_planner():
    import planner, random
    random.seed(1)
    names = [random.choice(["S", "Sh", "So", "Sa", "A", "B", "M", "T"]) + "".join(random.choice("abcdefghij") for _ in range(5)) for _ in range(600)]
    plan = planner.plan_sort(names, bins=8, hand_max=40)
    assert plan["passes"][0]["cards"] == 600 and len(plan["passes"][0]["bins"]) <= 8
    # every card ends up in a pile of at most 40 (or one name), following the plan's bins
    s = setup([{"kind": "Letters", "letters": "SA-SH"}, {"kind": "Anything"}], bins=3)
    assert pick(s, {"name": "Sage of Mysteries", "price": 1})["bin"] == 1
    assert pick(s, {"name": "Shivan Dragon", "price": 1})["bin"] == 1
    assert pick(s, {"name": "Sol Ring", "price": 1})["bin"] == 2
    assert pick(s, {"name": "+2 Mace", "price": 1})["bin"] == 2
    for step in plan["passes"]:
        assert sum(b["cards"] for b in step["bins"]) == step["cards"]


def test_daily_reprice():
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "", "", [])
        before = inventory.daily_value(inv)["value"]
        r = inventory.daily_value(inv, lambda cid, fin: 100.0)
        assert r["value"] > before and r["moved"] >= 1
        assert inv.stats()["value"] == r["value"]


def test_pack_builder():
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "", "", [])
        r = inventory.build_packs(inv, {}, 2, {"common": 1, "any": 1}, seed=1)
        assert len(r["packs"]) == 2 and sum(len(p["cards"]) for p in r["packs"]) <= 4
        names = [c["name"] for p in r["packs"] for c in p["cards"]]
        assert len(names) == len(set(map(id, [c for p in r["packs"] for c in p["cards"]])))


def test_bin_targets_go_to_binders():
    """Each bin can be tagged with a binder/box: the CSV's Binder Name column and the collection's location follow it."""
    import exports, rules
    setup = rules.normalize({"binsInUse": 4, "binTargets": {"1": {"name": "Green box", "kind": "box"}, "3": {"name": "Trade binder", "kind": "trade"}, "9": {"name": "x"}}})
    assert setup["binTargets"] == {"1": {"name": "Green box", "kind": "box"}, "3": {"name": "Trade binder", "kind": "trade"}}
    card = {"id": "c1", "name": "Llanowar Elves", "setCode": "dom", "number": "168", "rarity": "common", "lang": "en"}
    cards = [{"n": 1, "card": card, "finish": "nonfoil", "bin": 1}, {"n": 2, "card": card, "finish": "nonfoil", "bin": 1},
             {"n": 3, "card": card, "finish": "nonfoil", "bin": 3}, {"n": 4, "card": card, "finish": "nonfoil", "bin": 2},
             {"n": 5, "card": card, "finish": "nonfoil", "bin": 2, "dropped": 3}]
    text = dict(exports.write(cards, ["ManaBox", "General"], setup))
    lines = [l for l in text["ManaBox.csv"].splitlines()[1:]]
    assert any(l.endswith(",Green box,box,") and ",2," in l for l in lines)
    assert any(l.endswith(",Trade binder,trade,") and ",2," in l for l in lines)     # bin 3 + the card that dropped into bin 3
    assert any(l.endswith(",,,") and ",1," in l for l in lines)                      # bin 2: no binder
    assert "Binder Name" in text["ManaBox.csv"].splitlines()[0] and "Green box" in text["All details.csv"]
    assert rules.bin_target(setup, cards[4])["name"] == "Trade binder"


def test_scan_for_a_friend(monkeypatch):
    """A friend's session: his login sits only on the session, Send uploads only its cards to his account (bins → his
    binders, a missing box made for him), then he's signed out and no token is left."""
    import cloud, guest, rules
    calls = []

    def fake(method, path, body=None, token=None, headers=None, timeout=30):
        calls.append((method, path, body, token))
        if path.startswith("/auth/v1/token?grant_type=password"):
            assert body["password"] == "pw"
            return {"access_token": "A1", "refresh_token": "R1", "user": {"id": "friend-1"}}
        if path.startswith("/auth/v1/token?grant_type=refresh_token"):
            return {"access_token": "A2", "refresh_token": "R2", "user": {"id": "friend-1"}}
        if path.startswith("/rest/v1/folders?select"):
            return [{"id": "f-green", "name": "Green box", "kind": "box"}]
        return None
    monkeypatch.setattr(cloud, "_call", fake)

    r = guest.sign_in("buddy@example.com", "pw")
    assert r["ok"] and r["folders"] == [{"name": "Green box", "kind": "box"}] and "refresh" not in r

    class S:
        id = "s1"; saved = 0
        def __init__(self):
            self.d = {}
            self.setup = rules.normalize({"binsInUse": 4, "binTargets": {"1": {"name": "Green box", "kind": "box"}, "2": {"name": "Trades", "kind": "trade"}}})
            card = {"id": "c1", "name": "Llanowar Elves", "setCode": "dom", "number": "168", "rarity": "common", "lang": "en", "prices": {"nonfoil": 0.25}}
            self.cards = [{"n": 1, "card": card, "finish": "nonfoil", "bin": 1}, {"n": 2, "card": card, "finish": "nonfoil", "bin": 1},
                          {"n": 3, "card": card, "finish": "nonfoil", "bin": 2}, {"n": 4, "card": card, "finish": "nonfoil", "bin": 4, "flagged": True}]
        def save(self): self.saved += 1
    s = S()
    assert guest.attach(s, r["id"]) and s.d["guest"]["refresh"] == "R1" and "pw" not in str(s.d)
    assert guest.info(s) == {"email": "buddy@example.com", "sentAt": None, "sent": None, "lines": None, "skipped": None}
    out = guest.send(s)
    assert out["ok"] and out["sent"] == 3 and out["skipped"] == 1 and out["newBoxes"] == ["Trades"], out
    items = [c for c in calls if c[1].startswith("/rest/v1/items")][0][2]
    assert {i["user_id"] for i in items} == {"friend-1"} and sorted((i["folder_id"] is not None, i["qty"]) for i in items) == [(True, 1), (True, 2)]
    assert any(c[1].startswith("/auth/v1/logout") for c in calls)
    assert "refresh" not in s.d["guest"] and s.d["guest"]["sent"] == 3
    assert not guest.send(s)["ok"]                                 # can't send twice without signing in again


def test_everything_else_over_several_bins_and_flagged_only_end():
    """Eric's setup: 1 = $5-10, 2 = over $10, 3 = LTR + LTC, 4-8 = everything else (shared), 9 = Flagged only."""
    s = setup([{"kind": "Price", "min": 5, "max": 10}, {"kind": "Price", "min": 10}, {"kind": "Set", "sets": ["LTR", "LTC"]}]
              + [{"kind": "Anything"}] * 5, bins=9)
    bulk = {"name": "Bulk", "price": 0.5, "setCode": "M10"}
    assert rules.choose(s, {"name": "A", "price": 7, "setCode": "M10"})["bin"] == 1
    assert rules.choose(s, {"name": "A", "price": 25, "setCode": "M10"})["bin"] == 2
    assert rules.choose(s, {"name": "A", "price": 1, "setCode": "ltc"})["bin"] == 3
    assert rules.choose(s, bulk)["bin"] == 4                                       # all empty: the first one
    assert rules.choose(s, bulk, ctx={"counts": {4: 300, 5: 0}})["bin"] == 4                 # fills in order
    assert rules.choose(s, bulk, ctx={"full": {4}})["bin"] == 5                              # bin 4 full: on to 5
    assert rules.choose(s, bulk, ctx={"full": {4, 5, 7}})["bin"] == 6
    assert rules.choose(s, bulk, ctx={"full": {4, 5, 6, 7, 8}})["bin"] == 4                  # all full: the machine waits
    assert "bins 4, 5, 6, 7, 8 fill in order" in rules.choose(s, bulk)["reason"]
    assert rules.has_spare_bin(s, 4, [4]) and not rules.has_spare_bin(s, 4, [4, 5, 6, 7, 8])
    assert not rules.has_spare_bin(s, 3, [3]) and not rules.has_spare_bin(s, 9, [9])
    assert rules.choose(s, bulk, flagged=True)["bin"] == 9
    assert rules.bin_labels(s)[-1] == "Flagged"
    # a single Everything bin works as before; named copies still share; a lot size keeps the old fill-in-order
    one = setup([{"kind": "Anything"}], bins=5)
    assert rules.choose(one, bulk, ctx={"counts": {1: 50}})["bin"] == 1
    named = setup([{"kind": "Anything", "name": "Bulk A"}, {"kind": "Anything", "name": "Bulk B"}], bins=5)
    assert rules.choose(named, bulk, ctx={"full": {1}})["bin"] == 2
    lots = setup([{"kind": "Anything", "limit": 2}, {"kind": "Anything", "limit": 2}], bins=5)
    assert rules.choose(lots, bulk, ctx={"counts": {1: 1}})["bin"] == 1
    assert rules.choose(lots, bulk, ctx={"counts": {1: 2}})["bin"] == 2
    assert rules.bin_labels(lots)[-1] == "Flagged + everything else"


def test_a_session_is_all_there_after_the_power_goes_out():
    import json, sessions
    with tempfile.TemporaryDirectory() as d:
        s = _session_with_cards(d)
        n = len(s.cards); whole = os.path.join(s.folder, "session.json"); size = os.path.getsize(whole)
        s.mark_dropped(1, 3); s.review(2, "ok", note="fine")
        assert os.path.getsize(whole) == size and os.path.exists(os.path.join(s.folder, "changes.jsonl"))       # only the cards that changed were written
        same = lambda a, b: json.loads(json.dumps(a)) == json.loads(json.dumps(b))
        root = os.path.dirname(s.folder)
        with open(os.path.join(s.folder, "changes.jsonl"), "a") as f:
            f.write('{"save": 1, "card": {"n": 1, "na')                               # cut off in the middle
        again = sessions.Store(root).get(s.id)
        assert len(again.cards) == n and same(again.d, s.d) and again.cards[0]["dropped"] == 3
        old = open(os.path.join(s.folder, "changes.jsonl")).read()
        again.mark_dropped(1, 4)                                                       # the first save after a start writes everything
        assert not os.path.exists(os.path.join(s.folder, "changes.jsonl"))
        with open(os.path.join(s.folder, "changes.jsonl"), "w") as f:
            f.write(old)                                                               # power out before the old changes were removed: they don't count
        assert sessions.Store(root).get(s.id).cards[0]["dropped"] == 4
        again.mark_dropped(1, 5); again.zip_bytes(); assert json.load(open(whole))["cards"][0]["dropped"] == 5
