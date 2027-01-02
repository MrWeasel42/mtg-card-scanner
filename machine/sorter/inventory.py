"""The collection: every card you've committed from a session, kept between sessions on the machine.

A session is the staging area: scan, review, then "Add to collection" (with a store, a location and tags). The same
card (printing, finish, condition, language, store and location) is one line with a quantity. Look at it, filter it,
change many lines at once, and export it (ManaBox, Moxfield, Deckbox, TCGplayer list) from any browser.

On disk: ~/sorter_data/inventory.sqlite
"""
from __future__ import annotations

import datetime as dt
import json
import re
import sqlite3
import threading
import uuid

import basics
import exports
import rules
from namesearch import NOT_IN_NAME, alt_of, card_rank, close_names

COLUMNS = ("id, card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, condition, lang, "
           "qty, price, store, location, tags, added_at, updated_at, session_id, session_name, note, altered, misprint, signed, signed_by, "
           "grade, card_json")
SORTS = {"name": "name COLLATE NOCASE", "price": "price", "added": "added_at", "set": "set_code COLLATE NOCASE, number",
         "qty": "qty", "value": "price * qty", "rarity": "rarity", "updated": "updated_at"}
EDITABLE = ("condition", "finish", "store", "location", "note", "lang")
TEXT_FILTERS = {"set": "set_code", "rarity": "rarity", "finish": "finish", "condition": "condition", "store": "store",
                "location": "location", "lang": "lang"}


# the collection's search box looks in all of these
TYPED = ("(name LIKE ? OR set_code LIKE ? OR set_name LIKE ? OR tags LIKE ? OR note LIKE ? OR signed_by LIKE ? OR grade LIKE ? "
         f"OR card_rank(name, set_code, number, ?) < {NOT_IN_NAME})")


def _typed_args(q: str) -> list:
    return [f"%{q}%"] * 7 + [q]


def _now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _tags(v) -> list[str]:
    if isinstance(v, str):
        v = v.replace(";", ",").split(",")
    out = []
    for t in v or []:
        t = str(t).strip()
        if t and t.lower() not in [x.lower() for x in out]:
            out.append(t)
    return out


