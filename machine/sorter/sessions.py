"""Scan sessions on the machine itself.

A session has a name, a mode (Catalog: identify, sort and export CSVs; Sort: bins only) and its bin setup. Every
card the machine scans is saved with its photo. Stop ends the scanning; then the flagged cards can be reviewed
(on the touchscreen, or in any browser at http://sorter.local:8080) and Finish writes the CSVs.

On disk (~/sorter_data/sessions/<date time> <name>/):
    session.json      the session, every card and its review
    changes.jsonl     cards added or changed since session.json was last written (see Session.save)
    photos/0001.jpg   each card's photo
    <name> - ManaBox.csv, <name> - Moxfield.csv, ...   written at Finish (Catalog sessions), in the export
                      formats picked in Settings (the same six as the Windows app: exports.py)
The Windows app copies finished sessions to the PC whenever it's running (its "Machine sessions" backup).
"""
from __future__ import annotations

import datetime as dt
import io
import json
import os
import re
import shutil
import threading
import zipfile

import exports
import guest
import rules
import pricing
from identify import price_for

LANG_NAMES = {"en": "English", "ja": "Japanese", "de": "German", "fr": "French", "it": "Italian", "es": "Spanish",
              "pt": "Portuguese", "ru": "Russian", "ko": "Korean", "zhs": "Chinese Simplified",
              "zht": "Chinese Traditional", "ph": "Phyrexian"}
CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"]


def safe_name(s: str) -> str:
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", s).strip() or "session"


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


