"""Prices from several sellers: selection, average, the snapshot stored on a scan, the CSV columns, the price book."""
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exports       # noqa: E402
import pricing       # noqa: E402

CARD = {"id": "abc", "name": "Test", "setCode": "tst", "setName": "Test Set", "number": "1", "rarity": "rare",
        "prices": {"nonfoil": 2.0, "foil": 5.0, "etched": None}}
EXTRA = {"cardkingdom": {"nonfoil": 3.0, "foil": None, "etched": None, "currency": "USD"},
         "cardmarket": {"nonfoil": 1.0, "foil": 4.0, "etched": None, "currency": "EUR"},
         "manapool": {"nonfoil": 1.5, "foil": None, "etched": None, "currency": "USD"}}


def test_default_is_tcgplayer():
    s = pricing.snapshot(CARD, EXTRA, None, 1.1)
    assert s["source"] == "tcgplayer" and pricing.marked(s, "nonfoil") == 2.0 and pricing.marked(s, "foil") == 5.0


def test_selected_source_is_the_marked_price():
    s = pricing.snapshot(CARD, EXTRA, {"priceSource": "cardkingdom"}, 1.1)
    assert pricing.marked(s, "nonfoil") == 3.0
    assert pricing.marked(s, "foil") == 3.0          # no CK foil price: falls back to its non-foil one


def test_average_uses_only_sources_with_a_price_and_converts_euros():
    s = pricing.snapshot(CARD, EXTRA, {"priceSource": "average"}, 2.0)
    # nonfoil in USD: 2.0, 3.0, 1.0 EUR*2.0 = 2.0, 1.5  -> mean 2.125 -> 2.12 or 2.13
    assert pricing.marked(s, "nonfoil") in (2.12, 2.13)
    assert pricing.average(s["bySource"], "foil", pricing.SOURCES, 2.0)[1] == 4    # 5.0, 3.0->nonfoil fallback, 8.0, 1.5


def test_no_euro_rate_keeps_cardmarket_out_of_the_average():
    s = pricing.snapshot(CARD, EXTRA, {"priceSource": "average"}, None)
    assert pricing.average(s["bySource"], "nonfoil", pricing.SOURCES, None) == (2.17, 3)
    assert pricing.marked(pricing.snapshot(CARD, EXTRA, {"priceSource": "cardmarket"}, None), "nonfoil") is None


def test_average_of_a_chosen_subset():
    s = pricing.snapshot(CARD, EXTRA, {"priceSource": "average", "priceAverage": ["tcgplayer", "cardkingdom"]}, 1.1)
    assert pricing.marked(s, "nonfoil") == 2.5


def test_bad_settings_fall_back():
    assert pricing.normalize_settings({"priceSource": "nope", "priceAverage": ["x"]}) == {"priceSource": "tcgplayer", "priceAverage": pricing.SOURCES}


def test_columns_hold_every_source_and_the_marked_one():
    s = pricing.snapshot(CARD, EXTRA, {"priceSource": "average"}, 2.0, when="2026-12-12T15:00:00")
    c = pricing.columns(s, "nonfoil")
    assert c["marked source"] == "Average" and c["TCGplayer"] == "2.00" and c["Card Kingdom"] == "3.00"
    assert c["Cardmarket"] == "2.00" and c["Mana Pool"] == "1.50" and c["time"] == "2026-12-12T15:00:00"


def test_parsers():
    ck = pricing.parse_cardkingdom({"data": [{"scryfall_id": "a", "is_foil": "false", "price_retail": "1.49"},
                                              {"scryfall_id": "a", "is_foil": "true", "price_retail": "4.99"},
                                              {"scryfall_id": "b", "is_foil": "false", "price_retail": "0.00"}]})
    assert ("a", 1.49, 4.99, None) in ck
    mp = pricing.parse_manapool({"data": [{"scryfall_id": "a", "price_cents": 125, "price_cents_foil": 410}]})
    assert mp == [("a", 1.25, 4.1, None)]


def test_price_book_round_trip():
    with tempfile.TemporaryDirectory() as d:
        b = pricing.PriceBook(os.path.join(d, "p.sqlite"))
        assert b.rate() is None
        b.put([("a", 1.0, 2.0, None)], "cardkingdom"); b.set_rate(1.07)
        assert b.entries("a")["cardkingdom"]["foil"] == 2.0 and b.rate() == 1.07
        b._offline_until = 1e18                      # offline: lookup must not wait, scan still works
        assert b.scan_extra("a")["cardkingdom"]["nonfoil"] == 1.0


def test_general_csv_has_the_price_columns():
    s = pricing.snapshot(CARD, EXTRA, {"priceSource": "cardkingdom"}, 1.1, when="2026-12-12T15:00:00")
    card = {"n": 1, "card": CARD, "finish": "nonfoil", "price": pricing.marked(s, "nonfoil"), "priceSnapshot": s,
            "noCard": False, "verdict": "", "flagged": False}
    out = exports.general([card]).splitlines()
    head, row = out[0].split(","), out[1].split(",")
    assert row[head.index("Price USD")] == "3.00" and row[head.index("Price source")] == "Card Kingdom"
    assert row[head.index("TCGplayer USD")] == "2.00" and row[head.index("Price time")] == "2026-12-12T15:00:00"


def test_scan_stores_the_price_at_scan_time():
    import sessions
    with tempfile.TemporaryDirectory() as d:
        s = sessions.Store(os.path.join(d, "s")).new("t", "Catalog", {}, [], False)
        ident = {"card": CARD, "pinned": True, "finish": "nonfoil", "finishes": [{"key": "nonfoil"}], "candidates": []}
        snap_fn = lambda card: pricing.snapshot(card, EXTRA, {"priceSource": "cardkingdom"}, 1.1, when="2026-12-12T15:00:00")
        c = s.add_card(b"\xff\xd8" + b"0" * 10, ident, snap_fn)
        assert c["price"] == 3.0 and c["priceSnapshot"]["bySource"]["manapool"]["nonfoil"] == 1.5
        later = pricing.snapshot(CARD, EXTRA, {"priceSource": "manapool"}, 1.1)
        assert c["priceSnapshot"]["source"] == "cardkingdom" and later["source"] == "manapool"   # a later setting never rewrites it