class Inventory:
    def __init__(self, path: str):
        self.path = path
        self.lock = threading.RLock()
        self.con = sqlite3.connect(path, check_same_thread=False)
        self.con.row_factory = sqlite3.Row
        self.con.create_function("card_rank", 4, card_rank)       # not deterministic: a new catalog can bring new alternate names
        self.con.create_function("alt_name", 2, alt_of)
        self.con.create_function("listed_basic", 2, lambda s, n: int(basics.listed(s, n)))
        self.con.executescript("""
            CREATE TABLE IF NOT EXISTS items (
                id INTEGER PRIMARY KEY AUTOINCREMENT, card_id TEXT, name TEXT, set_code TEXT, set_name TEXT, number TEXT,
                rarity TEXT, colors TEXT, type_line TEXT, mana_value REAL, finish TEXT, condition TEXT, lang TEXT,
                qty INTEGER, price REAL, store TEXT DEFAULT '', location TEXT DEFAULT '', tags TEXT DEFAULT '',
                added_at TEXT, updated_at TEXT, session_id TEXT, session_name TEXT, note TEXT DEFAULT '',
                altered INTEGER DEFAULT 0, misprint INTEGER DEFAULT 0, card_json TEXT);
            CREATE INDEX IF NOT EXISTS idx_items_name ON items(name);
            CREATE INDEX IF NOT EXISTS idx_items_card ON items(card_id);
            CREATE TABLE IF NOT EXISTS lists (kind TEXT, name TEXT, PRIMARY KEY (kind, name));
            CREATE TABLE IF NOT EXISTS basic_rule (over REAL, art REAL);
        """)
        have = {r[1] for r in self.con.execute("PRAGMA table_info(items)")}      # collections from before signed cards
        for col, kind in (("signed", "INTEGER DEFAULT 0"), ("signed_by", "TEXT DEFAULT ''"),
                          ("acquired_at", "TEXT"), ("acquired_how", "TEXT"), ("acquired_ref", "TEXT"), ("acquired_value", "REAL"),
                          ("for_trade", "INTEGER DEFAULT 0"),       # on the Up for trade list (the web app sets it)
                          ("grade", "TEXT")):          # a graded card: "TAG 10 #Y6304908" (the web app sets it; see cloud.grade_text)
            if col not in have:
                self.con.execute(f"ALTER TABLE items ADD COLUMN {col} {kind}")
        self.con.commit()

    def basic_rule(self, known: bool = False):
        """Which basic lands stay out: (over, art), see basics.py. known: None when the cloud hasn't been asked yet."""
        with self.lock:
            r = self.con.execute("SELECT over, art FROM basic_rule").fetchone()
        return tuple(r) if r else None if known else basics.RULE

    def set_basic_rule(self, rule) -> None:
        """Inside the caller's transaction. None: forget it (another account)."""
        self.con.execute("DELETE FROM basic_rule")
        if rule:
            self.con.execute("INSERT INTO basic_rule VALUES (?, ?)", tuple(rule))

    # ------------------------------------------------------------------ adding
    def commit_session(self, session, store: str = "", location: str = "", tags=None, opened: str = "") -> dict:
        """opened: the id of the pack or box they came out of (see opened). Adds the session's usable cards (not 'wrong', not 'printing not listed', not still waiting for review)
        to the collection. Cards already added by an earlier commit are skipped, so it is safe to run twice. Normal basic lands aren't added
        (see basics.py), unless they go in a deck's box; "basics" says how many."""
        tags = _tags(tags)
        added = skipped = lands = 0
        deck_boxes = self._deck_boxes()
        wished: dict = {}
        proxies: dict = {}
        box = next((b for b in self.opened() if b["id"] == opened), None) if opened else None
        if opened and not box:
            raise ValueError("That pack or box is finished or gone. Pick another one.")
        with self.lock, session.lock:
            rule = self.basic_rule()
            for c in session.cards:
                card = c.get("card")
                if c.get("committed") or not card or c.get("noCard") or c.get("verdict") in exports.LEFT_OUT:
                    continue
                if c.get("flagged") and not c.get("verdict"):
                    skipped += 1
                    continue
                if c.get("proxy"):                                              # not a real card: only the list of proxies, which the cloud has
                    p = proxies.setdefault(card.get("name", ""), {"name": card.get("name", ""), "card_id": card["id"], "qty": 0})
                    p["qty"] += 1
                    c["committed"] = True
                    continue
                tgt = rules.bin_target(getattr(session, "setup", None), c)       # the bin's binder/box, if it has one
                place = tgt["name"] if tgt else location
                if place.strip().lower() not in deck_boxes and basics.stays_out(card.get("name"), card.get("setCode"), card.get("number"), c.get("price"),
                                                                                bool(c.get("signed") or c.get("altered") or c.get("misprint")), rule):
                    lands += 1
                    continue
                self._add(card, c, store, place, tags, session, box)
                w = {"name": card.get("name", ""), "set_code": (card.get("setCode") or "").upper(), "number": card.get("number", ""),
                     "finish": c.get("finish") or "nonfoil", "lang": card.get("lang") or "en"}
                at = wished.setdefault((*w.values(), place.lower()), {**w, "card_id": card["id"], "set_name": card.get("setName", ""), "qty": 0})
                at["qty"] += 1
                c["committed"] = True
                added += 1
            # cards you wanted go off the wishlist, which only the cloud has: they wait here for the next sync (cloud._wishes)
            if added:
                self.con.execute("CREATE TABLE IF NOT EXISTS wish_queue (id TEXT PRIMARY KEY, cards TEXT)")
                self.con.execute("INSERT INTO wish_queue VALUES (?, ?)", (str(uuid.uuid4()), json.dumps([{**v, "place": k[-1]} for k, v in wished.items()])))
            if proxies:                                                         # sent by cloud._proxies
                self.con.execute("CREATE TABLE IF NOT EXISTS proxy_queue (id TEXT PRIMARY KEY, cards TEXT)")
                self.con.execute("INSERT INTO proxy_queue VALUES (?, ?)", (str(uuid.uuid4()), json.dumps(list(proxies.values()))))
            self.con.commit()
            if added or proxies:
                session.d["committedAt"] = _now()
                session.d["committedTo"] = {"store": store, "location": location, "tags": tags}
            session.save()
        return {"added": added, "needsReview": skipped, "basics": lands, "proxies": sum(p["qty"] for p in proxies.values())}

    def _deck_boxes(self) -> set:
        """The names of the decks' boxes, lower case (none before the first sync)."""
        with self.lock:
            try:
                return {r[0].strip().lower() for r in self.con.execute("SELECT name FROM cloud_folders WHERE kind = 'deckbox' AND deleted = 0") if r[0]}
            except sqlite3.OperationalError:
                return set()

    def _add(self, card: dict, c: dict, store: str, location: str, tags: list[str], session, box: dict | None = None) -> None:
        finish = c.get("finish") or "nonfoil"
        cond = c.get("condition") or "Near Mint"
        lang = card.get("lang") or "en"
        alt, mis = int(bool(c.get("altered"))), int(bool(c.get("misprint")))
        sig, by = int(bool(c.get("signed"))), (c.get("signedBy") or "") if c.get("signed") else ""
        row = self.con.execute("SELECT id, qty, tags FROM items WHERE card_id = ? AND finish = ? AND condition = ? AND lang = ? "
                               "AND store = ? AND location = ? AND altered = ? AND misprint = ? "
                               "AND COALESCE(signed, 0) = ? AND COALESCE(signed_by, '') = ? COLLATE NOCASE "
                               "AND grade IS NULL "                             # a card in a slab is its own line
                               "AND COALESCE(for_trade, 0) = 0 "                # nor does a new card go up for trade by itself
                               # copies you got another way (a trade, a box) keep their own line, with what they cost
                               "AND COALESCE(acquired_ref, '') = ? AND (acquired_ref IS NOT NULL OR (acquired_at IS NULL AND acquired_how IS NULL))",
                               (card["id"], finish, cond, lang, store, location, alt, mis, sig, by, box["id"] if box else "")).fetchone()
        price = c.get("price")
        if row:
            merged = _tags(_tags(row["tags"]) + tags)
            self.con.execute("UPDATE items SET qty = qty + 1, price = COALESCE(?, price), tags = ?, updated_at = ? WHERE id = ?",
                             (price, ",".join(merged), _now(), row["id"]))
            return
        self.con.execute(
            "INSERT INTO items (card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, "
            "condition, lang, qty, price, store, location, tags, added_at, updated_at, session_id, session_name, note, "
            "altered, misprint, signed, signed_by, card_json, acquired_at, acquired_how, acquired_ref, acquired_value) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (card["id"], card.get("name", ""), (card.get("setCode") or "").lower(), card.get("setName", ""),
             card.get("number", ""), card.get("rarity", ""), card.get("colors", ""), card.get("typeLine", ""),
             card.get("manaValue"), finish, cond, lang, price, store, location, ",".join(tags), _now(), _now(),
             session.id, session.name, c.get("note") or "", alt, mis, sig, by, json.dumps(card),
             *((box["day"], "opened", box["id"], price) if box else (None,) * 4)))

    # ------------------------------------------------------------------ reading
    def _close(self, f: dict) -> list[str]:
        """The closest card names when nothing in the collection matches the search text as typed (else none)."""
        q = (f.get("q") or "").strip()
        if not q:
            return []
        with self.lock:
            if self.con.execute(f"SELECT 1 FROM items WHERE {TYPED} LIMIT 1", _typed_args(q)).fetchone():
                return []
            names = [r[0] for r in self.con.execute("SELECT DISTINCT name FROM items WHERE name IS NOT NULL UNION SELECT alt_name(set_code, number) FROM items") if r[0]]
        return close_names(q, names)

    def _where(self, f: dict) -> tuple[str, list]:
        sql, args = ["1=1"], []
        if not f.get("location") and not f.get("ids"):       # a deck's box or a binder still shows the ones in it
            sql.append("NOT " + basics.sql(self.basic_rule()))
        q = (f.get("q") or "").strip()
        if q:
            close = self._close(f)
            marks = ",".join("?" * len(close))
            sql.append(f"(name IN ({marks}) OR alt_name(set_code, number) IN ({marks}))" if close else TYPED)
            args += close * 2 or _typed_args(q)
        for key, col in TEXT_FILTERS.items():
            v = f.get(key)
            if v not in (None, "", []):
                vs = v if isinstance(v, list) else [v]
                sql.append(f"{col} COLLATE NOCASE IN ({','.join('?' * len(vs))})")
                args += [str(x) for x in vs]
        if f.get("special") in ("signed", "altered", "misprint"):
            sql.append(f"{f['special']} = 1")
        if f.get("special") == "graded":
            sql.append("grade IS NOT NULL")
        if f.get("tag"):
            sql.append("(',' || LOWER(tags) || ',') LIKE ?")
            args.append(f"%,{str(f['tag']).lower()},%")
        if f.get("type"):
            sql.append("type_line LIKE ?")
            args.append(f"%{f['type']}%")
        if f.get("color"):
            cs = [x for x in str(f["color"]) if x in "WUBRG"]
            if str(f["color"]).upper() == "C":
                sql.append("(colors = '' OR colors IS NULL) AND type_line NOT LIKE '%Land%'")
            elif str(f["color"]).upper() == "L":
                sql.append("type_line LIKE '%Land%'")
            else:
                for ch in cs:
                    sql.append("colors LIKE ?")
                    args.append(f"%{ch}%")
        for key, col in (("minPrice", "price >= ?"), ("maxPrice", "price <= ?"), ("minMv", "mana_value >= ?"),
                         ("maxMv", "mana_value <= ?"), ("minQty", "qty >= ?")):
            if f.get(key) not in (None, ""):
                sql.append(col)
                args.append(float(f[key]))
        if f.get("ids"):
            sql.append(f"id IN ({','.join('?' * len(f['ids']))})")
            args += [int(i) for i in f["ids"]]
        return " AND ".join(sql), args

    def query(self, f: dict | None = None) -> dict:
        f = f or {}
        where, args = self._where(f)
        order = SORTS.get(f.get("sort") or "name", SORTS["name"]) + (" DESC" if f.get("dir") == "desc" else " ASC")
        q = (f.get("q") or "").strip()
        if q:                            # the closest name first; the chosen sort within that
            close = self._close(f)
            order = (f"CASE {' '.join(f'WHEN ? IN (name, alt_name(set_code, number)) THEN {i}' for i in range(len(close)))} END, " if close else "card_rank(name, set_code, number, ?), ") + order
        limit = max(1, min(int(f.get("limit") or 100), 1000))
        off = max(0, int(f.get("offset") or 0))
        with self.lock:
            total = self.con.execute(f"SELECT COUNT(*) n, COALESCE(SUM(qty),0) cards, COALESCE(SUM(price*qty),0) value "
                                     f"FROM items WHERE {where}", args).fetchone()
            rows = self.con.execute(f"SELECT {COLUMNS} FROM items WHERE {where} ORDER BY {order}, id LIMIT ? OFFSET ?",
                                    args + (close or [q] if q else []) + [limit, off]).fetchall()
        return {"items": [self._out(r) for r in rows], "lines": total["n"], "cards": total["cards"],
                "value": round(total["value"], 2), "limit": limit, "offset": off, "close": bool(q and close)}

    @staticmethod
    def _out(r) -> dict:
        d = {k: r[k] for k in r.keys() if k != "card_json"}
        d["tags"] = _tags(d["tags"])
        d["altered"], d["misprint"] = bool(d["altered"]), bool(d["misprint"])
        d["signed"], d["signed_by"], d["grade"] = bool(d["signed"]), d["signed_by"] or "", d["grade"] or ""
        try:
            d["imageUrl"] = json.loads(r["card_json"]).get("imageUrl", "")
        except (TypeError, ValueError):
            d["imageUrl"] = ""
        return d

    def facets(self) -> dict:
        with self.lock:
            col = lambda c: [r[0] for r in self.con.execute(f"SELECT DISTINCT {c} FROM items WHERE {c} != '' ORDER BY {c} COLLATE NOCASE")]
            tags = sorted({t for (v,) in self.con.execute("SELECT tags FROM items WHERE tags != ''") for t in _tags(v)},
                          key=str.lower)
            named = {k: [r[0] for r in self.con.execute("SELECT name FROM lists WHERE kind = ? ORDER BY name COLLATE NOCASE", (k,))]
                     for k in ("store", "location")}
            try:    # binders and boxes from the phone / web app (cloud sync)
                binders = [{"name": r[0], "kind": r[1]} for r in self.con.execute(
                    "SELECT name, kind FROM cloud_folders WHERE deleted = 0 AND kind IN ('binder', 'box', 'trade') ORDER BY name COLLATE NOCASE")]
            except sqlite3.Error:
                binders = []
        locs = set(col("location")) | set(named["location"]) | {b["name"] for b in binders}
        return {"stores": sorted(set(col("store")) | set(named["store"]), key=str.lower),
                "locations": sorted(locs, key=str.lower), "binders": binders, "opened": self.opened(),
                "sets": col("set_code"), "tags": tags, "conditions": col("condition"), "finishes": col("finish"), "langs": col("lang")}

    def opened(self) -> list[dict]:
        """The packs and boxes still being filled, from the web app's "Opened packs and boxes" page (cloud sync), newest
        first. The same as Opened in src/CardScanner.Core/Collection/Inventory.Opened.cs."""
        try:
            with self.lock:
                return [dict(r) for r in self.con.execute("SELECT id, name, day, price FROM cloud_opened WHERE done = 0 ORDER BY day DESC, name COLLATE NOCASE")]
        except sqlite3.Error:                                    # never signed in
            return []

    # ---- the decks from the Decks page (cloud sync): the same as src/CardScanner.Core/Collection/Inventory.Decks.cs
    @staticmethod
    def _deck_key(name: str) -> str:
        """The front face's name, so a two-faced card is the same card with or without its back."""
        return rules._norm((name or "").split(" // ")[0])

    def _owned(self) -> dict:
        out: dict = {}
        for name, qty in self.con.execute("SELECT name, SUM(qty) FROM items GROUP BY name"):
            out[self._deck_key(name)] = out.get(self._deck_key(name), 0) + (qty or 0)
        return out

    def _deck_lines(self, did: str, owned: dict | None) -> list[tuple]:
        """[(card id, name, copies)]: commander, main deck, sideboard, not the maybeboard. owned given: less what is owned."""
        left, out = dict(owned or {}), []
        for cid, name, qty in self.con.execute(
                "SELECT card_id, name, qty FROM cloud_deck_cards WHERE deck_id = ? AND board <> 'maybe' AND qty > 0 "
                "ORDER BY CASE board WHEN 'commander' THEN 0 WHEN 'main' THEN 1 ELSE 2 END, name, id", (did,)):
            k = self._deck_key(name)
            have = min(qty, left.get(k, 0))
            left[k] = left.get(k, 0) - have
            if qty > have:
                out.append((cid, name, qty - have))
        return out

    def decks(self) -> list[dict]:
        """[{id, name, format, cards, missing}]; empty until the machine is signed in and has synced."""
        with self.lock:
            try:
                rows = list(self.con.execute("SELECT id, name, format FROM cloud_decks ORDER BY name COLLATE NOCASE"))
            except sqlite3.Error:
                return []
            owned = self._owned() if rows else {}
            return [{"id": r[0], "name": r[1], "format": r[2] or "", "cards": sum(x[2] for x in self._deck_lines(r[0], None)),
                     "missing": sum(x[2] for x in self._deck_lines(r[0], owned))} for r in rows]

    def deck_list(self, did: str, missing: bool, lookup=None) -> tuple[str, str] | None:
        """(name, "1 Sol Ring (CMM) 400\n...") or None. lookup: card ids -> {id: card}, for each line's printing."""
        with self.lock:
            try:
                d = self.con.execute("SELECT name FROM cloud_decks WHERE id = ?", (did,)).fetchone()
            except sqlite3.Error:
                return None
            if not d:
                return None
            lines = self._deck_lines(did, self._owned() if missing else None)
        cards = lookup({x[0] for x in lines}) if lookup and lines else {}

        def printing(c) -> str:
            if not c or not re.fullmatch(r"[A-Za-z0-9]{2,6}", c.set_code or ""):
                return ""
            return f" ({c.set_code.upper()})" + (f" {c.collector_number}" if re.fullmatch(r"[A-Za-z0-9\-★]+", c.collector_number or "") else "")
        return d["name"], "\n".join(f"{q} {n}{printing(cards.get(cid))}" for cid, n, q in lines)

    def add_name(self, kind: str, name: str) -> None:
        """A store or location name to pick from before any card uses it."""
        if kind in ("store", "location") and name.strip():
            with self.lock:
                self.con.execute("INSERT OR IGNORE INTO lists VALUES (?, ?)", (kind, name.strip()))
                self.con.commit()

    # ------------------------------------------------------------------ changing
    def _carve(self, item: int, n: int) -> int:
        """A line of its own for n more copies like line `item`. Returns its id. A new line to the cloud too."""
        cols = [r[1] for r in self.con.execute("PRAGMA table_info(items)") if r[1] not in ("id", "qty", "dirty") and not r[1].startswith("cloud_")]
        cl = ", ".join(cols)
        return self.con.execute(f"INSERT INTO items (qty, {cl}) SELECT ?, {cl} FROM items WHERE id = ?", (n, item)).lastrowid

    def _copies(self, ids: list, changes: dict, every: bool) -> tuple[list, list]:
        """Which lines an edit goes to, once the copies that stay as they are have a line of their own: (lines, [(new, from)]).
        A quantity above what a line has adds copies, and only those are different."""
        qty = None if changes.get("qty") in (None, "") else max(0, int(changes["qty"]))
        other = any(v not in (None, "", []) for k, v in changes.items() if k not in ("qty", "every", "signedBy"))
        to, new = [], []
        for i in ids:
            have = self.con.execute("SELECT qty FROM items WHERE id = ?", (i,)).fetchone()[0] or 0
            if qty is not None and other and qty > have > 0:
                new.append((self._carve(i, qty - have), i))
                to.append(new[-1][0])
                continue
            if qty is not None:
                have = qty
                self.con.execute("UPDATE items SET qty = ?, updated_at = ? WHERE id = ?", (qty, _now(), i))
            if other and not every and have > 1:
                new.append((self._carve(i, 1), i))
                self.con.execute("UPDATE items SET qty = qty - 1, updated_at = ? WHERE id = ?", (_now(), i))
                to.append(new[-1][0])
            elif other:
                to.append(i)
        return to, new

    def _uncarve(self, new: list) -> None:
        """A copy that came out the same as the line it's from goes back on it."""
        for a, b in new:
            x, y = (dict(self.con.execute("SELECT * FROM items WHERE id = ?", (i,)).fetchone()) for i in (a, b))
            if all(x[k] == y[k] for k in x if k not in ("id", "qty", "dirty", "updated_at") and not k.startswith("cloud_")):
                self.con.execute("UPDATE items SET qty = qty + ? WHERE id = ?", (x["qty"], b))
                self.con.execute("DELETE FROM items WHERE id = ?", (a,))

    def bulk_edit(self, f: dict, changes: dict, price_of=None) -> int:
        """Changes every line the filter picks (or the chosen ids). changes: condition / finish / store / location /
        note / lang (set), signed (+ signedBy) / altered / misprint (true or false), qty (set), priceSet, priceFactor (x), addTags, removeTags, delete (true).
        every (default true): every copy of a line changes; false: just one copy of each, the others stay as they are.
        Prices of graded cards stay as they are: they come from sales of that grade, or your own value, in the web app.
        A line whose finish changes takes that finish's price: price_of(card_id, finish) -> float | None (None = blank)."""
        where, args = self._where(f)
        with self.lock:
            # picked once, up front: changing what the filter looks at (say, the location) mustn't lose the lines halfway
            ids = [r["id"] for r in self.con.execute(f"SELECT id FROM items WHERE {where}", args).fetchall()]
            picked, every = len(ids), changes.get("every", True) is not False
            if changes.get("delete") and not every:
                self.con.executemany("UPDATE items SET qty = qty - 1, updated_at = ? WHERE id = ?", [(_now(), i) for i in ids])
                self.con.execute("DELETE FROM items WHERE qty <= 0")
                self.con.commit()
                return picked
            new = []
            if not changes.get("delete"):
                ids, new = self._copies(ids, changes, every)
            where, args = f"id IN ({','.join(map(str, ids))})", []
            if changes.get("delete"):
                n = self.con.execute(f"DELETE FROM items WHERE {where}", args).rowcount
                self.con.commit()
                return n
            if changes.get("finish") is not None:              # before the rest, so a price typed in (or a factor) still counts
                fin = str(changes["finish"])
                for r in self.con.execute(f"SELECT id, card_id FROM items WHERE {where} AND finish IS NOT ? AND grade IS NULL", (*args, fin)).fetchall():
                    self.con.execute("UPDATE items SET price = ? WHERE id = ?", (price_of(r["card_id"], fin) if price_of else None, r["id"]))
            sets, sargs = ["updated_at = ?"], [_now()]
            for k in EDITABLE:
                if changes.get(k) not in (None,):
                    sets.append(f"{k} = ?")
                    sargs.append(str(changes[k]))
            for k in ("signed", "altered", "misprint"):
                if changes.get(k) is not None:
                    sets.append(f"{k} = ?")
                    sargs.append(int(bool(changes[k])))
            if changes.get("signed") is not None:              # who signed it goes with the flag
                sets.append("signed_by = ?")
                sargs.append(str(changes.get("signedBy") or "").strip() if changes["signed"] else "")
            if changes.get("priceSet") not in (None, ""):
                sets.append("price = CASE WHEN grade IS NULL THEN ? ELSE price END")
                sargs.append(float(changes["priceSet"]))
            if changes.get("priceFactor") not in (None, ""):
                sets.append("price = CASE WHEN grade IS NULL THEN ROUND(price * ?, 2) ELSE price END")
                sargs.append(float(changes["priceFactor"]))
            n = picked if changes.get("qty") not in (None, "") else 0
            if len(sets) > 1:
                n = max(n, self.con.execute(f"UPDATE items SET {', '.join(sets)} WHERE {where}", sargs + args).rowcount)
            add, rem = _tags(changes.get("addTags")), {t.lower() for t in _tags(changes.get("removeTags"))}
            if add or rem:
                for r in self.con.execute(f"SELECT id, tags FROM items WHERE {where}", args).fetchall():
                    cur = [t for t in _tags(r["tags"]) if t.lower() not in rem]
                    self.con.execute("UPDATE items SET tags = ?, updated_at = ? WHERE id = ?",
                                     (",".join(_tags(cur + add)), _now(), r["id"]))
                n = picked
            self._uncarve(new)
            self.con.execute("DELETE FROM items WHERE qty <= 0")
            self.con.commit()
            return n

    # ------------------------------------------------------------------ export
    def export(self, f: dict, formats: list[str]) -> list[tuple[str, str]]:
        """[(file suffix, text)] for the lines the filter picks. Only the collection formats make sense here."""
        where, args = self._where(f)
        with self.lock:
            rs = self.con.execute(f"SELECT {COLUMNS} FROM items WHERE {where} ORDER BY name COLLATE NOCASE", args).fetchall()
        rows = []
        for r in rs:
            try:
                card = json.loads(r["card_json"])
            except (TypeError, ValueError):
                continue
            rows.append({"card": card, "finish": r["finish"], "condition": r["condition"], "altered": bool(r["altered"]),
                         "misprint": bool(r["misprint"]), "signed": bool(r["signed"]), "signedBy": r["signed_by"] or "", "unchecked": False, "qty": r["qty"]})
        return exports.write_rows(rows, formats)

    def stats(self) -> dict:
        with self.lock:
            t = self.con.execute("SELECT COUNT(*) lines, COALESCE(SUM(qty),0) cards, COALESCE(SUM(price*qty),0) value "
                                 f"FROM items WHERE NOT {basics.sql(self.basic_rule())}").fetchone()
        return {"lines": t["lines"], "cards": t["cards"], "value": round(t["value"], 2)}


