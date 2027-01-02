"""Two-way sync between the machine's collection and the cloud library, against a pretend Supabase."""
import os, re, tempfile, urllib.parse
import cloud, exports, inventory
from test_features import _session_with_cards


class FakeServer:
    def __init__(self):
        self.proxies, self.wishes, self.down, self.old, self.asked = [], [], False, False, 0
        self.t = 0; self.tables = {"items": {}, "folders": {}, "decks": {}, "deck_cards": {}, "logs": {}}
    def stamp(self):
        self.t += 1; return f"2026-12-15T00:00:{self.t:02d}+00:00"
    def __call__(self, method, path, body=None, token=None, headers=None, timeout=30):
        if path.startswith("/auth/"):
            return {"access_token": "a", "refresh_token": "r", "expires_in": 3600, "user": {"id": "user-1"}}
        table = path.split("/rest/v1/")[1].split("?")[0]
        self.asked += 1
        if table == "rpc/sync_marks":
            if self.old:
                raise RuntimeError("404: no such function")
            return {t: max((r["updated_at"] for r in rows.values()), default=None) for t, rows in self.tables.items()}
        if table == "rpc/wish_added":
            if self.down:
                raise RuntimeError("500: down")
            self.wishes.append(body)
            return {"taken": 1, "ask": 1}
        if table == "rpc/proxy_added":
            if self.down:
                raise RuntimeError("500: down")
            self.proxies.append(body)
            return {"added": 1}
        q = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
        rows = self.tables[table]
        if method == "POST":
            assert len({frozenset(r) for r in body}) == 1, "All object keys must match"      # as the real one insists
            for r in body:
                rows[r["id"]] = {**rows.get(r["id"], {}), **r, "updated_at": self.stamp()}
            return None
        if method == "PATCH":
            for i in re.match(r"in\.\((.*)\)", q["id"][0]).group(1).split(","):
                if i in rows: rows[i].update(body, updated_at=self.stamp())
            return None
        since = q["updated_at"][0][3:]
        out = sorted((r for r in rows.values() if r["updated_at"] > since), key=lambda r: r["updated_at"])
        off = int(q.get("offset", ["0"])[0]); return out[off:off + 1000]


def test_two_way_sync():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        settings = {}
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "Home", "Box 1", [])
        c = cloud.Cloud(settings, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv)
        r = c.push(inv)
        assert r["ok"] and r["sent"] == 2 and r["boxes"] == 1
        assert any(f["name"] == "Box 1" and f["kind"] == "box" for f in srv.tables["folders"].values())
        assert c.push(inv)["sent"] == 0                                    # nothing changed: nothing sent (no ping-pong)
        # the phone adds a card to Box 1 and changes a sorter line's quantity
        box = next(f["id"] for f in srv.tables["folders"].values())
        srv.tables["items"]["phone-1"] = {"id": "phone-1", "card_id": "x1", "name": "Sol Ring", "set_code": "CMM", "qty": 2, "finish": "foil",
                                          "condition": "Near Mint", "folder_id": box, "deleted": False, "tags": ["new"], "updated_at": srv.stamp()}
        bolt = next(i for i in srv.tables["items"].values() if i["name"] == "Lightning Bolt")
        bolt.update(qty=7, updated_at=srv.stamp())
        r = c.push(inv)
        assert r["received"] == 2 and r["sent"] == 0
        rows = {x["name"]: x for x in inv.query({})["items"]}
        assert rows["Lightning Bolt"]["qty"] == 7
        sol = [x for x in inv.query({})["items"] if x["name"] == "Sol Ring" and x["finish"] == "foil"][0]
        assert sol["qty"] == 2 and sol["location"] == "Box 1"
        assert c.push(inv)["sent"] == 0                                    # what came in isn't sent back
        # edit on the machine goes up; delete on the machine goes up; delete in the app comes down
        inv.bulk_edit({"ids": [rows["Lightning Bolt"]["id"]]}, {"qty": 3})
        assert c.push(inv)["sent"] == 1 and srv.tables["items"][bolt["id"]]["qty"] == 3
        inv.bulk_edit({"ids": [sol["id"]]}, {"delete": True})
        c.push(inv); assert srv.tables["items"]["phone-1"]["deleted"] is True
        srv.tables["items"][bolt["id"]].update(deleted=True, updated_at=srv.stamp())
        c.push(inv); assert all(x["name"] != "Lightning Bolt" for x in inv.query({})["items"])


