"""The export formats: the same files, columns and values as the Windows app (src/CardScanner.App/CsvExport.cs).

Each format writes one file for a session's cards. Cards marked wrong or "printing not listed" and photos with no
card are left out of the collection formats; flagged cards nobody reviewed go in as their best guess (Moxfield tags
them needs-check, ROCA marks them REJECT).
"""
from __future__ import annotations

import csv
import io
import pricing
import rules

LANG_NAMES = {"en": "English", "ja": "Japanese", "de": "German", "fr": "French", "it": "Italian", "es": "Spanish",
              "pt": "Portuguese", "ru": "Russian", "ko": "Korean", "zhs": "Chinese Simplified",
              "zht": "Chinese Traditional", "ph": "Phyrexian"}

# key, title, description, file suffix: the same list as CsvExport.Formats
FORMATS = [
    ("ManaBox", "ManaBox", "Exact printing by Scryfall ID, with finish, condition and language. Import in ManaBox: "
                           "Collection → Import → CSV.", "ManaBox.csv"),
    ("Moxfield", "Moxfield", "Moxfield collection import (Collection → Import → CSV). Unreviewed flagged cards are "
                             "tagged needs-check.", "Moxfield.csv"),
    ("Deckbox", "Deckbox", "Deckbox inventory import (also read by many other collection sites).", "Deckbox.csv"),
    ("TCGplayer", "TCGplayer list", "A Mass Entry list (1 Card Name [SET]) to paste at tcgplayer.com/massentry to "
                                    "price or buy the cards.", "TCGplayer Mass Entry.txt"),
    ("Roca", "ROCA / TCGplayer", "Same columns as a ROCA Sorter export: one row per scan with TCGplayer product ID, "
                                 "bin, REJECT for flagged cards, confidence and photo.", "ROCA style.csv"),
    ("General", "General CSV", "One row per scanned card with everything: printing, finish, price, colors, type, bin, "
                               "why it was flagged.", "All details.csv"),
]
FORMATS += [
    ("TCGplayerSeller", "TCGplayer seller inventory", "Seller Portal inventory import: TCGplayer product ID, condition and "
                        "quantity to add, listed at market price × your selling factor, never under your price floor "
                        "(Settings → Selling).", "TCGplayer Seller Inventory.csv"),
    ("CardKingdomSell", "Card Kingdom sell list", "Name, set, foil and quantity for Card Kingdom's sell-to-us list upload.",
                        "Card Kingdom Sell List.csv"),
    ("SaleList", "Sale list (eBay, Facebook…)", "One line per card with a ready-made listing title, condition, quantity and "
                 "asking price.", "Sale List.csv"),
]
KEYS = [f[0] for f in FORMATS]
SELL = {"floor": 0.25, "factor": 1.0}        # the machine sets these from Settings → Selling


def _ask(r) -> float:
    p = ((r["card"].get("prices") or {}).get(r["finish"]) or 0) * float(SELL.get("factor") or 1)
    return round(max(p, float(SELL.get("floor") or 0)), 2)


_TCG_COND = {"Near Mint": "Near Mint", "Lightly Played": "Lightly Played", "Moderately Played": "Moderately Played",
             "Heavily Played": "Heavily Played", "Damaged": "Damaged"}


def tcg_seller(rows) -> str:
    b = io.StringIO(); w = _writer(b)
    w.writerow(["TCGplayer Id", "Product Line", "Set Name", "Product Name", "Number", "Rarity", "Condition",
                "TCG Market Price", "Add to Quantity", "TCG Marketplace Price"])
    for r in rows:
        c, fin = r["card"], r["finish"]
        tid = c.get("tcgplayerEtchedId") if fin == "etched" and c.get("tcgplayerEtchedId") else c.get("tcgplayerId") or ""
        cond = _TCG_COND.get(r["condition"], "Near Mint") + (" Foil" if fin != "nonfoil" else "")
        w.writerow([tid, "Magic", c.get("setName", ""), c["name"], c["number"], (c.get("rarity") or "")[:1].upper(), cond,
                    (c.get("prices") or {}).get(fin) or "", r["qty"], f"{_ask(r):.2f}"])
    return b.getvalue()