# ---------------------------------------------------------------------------------------------- value history (B11)
def daily_value(inv: "Inventory", price_of=None) -> dict:
    """Once a day: refresh line prices from the catalog (price_of(card_id, finish) -> float | None), remember the
    biggest moves, and save the collection's total. Safe to call more than once a day (the day's row is replaced)."""
    day = dt.date.today().isoformat()
    with inv.lock:
        con = inv.con
        con.execute("CREATE TABLE IF NOT EXISTS value_history (day TEXT PRIMARY KEY, cards INTEGER, value REAL)")
        con.execute("CREATE TABLE IF NOT EXISTS price_moves (day TEXT, card_id TEXT, name TEXT, finish TEXT, old REAL, new REAL, qty INTEGER)")
        moved = 0
        if price_of:
            con.execute("DELETE FROM price_moves WHERE day = ?", (day,))
            for r in con.execute("SELECT id, card_id, name, finish, price, qty, condition FROM items WHERE grade IS NULL").fetchall():
                if r[4] is not None and (r[6] or "Near Mint") != "Near Mint":
                    continue                                   # a played copy keeps its price by condition (the web app looks it up)
                new = price_of(r[1], r[3])
                if new is None or r[4] == new:
                    continue
                con.execute("UPDATE items SET price = ? WHERE id = ?", (new, r[0]))
                if r[4] is not None and abs(new - r[4]) >= max(0.25, 0.05 * r[4]):
                    con.execute("INSERT INTO price_moves VALUES (?,?,?,?,?,?,?)", (day, r[1], r[2], r[3], r[4], new, r[5]))
                    moved += 1
        cards, value = con.execute("SELECT COALESCE(SUM(qty), 0), COALESCE(SUM(qty * price), 0) FROM items WHERE NOT " + basics.sql(inv.basic_rule())).fetchone()
        con.execute("INSERT OR REPLACE INTO value_history VALUES (?, ?, ?)", (day, cards, round(value, 2)))
        con.commit()
    return {"day": day, "cards": cards, "value": round(value, 2), "moved": moved}