def test_what_a_session_adds_is_checked_against_the_wishlist_once():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        c = cloud.Cloud({}, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv); c.push(inv)
        sess = _session_with_cards(d); inv.commit_session(sess, "Home", "Box 1", [])
        srv.down = True; assert c.push(inv)["sent"] == 2 and not srv.wishes       # trouble: the cards still go, and it's tried again
        srv.down = False; c.push(inv)
        assert len(srv.wishes) == 1 and sorted((x["name"], x["qty"], x["finish"]) for x in srv.wishes[0]["cards"]) == [("Lightning Bolt", 2, "nonfoil"), ("Sol Ring", 1, "nonfoil")]
        inv.commit_session(sess, "Home", "Box 1", []); inv.bulk_edit({"q": "Sol"}, {"location": "Box 2"}); c.push(inv)
        assert len(srv.wishes) == 1                                               # added before, or moved: nothing new
        srv.tables["folders"]["l"] = {"id": "l", "name": "Cube", "kind": "list", "deleted": False, "updated_at": srv.stamp()}; c.push(inv)
        inv.commit_session(_session_with_cards(d), "Home", "Cube", []); c.push(inv)
        assert len(srv.wishes) == 1                                               # a list isn't owned


def test_a_scanned_proxy_goes_on_the_list_of_proxies_not_in_the_collection():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        c = cloud.Cloud({}, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv); c.push(inv)
        sess = _session_with_cards(d); n = next(i for i, x in enumerate(sess.cards, 1) if x["card"]["name"] == "Lightning Bolt")
        total = sess.summary()["total"]; assert sess.review(n, None, proxy=True)["proxy"] and not sess.cards[n - 1]["verdict"] and sess.summary()["total"] < total
        text = dict(exports.write(sess.cards, ["ManaBox", "Moxfield", "CardKingdomSell"]))
        assert sum(",true,," in l for l in text["ManaBox.csv"].splitlines()) == 1 and '"True"' in text["Moxfield.csv"] and "Lightning Bolt\",\"" not in text["Card Kingdom Sell List.csv"]
        r = inv.commit_session(sess, "Home", "Box 1", []); assert (r["added"], r["proxies"]) == (2, 1)
        srv.down = True; c.push(inv); assert not srv.proxies                       # trouble: it's tried again
        srv.down = False; c.push(inv); c.push(inv)
        assert [(x["name"], x["qty"]) for b in srv.proxies for x in b["cards"]] == [("Lightning Bolt", 1)]
        assert inv.commit_session(sess, "Home", "Box 1", [])["proxies"] == 0         # safe to do twice


def test_stale_machine_resyncs_instead_of_resending_purged_lines():
    """A machine away longer than the cloud keeps deletes drops lines the cloud purged, keeps its own recent edits."""
    import datetime as dt
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        settings = {}
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "Home", "Box 1", [])
        c = cloud.Cloud(settings, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv); c.push(inv)
        assert not c.stale()
        rows = {x["name"]: x for x in inv.query({})["items"]}
        assert len(rows) == 2
        # while the machine is off for 40 days: the app deletes every line and the Box, and the cloud purges them
        srv.tables["items"].clear(); srv.tables["folders"].clear()
        settings["cloudLastPull"] = (dt.datetime.now() - dt.timedelta(days=40)).isoformat(timespec="seconds")
        assert c.stale()
        # the machine changed one line just now (kept and sent); the other line is clean (dropped, not sent back)
        inv.bulk_edit({"ids": [rows["Lightning Bolt"]["id"]]}, {"qty": 5})
        r = c.push(inv)
        assert r["ok"], r
        left = inv.query({})["items"]
        assert [x["name"] for x in left] == ["Lightning Bolt"]
        assert [i["name"] for i in srv.tables["items"].values()] == ["Lightning Bolt"]
        assert not c.stale()                                               # caught up: normal syncs again
        # an old unsent edit (older than the cloud keeps deletes) is dropped too
        settings["cloudLastPull"] = (dt.datetime.now() - dt.timedelta(days=40)).isoformat(timespec="seconds")
        srv.tables["items"].clear()
        inv.bulk_edit({"ids": [left[0]["id"]]}, {"qty": 6})
        with inv.lock:
            inv.con.execute("UPDATE items SET updated_at = '2020-01-01T00:00:00'"); inv.con.commit()
        c.push(inv)
        assert inv.query({})["items"] == [] and srv.tables["items"] == {}


