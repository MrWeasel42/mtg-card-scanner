"""Token mode: pairing two passes, the printed set/number bonus, one bin, order kept.  python3 -m pytest test_tokens.py"""
import tempfile
import tokens
from sessions import Store


def cand(cid, sim, name="Treasure", setc="txln", num="12"):
    return {"id": cid, "sim": sim, "name": name, "setCode": setc, "number": num, "typeLine": "Token", "imageUrl": "",
            "side": "back" if cid.endswith(":b") else "front", "card": {"id": cid, "name": name}}


def tok(kind, cands=(), **kw):
    return {"kind": kind, "sim": cands[0]["sim"] if cands else 0.1, "candidates": list(cands), **kw}


def test_double_sided_pairs_front_and_back():
    a = tok("face", [cand("pirate", .9, "Pirate")])
    b = tok("face", [cand("pirate:b", .88, "Treasure")])
    r = tokens.resolve_pair(a, b)
    assert r["mode"] == "double" and r["status"] == "ok" and r["cardId"] == "pirate"
    r2 = tokens.resolve_pair(b, a)                       # scanned the other way round
    assert r2["cardId"] == "pirate"


def test_ad_back_and_unknown_back():
    face = tok("face", [cand("lci-dino", .9, "Dinosaur")])
    assert tokens.resolve_pair(face, tok("adback"))["mode"] == "ad"
    r = tokens.resolve_pair(tok("unknown"), face)        # the unknown ad back was scanned first
    assert r["cardId"] == "lci-dino" and r["status"] == "check"
    r = tokens.resolve_pair(tok("unknown"), face, {"mode": "ad"})
    assert r["mode"] == "ad" and r["status"] == "ok"


def test_same_art_printings_ask_unless_printed_number_decides():
    a = tok("face", [cand("t12", .9, num="12"), cand("t11", .89, num="11")])
    assert tokens.resolve_pair(a, tok("mtgback"))["status"] == "pick"
    a = tok("face", [cand("t12", 1.09, num="12"), cand("t11", .89, num="11")])        # +0.2 for the matching set/number
    assert tokens.resolve_pair(a, tok("mtgback"))["status"] == "ok"


def test_collector_bonus_uses_token_set_and_number():
    class P: set_code = "txln"; number = "012"
    assert tokens.collector_bonus(P, {"sets": ["xln"], "numbers": ["12"]}) == tokens.COLLECTOR_BONUS
    assert tokens.collector_bonus(P, {"sets": ["mh3"], "numbers": ["12"]}) == 0
    assert tokens.collector_bonus(P, {"sets": [], "numbers": ["12"]}) == tokens.NUMBER_ONLY_BONUS


def test_session_one_bin_order_and_finalize():
    st = Store(tempfile.mkdtemp())
    s = st.new("t", "Tokens", {}, None, False)
    s.d.update({"pass": 1, "tokenBin": 1})
    reads = [{"kind": "face", "sim": .9, "found": True, "candidates": [cand("pirate", .9, "Pirate")], "crop": b"x"},
             {"kind": "unknown", "sim": .2, "found": False, "candidates": [], "crop": None}]
    for r in reads:
        c = s.add_token_scan(b"jpeg", r)
        assert c["bin"] == 1 and not c["flagged"]        # never an unknown bin, never flagged
    s.d["pass"] = 2
    s.add_token_scan(b"jpeg", {"kind": "face", "sim": .9, "found": True, "candidates": [cand("pirate:b", .9, "Treasure")], "crop": b"x"})
    s.add_token_scan(b"jpeg", {"kind": "adback", "sim": .3, "found": True, "candidates": [], "crop": b"x"})
    res = s.token_pairs()
    assert [p["pos"] for p in res["pairs"]] == [1, 2] and res["pairs"][0]["mode"] == "double"
    assert res["pairs"][1]["status"] == "check"          # the 2nd pair has no token face at all
    s.token_override(2, {"mode": "ad", "cardId": "x-tok"})
    out = s.token_finalize(lambda cid: {"id": cid, "name": cid, "prices": {}})
    assert out["ok"] == 2 and s.cards[0]["card"]["id"] == "pirate" and s.cards[2].get("committed")