def ck_sell(rows) -> str:
    b = io.StringIO(); w = _writer(b)
    w.writerow(["Name", "Edition", "Foil", "Quantity"])
    for r in rows:
        c = r["card"]
        w.writerow([c["name"].split(" // ")[0], c.get("setName", ""), 0 if r["finish"] == "nonfoil" else 1, r["qty"]])
    return b.getvalue()


def sale_list(rows) -> str:
    b = io.StringIO(); w = _writer(b)
    w.writerow(["Title", "Card", "Set", "Number", "Finish", "Condition", "Quantity", "Price USD"])
    short = {"Near Mint": "NM", "Lightly Played": "LP", "Moderately Played": "MP", "Heavily Played": "HP", "Damaged": "DMG"}
    for r in sorted(rows, key=lambda r: -_ask(r)):
        c, fin = r["card"], r["finish"]
        title = f"MTG {c['name']} - {c.get('setName', '')} #{c['number']} {short.get(r['condition'], 'NM')}" + ("" if fin == "nonfoil" else f" {fin.capitalize()}")
        w.writerow([title[:80], c["name"], c["setCode"].upper(), c["number"], fin, r["condition"], r["qty"], f"{_ask(r):.2f}"])
    return b.getvalue()
DEFAULT = ["ManaBox", "Moxfield"]
LEFT_OUT = ("wrong", "notlisted")


def _usable(c: dict) -> bool:
    return bool(c.get("card")) and not c.get("noCard") and c.get("verdict") not in LEFT_OUT


def _unchecked(c: dict) -> bool:
    return bool(c.get("flagged")) and not c.get("verdict")


def _rows(cards: list[dict], setup: dict | None = None) -> list[dict]:
    """Same printing, finish, condition, tags and binder = one row with a quantity. setup: the session's bins, for
    each bin's binder/box (Binder Name / Binder Type columns, which the Schmidt TCG app and ManaBox read)."""
    groups: dict[tuple, dict] = {}
    for c in cards:
        if not _usable(c):
            continue
        card = c["card"]
        t = rules.bin_target(setup, c) or {}
        k = (card["id"], c.get("finish") or "nonfoil", c.get("condition") or "Near Mint", bool(c.get("altered")),
             bool(c.get("misprint")), _unchecked(c), t.get("name", ""), t.get("kind", ""),
             bool(c.get("signed")), (c.get("signedBy") or "") if c.get("signed") else "", bool(c.get("proxy")))
        g = groups.setdefault(k, {"card": card, "finish": k[1], "condition": k[2], "altered": k[3], "misprint": k[4],
                                  "unchecked": k[5], "binder": k[6], "binderType": k[7], "signed": k[8], "signedBy": k[9], "proxy": k[10], "qty": 0})
        g["qty"] += 1
    return sorted(groups.values(), key=lambda r: r["card"]["name"])


def _mana_cond(c: str) -> str:
    return {"Lightly Played": "lightly_played", "Moderately Played": "moderately_played",
            "Heavily Played": "heavily_played", "Damaged": "damaged"}.get(c, "near_mint")


def _tf(b) -> str:
    return "true" if b else "false"


def _lang(card) -> str:
    return LANG_NAMES.get(card.get("lang") or "en", card.get("lang") or "English")


def _writer(buf, quote_all=False):
    return csv.writer(buf, lineterminator="\n", quoting=csv.QUOTE_ALL if quote_all else csv.QUOTE_MINIMAL)


def manabox(rows) -> str:
    b = io.StringIO(); w = _writer(b)
    w.writerow(["Name", "Set code", "Set name", "Collector number", "Foil", "Rarity", "Quantity", "ManaBox ID",
                "Scryfall ID", "Purchase price", "Misprint", "Altered", "Signed", "Condition", "Language", "Proxy",
                "Purchase price currency", "Binder Name", "Binder Type", "Signed By"])
    for r in rows:
        c = r["card"]
        w.writerow([c["name"], c["setCode"].upper(), c.get("setName", ""), c["number"],
                    "normal" if r["finish"] == "nonfoil" else r["finish"], c.get("rarity", ""), r["qty"], "", c["id"],
                    "", _tf(r["misprint"]), _tf(r["altered"]), _tf(r.get("signed")), _mana_cond(r["condition"]),
                    c.get("lang") or "en", _tf(r.get("proxy")), "", r.get("binder", ""), r.get("binderType", "") if r.get("binder") else "",
                    r.get("signedBy", "")])
    return b.getvalue()