# ---------------------------------------------------------------------------------------------- pack / lot builder (B14)
def build_packs(inv: "Inventory", f: dict, packs: int, recipe: dict, seed: int | None = None, spread_value: bool = True) -> dict:
    """Random packs or lots from the collection lines the filter picks. recipe: {"common": 10, "uncommon": 3,
    "rare": 1, "any": 0} ("rare" takes rares and mythics). With spread_value the rares go out most-valuable-first round
    robin, so no pack gets all the good ones. Nothing is taken out of the collection: it's a pick list."""
    import random
    rnd = random.Random(seed)
    where, args = inv._where(f)
    with inv.lock:
        rows = inv.con.execute(f"SELECT id, name, set_code, number, rarity, price, qty, location FROM items WHERE {where} AND grade IS NULL", args).fetchall()
    pool: dict[str, list] = {"common": [], "uncommon": [], "rare": [], "any": []}
    for r in rows:
        rar = (r[4] or "").lower()
        key = "rare" if rar in ("rare", "mythic") else rar if rar in ("common", "uncommon") else "any"
        for _ in range(r[6]):
            card = {"name": r[1], "set": (r[2] or "").upper(), "number": r[3], "rarity": rar, "price": r[5] or 0, "location": r[7] or ""}
            pool[key].append(card)
            pool["any"].append(card) if key != "any" else None
    out = [{"pack": i + 1, "cards": [], "value": 0.0} for i in range(packs)]
    used = set()
    short = {}
    for kind in ("rare", "uncommon", "common", "any"):
        n = int(recipe.get(kind) or 0)
        if not n:
            continue
        cands = [c for c in pool[kind] if id(c) not in used]
        if spread_value and kind == "rare":
            cands.sort(key=lambda c: -c["price"])
        else:
            rnd.shuffle(cands)
        need = n * packs
        if len(cands) < need:
            short[kind] = need - len(cands)
        order = list(range(packs))
        for i, c in enumerate(cands[:need]):
            p = order[i % packs] if (i // packs) % 2 == 0 else order[packs - 1 - i % packs]     # snake order spreads value
            out[p]["cards"].append(c)
            used.add(id(c))
    for p in out:
        p["value"] = round(sum(c["price"] for c in p["cards"]), 2)
    return {"packs": out, "short": short, "pool": {k: len(v) for k, v in pool.items()}}