class Session:
    def __init__(self, folder: str, data: dict):
        self.folder = folder
        self.d = data
        self.full_bins = lambda: set()      # bins the level sensors say are full (set by the app while sorting)
        self.lock = threading.RLock()
        self._logging = False               # card changes go to changes.jsonl once session.json has been written by this run

    # ------------------------------------------------------------ basics
    @property
    def id(self) -> str: return self.d["id"]
    @property
    def name(self) -> str: return self.d["name"]
    @property
    def catalog(self) -> bool: return self.d["mode"] == "Catalog"
    @property
    def cards(self) -> list[dict]: return self.d["cards"]
    @property
    def setup(self) -> dict: return self.d["bins"]

    def save(self, card: dict | None = None) -> None:
        """Writes the session. card: only this card changed, so just that card goes on the end of changes.jsonl. Writing
        everything again for every card took longer with each one (a second or more at 1,000 cards) and wore out the SD card."""
        with self.lock:
            changes = os.path.join(self.folder, "changes.jsonl")
            if card is not None and self._logging:
                with open(changes, "a") as f:
                    f.write(json.dumps({"save": self.d["saveNo"], "card": card}, separators=(",", ":")) + "\n")
                return
            self.d["saveNo"] = int(self.d.get("saveNo") or 0) + 1        # changes from before this save don't count any more
            tmp = os.path.join(self.folder, "session.json.tmp")
            with open(tmp, "w") as f:
                f.write(json.dumps(self.d, separators=(",", ":")))       # in one go: json.dump in small pieces takes five times as long
            os.replace(tmp, os.path.join(self.folder, "session.json"))
            if os.path.exists(changes):
                os.remove(changes)
            self._logging = True

    @staticmethod
    def read(folder: str) -> dict:
        """session.json plus the cards changed since it was written. A last line cut off by a power loss is left out."""
        with open(os.path.join(folder, "session.json")) as f:
            d = json.load(f)
        try:
            with open(os.path.join(folder, "changes.jsonl")) as f:
                for line in f:
                    ch = json.loads(line)
                    c = ch["card"]
                    if ch["save"] != d.get("saveNo") or not 1 <= c["n"] <= len(d["cards"]) + 1:
                        continue
                    d["cards"][c["n"] - 1:c["n"]] = [c]
        except (OSError, ValueError, KeyError, TypeError):
            pass
        return d

    def photo_path(self, n: int) -> str:
        return os.path.join(self.folder, "photos", f"{n:04d}.jpg")

    # ------------------------------------------------------------ cards
    def add_card(self, jpeg: bytes, ident: dict, price_fn=None) -> dict:
        """Saves the photo and the identifier's answer, picks the bin. Returns the card record."""
        with self.lock:
            n = len(self.cards) + 1
            os.makedirs(os.path.join(self.folder, "photos"), exist_ok=True)
            with open(self.photo_path(n), "wb") as f:
                f.write(jpeg)
            c = {"n": n, "time": now(), "ident": {k: ident.get(k) for k in ("id", "source", "pinReason", "error")},
                 "noCard": bool(ident.get("noCard")), "offline": bool(ident.get("offline")),
                 "pinned": bool(ident.get("pinned")), "candidates": ident.get("candidates") or [],
                 "finishes": ident.get("finishes") or [], "finish": ident.get("finish") or "nonfoil",
                 "finishUnsure": bool(ident.get("finishUnsure")), "card": ident.get("card"),
                 "verdict": "", "note": "", "condition": self.setup.get("defaultCondition") or "Near Mint",
                 "altered": False, "misprint": False, "proxy": False, "signed": False, "signedBy": "", "bin": None, "dropped": None, "alerts": []}
            # the price at the moment of scanning, from every source, kept for the CSV (and never changed afterwards)
            c["priceSnapshot"] = (price_fn or (lambda card: pricing.snapshot(card, None, None)))(ident.get("card"))
            self._decide(c, ident.get("flagReason"))
            c["alerts"] = self.alerts_for(c)
            self.cards.append(c)
            self.save(c)
            return c

    def _decide(self, c: dict, pc_flag: str | None = None) -> None:
        """Flagged? Then the bin. Reviewed cards are never flagged."""
        card = c.get("card")
        c["price"] = pricing.marked(c.get("priceSnapshot"), c["finish"]) if c.get("priceSnapshot") else price_for(card, c["finish"])
        # a card with no price can use a stand-in price instead of being flagged
        c["priceAssumed"] = False
        mp = self.setup.get("missingPrice")
        if c["price"] is None and card and mp is not None:
            c["price"], c["priceAssumed"] = float(mp), True
        # a worn card is worth less than a Near Mint one (the multipliers are in the setup)
        if c["price"] is not None and not c["priceAssumed"] and self.setup.get("conditionPricing"):
            c["price"] = round(c["price"] * (self.setup.get("conditionMultipliers") or {}).get(c.get("condition"), 1.0), 2)
        why = None
        if c["verdict"] in ("ok", "picked"):
            why = None
        elif c["noCard"]:
            why = "no card in the photo"
        elif not card:
            why = c["ident"].get("error") or "not identified"
        elif not c["pinned"]:
            why = pc_flag or "not sure of the printing"
        elif self.catalog and c["finishUnsure"] and not self.d.get("assumeNonFoil"):
            why = "foil or not?"
        elif self.d.get("setLock") and (card.get("setCode") or "").lower() not in self.d["setLock"]:
            why = "not from the locked sets"
        elif (card.get("setCode") or "").lower() in ("plst", "ulst") and c["price"] is None:
            why = "List card with no price"
        if c["verdict"] == "wrong":
            why = "marked wrong"
        elif c["verdict"] == "notlisted":
            why = "right card, printing not listed"
        c["flagged"] = why is not None
        c["flagReason"] = why
        ca = card or {}
        year = str(ca.get("releasedAt") or "")[:4]
        facts = {"name": ca.get("name", ""), "price": c["price"], "colors": ca.get("colors", ""),
                 "typeLine": ca.get("typeLine", ""), "rarity": ca.get("rarity", ""),
                 "setCode": ca.get("setCode", ""), "collectorNumber": ca.get("number", ""), "finish": c.get("finish"),
                 "manaValue": ca.get("manaValue"), "releasedYear": int(year) if year.isdigit() else None,
                 "setType": ca.get("setType"), "legal": ca.get("legal"), "reserved": ca.get("reserved"), "lang": ca.get("lang"),
                 **{k: ca.get(k) for k in ("layout", "gameChanger", "banned", "frameEffects", "borderColor", "fullArt", "promoTypes",
                                           "frame", "rotatesNext")}}
        # copies already given to each deck bin by the other cards (a deck only takes as many as its list needs)
        found: dict = {}
        for o in self.cards:
            if o is not c and o.get("deckLine", -1) >= 0:
                k = (o["deckBin"], o["deckLine"])
                found[k] = found.get(k, 0) + 1
        choice = rules.choose(self.setup, facts, c["flagged"], why, found, self._context(c, facts))
        c["deckBin"], c["deckLine"] = choice["deckBin"], choice["deckLine"]
        if c.get("bin") is None:                     # the bin it physically went to never changes
            c["bin"] = choice["bin"]
        c["wanted"] = choice["wanted"]
        c["binLabel"] = choice["label"]
        c["binReason"] = choice["reason"]

    def _context(self, c: dict, facts: dict) -> dict:
        """What the cards before this one already hold: cards in each bin since it was last emptied (lot sizes) and
        copies of this same card (duplicates)."""
        emptied = self.d.get("emptied") or {}
        counts: dict[int, int] = {}
        exact = byname = 0
        me_name = rules._norm((facts.get("name") or "").split(" // ")[0])
        me_id = (c.get("card") or {}).get("id")
        for o in self.cards:
            if o["n"] >= c["n"]:
                continue
            b = o.get("bin")
            if b and o["n"] > int(emptied.get(str(b), 0)):
                counts[b] = counts.get(b, 0) + 1
            oc = o.get("card")
            if oc and not o.get("noCard") and o.get("verdict") != "wrong":
                if me_name and rules._norm((oc.get("name") or "").split(" // ")[0]) == me_name:
                    byname += 1
                    if me_id and oc.get("id") == me_id:
                        exact += 1
        return {"counts": counts, "copiesExact": exact, "copiesName": byname, "full": self.full_bins()}

    def alerts_for(self, c: dict) -> list[dict]:
        """Things worth a beep when the card was scanned: a valuable card, or one from the watch list."""
        out = []
        card = c.get("card")
        if not card or c.get("noCard"):
            return out
        above = self.setup.get("alertAbove")
        if above is not None and c.get("price") is not None and c["price"] >= above:
            out.append({"kind": "valuable", "n": c["n"], "name": card.get("name"), "price": c["price"],
                        "text": f"{card.get('name')} is worth ${c['price']:.2f}"})
        watch = rules.parse_deck(self.setup.get("watch"))
        if watch and any(rules.same_card(e["name"], card.get("name", "")) for e in watch):
            out.append({"kind": "watch", "n": c["n"], "name": card.get("name"), "price": c.get("price"),
                        "text": f"Found {card.get('name')} (on your watch list)"})
        lim = (rules.effective_rules(self.setup)[c["bin"] - 1] or {}).get("limit") if c.get("bin") and c["bin"] <= 8 else None
        if lim and c.get("wanted") == c.get("bin"):
            now = self.bin_now().get(c["bin"], 0) + 1
            if now == lim:
                out.append({"kind": "lot", "n": c["n"], "bin": c["bin"], "text": f"Bin {c['bin']} is full: lot of {lim} done"})
        return out

    def bin_now(self) -> dict[int, int]:
        """Cards in each bin right now (since each bin was last emptied)."""
        emptied = self.d.get("emptied") or {}
        counts: dict[int, int] = {}
        for c in self.cards:
            b = c.get("dropped") or c.get("bin")
            if b and c["n"] > int(emptied.get(str(b), 0)):
                counts[b] = counts.get(b, 0) + 1
        return counts

    def empty_bin(self, bin_no: int) -> int:
        """The bin was emptied by hand: its count (and its lot size) starts again from 0."""
        with self.lock:
            self.d.setdefault("emptied", {})[str(int(bin_no))] = len(self.cards)
            self.save()
            return len(self.cards)

    # ------------------------------------------------------------ tokens (see tokens.py)
    @property
    def tokens(self) -> bool: return self.d["mode"] == "Tokens"

    def add_token_scan(self, jpeg: bytes, read: dict) -> dict:
        """A token mode scan: always kept, always counted (the order matters), always the same bin."""
        with self.lock:
            n = len(self.cards) + 1
            os.makedirs(os.path.join(self.folder, "photos"), exist_ok=True)
            with open(self.photo_path(n), "wb") as f:
                f.write(jpeg)
            if read.get("crop"):
                os.makedirs(os.path.join(self.folder, "crops"), exist_ok=True)
                with open(self.crop_path(n), "wb") as f:
                    f.write(read["crop"])
            p = int(self.d.get("pass", 1))
            pos = 1 + sum(1 for o in self.cards if (o.get("tok") or {}).get("pass") == p)
            tok = {"pass": p, "pos": pos, "kind": read.get("kind", "unknown"), "sim": read.get("sim"), "found": bool(read.get("found")),
                   "candidates": (read.get("candidates") or [])[:8], "crop": bool(read.get("crop")), "libSim": read.get("libSim"), "coll": read.get("coll")}
            b = int(self.d.get("tokenBin", 1))
            c = {"n": n, "time": now(), "ident": {"id": None, "source": "token reader", "pinReason": "", "error": read.get("error")},
                 "noCard": False, "offline": False, "pinned": True, "candidates": [], "finishes": [], "finish": "nonfoil",
                 "finishUnsure": False, "card": None, "verdict": "", "note": "", "condition": self.setup.get("defaultCondition") or "Near Mint",
                 "altered": False, "misprint": False, "proxy": False, "signed": False, "signedBy": "", "bin": b, "dropped": None, "alerts": [], "priceSnapshot": None, "price": None,
                 "priceAssumed": False, "flagged": False, "flagReason": None, "deckBin": None, "deckLine": -1, "wanted": b,
                 "binLabel": "Tokens", "binReason": "token mode: every token goes to the same bin", "tok": tok}
            self.cards.append(c)
            self.save(c)
            return c

    def crop_path(self, n: int) -> str:
        return os.path.join(self.folder, "crops", f"{n:04d}.jpg")

    def token_pairs(self) -> dict:
        import tokens
        return tokens.pair_up(self.d)

    def token_override(self, pos: int, change: dict | None) -> None:
        """The review screen's answer for pair `pos`: {"mode": single|double|ad, "cardId": ...}; None takes it back."""
        with self.lock:
            ov = self.d.setdefault("tokenOverrides", {})
            if change:
                ov[str(pos)] = {**ov.get(str(pos), {}), **{k: v for k, v in change.items() if v not in (None, "")}}
            else:
                ov.pop(str(pos), None)
            self.save()

    def token_finalize(self, lookup=None) -> dict:
        """Writes every resolved pair into the scans: the scan that matched a token carries the card (it is what the
        collection and the CSVs use), its partner is marked as part of the pair. Pairs that need a look stay flagged."""
        import tokens
        with self.lock:
            res = tokens.pair_up(self.d)
            for c in self.cards:
                if c.get("tok"):
                    c.update(card=None, verdict="", flagged=False, flagReason=None, noCard=False, price=None)
            counts = {"ok": 0, "check": 0}
            for pr in res["pairs"]:
                scans = [self.cards[n - 1] for n in pr["scans"] if n]
                if not scans:
                    continue
                card = tokens.find_card(self.d, pr, lookup)
                face = [c for c in scans if c["tok"]["kind"] == "face"]
                anchor = (face or scans)[0]
                sure = pr["status"] == "ok" or bool(pr.get("override"))
                anchor["card"] = card
                anchor["noCard"] = card is None
                if card:
                    anchor["price"] = price_for(card, "nonfoil")
                anchor["verdict"] = "ok" if (sure and card) else ""
                anchor["flagged"] = not (sure and card)
                anchor["flagReason"] = None if sure and card else (pr["reason"] or "check this token")
                anchor["tokenMode"] = pr["mode"]
                counts["ok" if sure and card else "check"] += 1
                for c in scans:
                    if c is not anchor:
                        c.update(committed=True, verdict="ok", flagged=False, card=None, noCard=False, tokenPartOf=anchor["n"])
            self.d["tokenSummary"] = {"pairs": len(res["pairs"]), **counts, "pass1": res["pass1"], "pass2": res["pass2"]}
            self.save()
            return {**res, **counts}

    def mark_looks_signed(self, n: int, card_id: str) -> None:
        """The photo seems to show a signature: the card waits in the review (its bin stays what it was)."""
        with self.lock:
            c = self.cards[n - 1]
            if (c.get("card") or {}).get("id") == card_id:
                c["looksSigned"] = True
                self.save(c)

    def mark_dropped(self, n: int, bin_no: int) -> None:
        with self.lock:
            c = self.cards[n - 1]
            c["dropped"] = bin_no
            self.save(c)

    def review(self, n: int, verdict: str, card: dict | None = None, finish: str | None = None,
               note: str | None = None, condition: str | None = None, altered: bool | None = None,
               misprint: bool | None = None, signed: bool | None = None, signed_by: str | None = None,
               proxy: bool | None = None) -> dict:
        """verdict: ok (top match right), picked (chose another printing), notlisted (right card, its printing
        isn't in the list), wrong (not the card). "" takes the answer back (the card waits for review again).
        Condition, altered, misprint, proxy and signed (+ who signed it) can be set on their own: that doesn't count as reviewing."""
        with self.lock:
            c = self.cards[n - 1]
            if verdict is not None:
                c["verdict"] = verdict
            if card is not None:
                c["card"] = card
            if finish:
                c["finish"] = finish
                c["finishUnsure"] = False
            if note is not None:
                c["note"] = note
            if condition:
                c["condition"] = condition
            if altered is not None:
                c["altered"] = bool(altered)
            if misprint is not None:
                c["misprint"] = bool(misprint)
            if proxy is not None:
                c["proxy"] = bool(proxy)
            if signed is not None:
                c["signed"] = bool(signed)
            if signed_by is not None or signed is False:
                c["signedBy"] = (signed_by or "").strip() if c.get("signed") else ""
            if verdict:
                c["reviewedAt"] = now()
            self._decide(c)
            self.save(c)
            return c

    def replace_ident(self, n: int, ident: dict) -> dict:
        """A card identified again (e.g. it was scanned while the PC was off)."""
        with self.lock:
            c = self.cards[n - 1]
            c.update({"ident": {k: ident.get(k) for k in ("id", "source", "pinReason", "error")},
                      "noCard": bool(ident.get("noCard")), "offline": bool(ident.get("offline")),
                      "pinned": bool(ident.get("pinned")), "candidates": ident.get("candidates") or [],
                      "finishes": ident.get("finishes") or [], "finish": ident.get("finish") or "nonfoil",
                      "finishUnsure": bool(ident.get("finishUnsure")), "card": ident.get("card"), "looksSigned": False})
            self._decide(c, ident.get("flagReason"))
            self.save(c)
            return c

    # ------------------------------------------------------------ summary
    def to_review(self) -> list[dict]:
        return [c for c in self.cards if (c["flagged"] or c.get("looksSigned")) and not c["verdict"]]

    def cards_for(self, show: str) -> list[dict]:
        """The review tabs (the same as the Windows app's): review = flagged or looks signed, not answered yet; pinned = sure
        cards nobody has checked, reviewed = answered (change an answer here), all = everything, newest first."""
        cs = self.cards
        if show == "review":
            return self.to_review()
        if show == "pinned":
            return [c for c in cs if not c["flagged"] and not c.get("looksSigned") and not c["verdict"] and c.get("card") and not c["noCard"]]
        if show == "reviewed":
            return [c for c in cs if c["verdict"]][::-1]
        if show == "flagged":
            return [c for c in cs if c["flagged"]]
        return cs[::-1]

    def confirm_pinned(self, max_price: float | None = None) -> int:
        """Marks every pinned, unchecked card as the right printing (Windows: "Mark all pinned correct").
        max_price: only the cards worth no more than that (the valuable ones are left to check by eye)."""
        with self.lock:
            k = 0
            for c in self.cards_for("pinned"):
                if max_price is not None and (c.get("price") is None or c["price"] > max_price):
                    continue
                c["verdict"], c["reviewedAt"] = "ok", now()
                self._decide(c)
                k += 1
            self.save()
            return k

    def summary(self) -> dict:
        cards = self.cards
        prices = [c["price"] for c in cards if c.get("price") is not None and c.get("card") and not c["noCard"] and not c.get("proxy")]
        counts: dict[int, int] = {}
        for c in cards:
            b = c.get("dropped") or c.get("bin")
            if b:
                counts[b] = counts.get(b, 0) + 1
        top = max((c for c in cards if c.get("price") is not None and c.get("card")), key=lambda c: c["price"], default=None)
        return {"id": self.id, "name": self.name, "mode": self.d["mode"], "state": self.d["state"],
                "pass": self.d.get("pass"), "tokenSummary": self.d.get("tokenSummary"),
                "started": self.d["started"], "ended": self.d.get("ended"), "cards": len(cards),
                "flagged": sum(1 for c in cards if c["flagged"]), "toReview": len(self.to_review()),
                "noCard": sum(1 for c in cards if c["noCard"]), "binCounts": counts,
                "total": round(sum(prices), 2), "top": card_brief(top) if top else None,
                "binLabels": rules.bin_labels(self.setup), "binsInUse": self.setup["binsInUse"],
                "exports": self.d.get("exports", []), "folder": os.path.basename(self.folder),
                "pinned": len(self.cards_for("pinned")),
                "reviewed": sum(1 for c in cards if c["verdict"]), "setLock": self.d.get("setLock", []),
                "source": self.d.get("source", "machine"), "binNow": self.bin_now(), "guest": guest.info(self),
                "lots": {i + 1: r["limit"] for i, r in enumerate(rules.effective_rules(self.setup)) if r and r.get("limit")},
                "scanOnly": bool(self.setup.get("scanOnly"))}

    # ------------------------------------------------------------ export
    def export(self, formats: list[str] | None = None) -> list[str]:
        """Writes the chosen export formats (exports.py, same as the Windows app). Returns the file names."""
        base = safe_name(self.name)
        files = []
        for suffix, text in exports.write(self.cards, formats or exports.DEFAULT, self.setup):
            p = os.path.join(self.folder, f"{base} - {suffix}")
            with open(p, "w", encoding="utf-8", newline="") as f:
                f.write(text)
            files.append(os.path.basename(p))
        return files

    def finish(self, formats: list[str] | None = None) -> list[str]:
        with self.lock:
            self.d["state"] = "finished"
            self.d["ended"] = self.d.get("ended") or now()
            self.d["exports"] = self.export(formats) if self.catalog else []
            self.save()
            return self.d["exports"]

    def zip_bytes(self) -> bytes:
        with self.lock:
            if os.path.exists(os.path.join(self.folder, "changes.jsonl")):
                self.save()                 # everything in session.json, for whoever unpacks it
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for root, _, files in os.walk(self.folder):
                for fn in files:
                    if fn.endswith(".tmp"):
                        continue
                    p = os.path.join(root, fn)
                    z.write(p, os.path.relpath(p, self.folder))
        return buf.getvalue()