def test_existing_binder_is_used_renames_come_in_and_mixed_edits_go_up():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "Home", "Box 1", [])
        srv.tables["folders"]["f1"] = {"id": "f1", "name": "Box 1", "kind": "binder", "deleted": False, "updated_at": srv.stamp()}
        srv.tables["items"]["p1"] = {"id": "p1", "card_id": "x1", "name": "Sol Ring", "qty": 2, "folder_id": "f1", "deleted": False,
                                     "source": "phone", "updated_at": srv.stamp()}
        c = cloud.Cloud({}, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv)
        r = c.push(inv)
        assert r["ok"] and r["boxes"] == 0 and list(srv.tables["folders"]) == ["f1"]       # no second "Box 1"
        assert {i["folder_id"] for i in srv.tables["items"].values()} == {"f1"}
        srv.tables["folders"]["f1"].update(name="Trades", updated_at=srv.stamp())
        assert c.push(inv)["sent"] == 0
        assert {x["location"] for x in inv.query({})["items"]} == {"Trades"}
        inv.bulk_edit({"q": ""}, {"condition": "Damaged"})                                  # sorter lines and an app line in one go
        r = c.push(inv)
        assert r["ok"] and r["sent"] == 3, r
        assert srv.tables["items"]["p1"]["source"] == "phone" and len(srv.tables["folders"]) == 1


def test_decks_come_in_and_fill_the_bins_as_they_are_now():
    """The same story as Decks_come_in_and_fill_the_bins_as_they_are_now in CloudSyncTests.cs."""
    import rules
    srv = FakeServer(); cloud._call = srv
    put = lambda table, id, **row: srv.tables[table].update({id: {**srv.tables[table].get(id, {}), "id": id, "deleted": False, **row, "updated_at": srv.stamp()}})
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        inv.commit_session(_session_with_cards(d), "Home", "Box 1", [])                    # has a Lightning Bolt
        owned = inv.query({"q": "Lightning Bolt"})["items"][0]["qty"]
        put("decks", "d1", name="Burn", format="modern")
        put("deck_cards", "c1", deck_id="d1", card_id="bolt", name="Lightning Bolt", qty=owned + 3, board="main")
        put("deck_cards", "c2", deck_id="d1", card_id="fable", name="Fable of the Mirror-Breaker // Reflection of Kiki-Jiki", qty=1, board="commander")
        put("deck_cards", "c3", deck_id="d1", card_id="x", name="Black Lotus", qty=1, board="maybe")
        c = cloud.Cloud({}, lambda: None, log=lambda t: None)
        assert inv.decks() == [] and inv.deck_list("d1", False) is None                    # never signed in
        c.sign_in("e@x", "pw"); c.relink(inv)
        assert c.push(inv)["ok"]
        assert inv.decks() == [{"id": "d1", "name": "Burn", "format": "modern", "cards": owned + 4, "missing": 4}]

        class Printing: set_code, collector_number = "m10", "146"
        look = lambda ids: {"bolt": Printing}
        assert inv.deck_list("d1", True, look) == ("Burn", "1 Fable of the Mirror-Breaker // Reflection of Kiki-Jiki\n3 Lightning Bolt (M10) 146")

        s = rules.normalize({"binsInUse": 3, "WatchDeckId": "d1", "Rules": [{"Kind": "Deck", "DeckId": "d1", "DeckMissing": True},
                             {"Kind": "Price", "OrGroups": [[{"Kind": "List", "DeckId": "gone", "DeckName": "Old", "DeckList": "1 Opt"}]]}]})
        assert rules.uses_decks(s) and not rules.uses_decks(rules.default_setup())
        fill = lambda: rules.use_decks(s, lambda did, missing: inv.deck_list(did, missing))
        fill()
        assert rules.describe(s["rules"][0]) == "Burn (4 missing)" and len(rules.parse_deck(s["watch"])) == 2
        assert s["rules"][1]["orGroups"][0][0]["deckList"] == "1 Opt"                      # a deck that's gone keeps its list
        # edited in the app: the next sort uses the new deck, even between two full syncs
        put("deck_cards", "c1", qty=owned + 1); put("deck_cards", "c2", deleted=True)
        c.refresh_decks(inv); fill()
        assert s["rules"][0]["deckList"] == "1 Lightning Bolt"
        put("decks", "d1", deleted=True)
        c.push(inv)
        assert inv.decks() == []