def moxfield(rows) -> str:
    b = io.StringIO(); w = _writer(b, True)
    w.writerow(["Count", "Tradelist Count", "Name", "Edition", "Condition", "Language", "Foil", "Tags",
                "Last Modified", "Collector Number", "Alter", "Proxy", "Purchase Price"])
    for r in rows:
        c = r["card"]
        w.writerow([r["qty"], 0, c["name"], c["setCode"].lower(), r["condition"], _lang(c),
                    {"foil": "foil", "etched": "etched"}.get(r["finish"], ""), "needs-check" if r["unchecked"] else "",
                    "", c["number"], "True" if r["altered"] else "False", "True" if r.get("proxy") else "False", ""])
    return b.getvalue()


def deckbox(rows) -> str:
    b = io.StringIO(); w = _writer(b)
    w.writerow(["Count", "Tradelist Count", "Name", "Edition", "Card Number", "Condition", "Language", "Foil", "Signed",
                "Artist Proof", "Altered Art", "Misprint", "Promo", "Textless", "My Price"])
    for r in rows:
        c = r["card"]
        w.writerow([r["qty"], 0, c["name"], c.get("setName", ""), c["number"], r["condition"], _lang(c),
                    "" if r["finish"] == "nonfoil" else "foil", "signed" if r.get("signed") else "", "", "altered" if r["altered"] else "",
                    "misprint" if r["misprint"] else "", "", "", ""])
    return b.getvalue()


def tcgplayer(rows) -> str:
    """Mass Entry: "2 Lightning Bolt [M11]". Double-faced cards go by their front face's name."""
    out: dict[tuple, int] = {}
    for r in rows:
        k = (r["card"]["name"].split(" // ")[0], r["card"]["setCode"].upper())
        out[k] = out.get(k, 0) + r["qty"]
    return "".join(f"{q} {n} [{s}]\n" for (n, s), q in out.items())


def roca(cards: list[dict]) -> str:
    """ROCA Sorter Max export: rejects first (Sequence ID 0, bin REJECT), then sorted cards numbered 1, 2, 3..."""
    b = io.StringIO(); w = _writer(b)
    w.writerow(["Sequence ID", "Output Bin ID", "Rejected", "TCGp Product ID", "OmniChannel ID", "Product Line",
                "Set Name", "Card Name", "Number", "Rarity", "Condition ID", "Condition", "Finish", "TCG Market Price",
                "Confidence", "Image Path"])
    rejected = lambda c: not _usable(c) or _unchecked(c)
    seq = 0
    for c in sorted(cards, key=lambda c: (not rejected(c), c["n"])):
        rej = rejected(c)
        card = c["card"] if _usable(c) else None
        fin = c.get("finish") or "nonfoil"
        tcg = "" if card is None else (card.get("tcgplayerEtchedId") if fin == "etched" and card.get("tcgplayerEtchedId")
                                      else card.get("tcgplayerId") or "Unavailable")
        cond = c.get("condition") or "Near Mint"
        rar = (card or {}).get("rarity") or ""
        rar = {"common": "C", "uncommon": "U", "rare": "R", "mythic": "M", "special": "S"}.get(rar, rar[:1].upper())
        if not rej:
            seq += 1
        w.writerow(["0" if rej else seq, "REJECT" if rej else (c.get("dropped") or c.get("bin") or ""), "Y" if rej else "N",
                    tcg, "", "" if card is None else "Magic", (card or {}).get("setName", ""), (card or {}).get("name", ""),
                    (card or {}).get("number", ""), rar,
                    {"Lightly Played": 2, "Moderately Played": 3, "Heavily Played": 4, "Damaged": 5}.get(cond, 1), cond,
                    "" if card is None else {"foil": "Foil", "etched": "Etched"}.get(fin, "Normal"),
                    f"{c.get('price') or 0:.2f}".rstrip("0").rstrip("."), "None" if card is None else
                    ("FAIR" if c.get("flagged") else "GOOD"), f"photos/{c['n']:04d}.jpg"])
    return b.getvalue()