def card_brief(c: dict | None) -> dict | None:
    if not c:
        return None
    card = c.get("card") or {}
    return {"n": c["n"], "name": card.get("name") or ("No card" if c.get("noCard") else "Not identified"),
            "set": card.get("setName", ""), "setCode": (card.get("setCode") or "").upper(), "number": card.get("number", ""),
            "rarity": card.get("rarity", ""), "finish": c.get("finish"), "price": c.get("price"),
            "bin": c.get("dropped") or c.get("bin"), "binLabel": c.get("binLabel"), "binReason": c.get("binReason"),
            "flagged": c.get("flagged"), "flagReason": c.get("flagReason"), "verdict": c.get("verdict"),
            "altered": bool(c.get("altered")), "misprint": bool(c.get("misprint")), "proxy": bool(c.get("proxy")),
            "signed": bool(c.get("signed")), "signedBy": c.get("signedBy") or "",
            "cardId": card.get("id"), "imageUrl": card.get("imageUrl", "")}


class Store:
    def __init__(self, root: str):
        self.root = root
        os.makedirs(root, exist_ok=True)
        self._cache: dict[str, Session] = {}
        self._folders: dict[str, Session] = {}

    def new(self, name: str, mode: str, setup: dict, set_lock: list[str] | None = None, assume_nonfoil: bool = False,
            source: str = "machine") -> Session:
        t = dt.datetime.now()
        while self.get(sid := t.strftime("%Y%m%d_%H%M%S")):    # two sessions in the same second
            t += dt.timedelta(seconds=1)
        folder = os.path.join(self.root, f"{t:%Y-%m-%d %H%M} {safe_name(name)}")
        os.makedirs(os.path.join(folder, "photos"), exist_ok=True)
        s = Session(folder, {"id": sid, "name": name, "mode": mode, "state": "running", "started": now(), "ended": None,
                             "bins": rules.normalize(setup), "cards": [], "exports": [],
                             "setLock": [x.lower() for x in (set_lock or []) if x], "assumeNonFoil": bool(assume_nonfoil),
                             "source": source})
        s.save()
        self._cache[sid] = s
        return s

    def all(self) -> list[Session]:
        out = []
        for d in sorted(os.listdir(self.root), reverse=True):
            known = self._folders.get(d)               # read once: they only change here
            if known is not None and known.id in self._cache:
                out.append(known)
                continue
            try:
                data = Session.read(os.path.join(self.root, d))
            except (OSError, ValueError):
                continue
            s = self._cache.get(data["id"])
            if s is None:
                s = Session(os.path.join(self.root, d), data)
                self._cache[data["id"]] = s
            self._folders[d] = s
            out.append(s)
        return out

    def get(self, sid: str) -> Session | None:
        if sid in self._cache:
            return self._cache[sid]
        for s in self.all():
            if s.id == sid:
                return s
        return None

    def delete(self, sid: str) -> bool:
        s = self.get(sid)
        if not s:
            return False
        shutil.rmtree(s.folder, ignore_errors=True)
        self._cache.pop(sid, None)
        return True