def test_cards_out_of_a_box_keep_their_own_line_and_say_which_box():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        c = cloud.Cloud({}, lambda: None, log=lambda t: None)
        assert inv.opened() == [] and inv.basic_rule(known=True) is None  # never signed in
        c.sign_in("e@x", "pw"); c.relink(inv)
        for i, done in (("b1", False), ("b2", True)):
            srv.tables["logs"][i] = {"id": i, "kind": "opened", "day": "2026-12-29", "deleted": False, "updated_at": srv.stamp(),
                                     "data": {"name": "Foundations box", "price": 120, "done": done}}
        inv.commit_session(_session_with_cards(d), "Home", "Box 1", [])
        c.push(inv)
        assert inv.basic_rule(known=True) == (0.5, 0.0)                     # the amounts for basic lands come along
        srv.tables["logs"]["r"] = {"id": "r", "kind": "basicsrule", "deleted": False, "updated_at": srv.stamp(), "data": {"over": 1.25, "art": 0.3}}
        c.push(inv); assert inv.basic_rule() == (1.25, 0.3)
        assert [b["id"] for b in inv.facets()["opened"]] == ["b1"]          # a finished one can't be picked
        try:
            inv.commit_session(_session_with_cards(d), "Home", "Box 1", [], "b2"); assert False
        except ValueError:
            pass
        assert inv.commit_session(_session_with_cards(d), "Home", "Box 1", [], "b1")["added"] == 3
        assert c.push(inv)["sent"] == 2
        rows = [r for r in srv.tables["items"].values() if r.get("acquired_ref")]
        assert len(srv.tables["items"]) == 4 and len(rows) == 2             # not added to the lines that were there
        assert all((r["acquired_ref"], r["acquired_how"], r["acquired_at"]) == ("b1", "opened", "2026-12-29") and r["acquired_value"] == r["price"] for r in rows)
        # the web app splits the price; a change here doesn't undo that, and later scans don't join the box's lines
        rows[0].update(purchase_price=80, updated_at=srv.stamp()); c.push(inv)
        inv.bulk_edit({"q": rows[0]["name"]}, {"condition": "Damaged"}); c.push(inv)
        assert srv.tables["items"][rows[0]["id"]]["purchase_price"] == 80 and srv.tables["items"][rows[0]["id"]]["acquired_ref"] == "b1"