def general(cards: list[dict], setup: dict | None = None) -> str:
    b = io.StringIO(); w = _writer(b)
    w.writerow(["Scan", "Name", "Set code", "Set name", "Collector number", "Finish", "Rarity", "Language", "Condition",
                "Altered", "Misprint", "Signed", "Signed by", "Price USD", "Price source", "Average USD", "TCGplayer USD", "Card Kingdom USD",
                "Cardmarket USD", "Mana Pool USD", "Price time", "Colors", "Type", "Bin", "Bin label", "Bin reason", "Binder", "Pinned by",
                "Flagged", "Reviewed", "Scryfall ID", "Photo", "Proxy"])
    for c in sorted(cards, key=lambda c: c["n"]):
        if not _usable(c):
            continue
        card = c["card"]
        pc = pricing.columns(c.get("priceSnapshot"), c.get("finish") or "nonfoil")
        w.writerow([c["n"], card["name"], card["setCode"].upper(), card.get("setName", ""), card["number"],
                    c.get("finish") or "nonfoil", card.get("rarity", ""), _lang(card), c.get("condition") or "Near Mint",
                    _tf(c.get("altered")), _tf(c.get("misprint")), _tf(c.get("signed")), c.get("signedBy") or "",
                    "" if c.get("price") is None else f"{c['price']:.2f}", pc["marked source"], pc["average"],
                    pc["TCGplayer"], pc["Card Kingdom"], pc["Cardmarket"], pc["Mana Pool"], pc["time"], card.get("colors", ""),
                    card.get("typeLine", ""), c.get("dropped") or c.get("bin") or "", c.get("binLabel") or "",
                    c.get("binReason") or "", (rules.bin_target(setup, c) or {}).get("name", ""), (c.get("ident") or {}).get("pinReason") or "",
                    c.get("flagReason") or "" if c.get("flagged") else "", _tf(bool(c.get("verdict"))), card["id"],
                    f"photos/{c['n']:04d}.jpg", _tf(c.get("proxy"))])
    return b.getvalue()


def write_rows(rows: list[dict], formats: list[str]) -> list[tuple[str, str]]:
    """The collection formats (ManaBox, Moxfield, Deckbox, TCGplayer list) for ready-made rows: {card, finish,
    condition, altered, misprint, signed, signedBy, unchecked, qty}. The collection page uses this."""
    if not rows:
        return []
    make = {"ManaBox": manabox, "Moxfield": moxfield, "Deckbox": deckbox, "TCGplayer": tcgplayer,
            "TCGplayerSeller": tcg_seller, "CardKingdomSell": ck_sell, "SaleList": sale_list}
    return [(suffix, make[key](rows)) for key, _, _, suffix in FORMATS if key in formats and key in make]


def write(cards: list[dict], formats: list[str], setup: dict | None = None) -> list[tuple[str, str]]:
    """[(file suffix, text)] for the chosen formats (any unknown key is ignored). setup: the session's bins (binders)."""
    rows = _rows(cards, setup)
    if not rows:
        return []
    real = [r for r in rows if not r["proxy"]]                               # the formats with no column for a proxy leave them out
    make = {"ManaBox": lambda: manabox(rows), "Moxfield": lambda: moxfield(rows), "Deckbox": lambda: deckbox(real),
            "TCGplayer": lambda: tcgplayer(real), "TCGplayerSeller": lambda: tcg_seller(real),
            "CardKingdomSell": lambda: ck_sell(real), "SaleList": lambda: sale_list(real), "Roca": lambda: roca(cards), "General": lambda: general(cards, setup)}
    return [(suffix, make[key]()) for key, _, _, suffix in FORMATS if key in formats]