def test_a_graded_card_comes_in_keeps_its_price_and_never_joins_a_plain_copy():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        settings = {}; c = cloud.Cloud(settings, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv)
        inv.commit_session(_session_with_cards(d), "", "", []); c.push(inv)
        bolt = next(r for r in srv.tables["items"].values() if r["name"] == "Lightning Bolt")
        grade = {"co": "TAG", "g": "10", "tier": "", "cert": "Y1", "my": None, "v": 450}
        bolt.update(grade=grade, price=450, updated_at=srv.stamp())
        settings["cloudPullV"] = 3; c.push(inv)                                  # an older machine takes everything once more
        slab = inv.query({"special": "graded"})["items"]
        assert [x["grade"] for x in slab] == ["TAG 10 #Y1"] and inv.query({"q": "tag 10"})["cards"] == slab[0]["qty"] == inv.query({"q": "y1"})["cards"]
        inventory.daily_value(inv, lambda card, fin: 1.0)
        inv.bulk_edit({}, {"finish": "etched", "priceFactor": 2, "store": "Home"}, lambda card, fin: 5.0)
        now = inv.query({"special": "graded"})["items"][0]
        assert now["price"] == 450 and now["store"] == "Home"
        c.push(inv); assert srv.tables["items"][bolt["id"]]["grade"] == grade    # sent back without touching the grade
        inv.bulk_edit({}, {"finish": slab[0]["finish"], "store": ""})
        inv.commit_session(_session_with_cards(d), "", "", [])
        assert inv.query({"special": "graded"})["cards"] == slab[0]["qty"] and inv.query({"q": "Lightning Bolt"})["lines"] == 2
        assert all(k["name"] != "Lightning Bolt" or k["price"] != 450 for p in inventory.build_packs(inv, {"special": "graded"}, 1, {"any": 1})["packs"] for k in p["cards"])
    assert cloud.grade_text({"co": "BGS", "g": "10", "tier": "black"}) == "BGS 10 Black Label" and cloud.grade_text(None) is None
    assert cloud.grade_text({"co": "TAG", "g": "10", "est": {"v": 9}}) == "TAG 10 (est. price)" and cloud.grade_text({"co": "TAG", "g": "10", "est": {"v": 9}, "my": 5}) == "TAG 10"
    assert cloud.grade_text({"co": "PSA", "g": "A"}) == "PSA Authentic"


def test_a_scanned_copy_never_joins_a_line_that_is_up_for_trade():
    srv = FakeServer(); cloud._call = srv
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite"))
        settings = {}; c = cloud.Cloud(settings, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv)
        inv.commit_session(_session_with_cards(d), "", "", []); c.push(inv)
        bolts = lambda: sorted((r["qty"], bool(r.get("for_trade"))) for r in srv.tables["items"].values() if r["name"] == "Lightning Bolt")
        bolt = next(r for r in srv.tables["items"].values() if r["name"] == "Lightning Bolt")
        bolt.update(for_trade=True, updated_at=srv.stamp())
        settings["cloudPullV"] = 4; c.push(inv)                                  # an older machine takes everything once more
        inv.commit_session(_session_with_cards(d), "", "", []); c.push(inv)
        assert bolts() == [(2, False), (2, True)]
        inv.bulk_edit({"q": "Lightning Bolt"}, {"condition": "Damaged", "every": False}); c.push(inv)     # one copy of each
        assert bolts() == [(1, False), (1, False), (1, True), (1, True)]
        for r in srv.tables["items"].values():
            r.update(for_trade=False, updated_at=srv.stamp())
        c.push(inv); inv.commit_session(_session_with_cards(d), "", "", []); c.push(inv)
        assert bolts() == [(1, False), (1, False), (1, False), (3, False)]       # off the list again: scans join it like before


def test_nothing_new_is_one_question():
    srv = FakeServer(); cloud._call = srv
    line = lambda i: srv.tables["items"].update({i: {"id": i, "card_id": i, "name": i, "set_code": "CMM", "qty": 1, "finish": "nonfoil",
                                                     "condition": "Near Mint", "deleted": False, "updated_at": srv.stamp()}})
    with tempfile.TemporaryDirectory() as d:
        inv = inventory.Inventory(os.path.join(d, "inv.sqlite")); c = cloud.Cloud({}, lambda: None, log=lambda t: None)
        c.sign_in("e@x", "pw"); c.relink(inv); line("One")
        assert c.push(inv)["received"] == 1
        srv.asked = 0; assert c.push(inv)["ok"] and srv.asked == 1
        line("Two"); assert c.push(inv)["received"] == 1                             # a change in an app still comes in
        srv.tables["decks"]["D"] = {"id": "D", "name": "Sauron", "format": "commander", "updated_at": srv.stamp()}
        c.push(inv); assert [x["name"] for x in inv.decks()] == ["Sauron"]
        inv.bulk_edit({"q": "One"}, {"qty": 4}); assert c.push(inv)["sent"] == 1 and srv.tables["items"]["One"]["qty"] == 4
        srv.old = True; line("Three"); assert c.push(inv)["received"] >= 1            # a cloud without it: every table is asked, like before
        c.sign_in("e@x", "pw"); srv.old = False; c.relink(inv); c.push(inv); assert [x["name"] for x in inv.decks()] == ["Sauron"]
