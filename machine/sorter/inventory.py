"""The collection: every card you've committed from a session, kept between sessions on the machine.

A session is the staging area: scan, review, then "Add to collection" (with a store, a location and tags). The same
card (printing, finish, condition, language, store and location) is one line with a quantity. Look at it, filter it,
change many lines at once, and export it (ManaBox, Moxfield, Deckbox, TCGplayer list) from any browser.

On disk: ~/sorter_data/inventory.sqlite
"""
from __future__ import annotations

import datetime as dt
import json
import sqlite3
import threading

import exports
import rules

COLUMNS = ("id, card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, condition, lang, "
           "qty, price, store, location, tags, added_at, updated_at, session_id, session_name, note, altered, misprint, "
           "card_json")
SORTS = {"name": "name COLLATE NOCASE", "price": "price", "added": "added_at", "set": "set_code COLLATE NOCASE, number",
         "qty": "qty", "value": "price * qty", "rarity": "rarity", "updated": "updated_at"}
EDITABLE = ("condition", "finish", "store", "location", "note", "lang")
TEXT_FILTERS = {"set": "set_code", "rarity": "rarity", "finish": "finish", "condition": "condition", "store": "store",
                "location": "location", "lang": "lang"}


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
        """)

    # ------------------------------------------------------------------ adding
    def commit_session(self, session, store: str = "", location: str = "", tags=None) -> dict:
        """Adds the session's usable cards (not 'wrong', not 'printing not listed', not still waiting for review)
        to the collection. Cards already added by an earlier commit are skipped, so it is safe to run twice."""
        tags = _tags(tags)
        added = skipped = 0
        with self.lock, session.lock:
            for c in session.cards:
                card = c.get("card")
                if c.get("committed") or not card or c.get("noCard") or c.get("verdict") in exports.LEFT_OUT:
                    continue
                if c.get("flagged") and not c.get("verdict"):
                    skipped += 1
                    continue
                tgt = rules.bin_target(getattr(session, "setup", None), c)       # the bin's binder/box, if it has one
                self._add(card, c, store, tgt["name"] if tgt else location, tags, session)
                c["committed"] = True
                added += 1
            self.con.commit()
            if added:
                session.d["committedAt"] = _now()
                session.d["committedTo"] = {"store": store, "location": location, "tags": tags}
            session.save()
        return {"added": added, "needsReview": skipped}

    def _add(self, card: dict, c: dict, store: str, location: str, tags: list[str], session) -> None:
        finish = c.get("finish") or "nonfoil"
        cond = c.get("condition") or "Near Mint"
        lang = card.get("lang") or "en"
        alt, mis = int(bool(c.get("altered"))), int(bool(c.get("misprint")))
        row = self.con.execute("SELECT id, qty, tags FROM items WHERE card_id = ? AND finish = ? AND condition = ? AND lang = ? "
                               "AND store = ? AND location = ? AND altered = ? AND misprint = ?",
                               (card["id"], finish, cond, lang, store, location, alt, mis)).fetchone()
        price = c.get("price")
        if row:
            merged = _tags(_tags(row["tags"]) + tags)
            self.con.execute("UPDATE items SET qty = qty + 1, price = COALESCE(?, price), tags = ?, updated_at = ? WHERE id = ?",
                             (price, ",".join(merged), _now(), row["id"]))
            return
        self.con.execute(
            "INSERT INTO items (card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, "
            "condition, lang, qty, price, store, location, tags, added_at, updated_at, session_id, session_name, note, "
            "altered, misprint, card_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?)",
            (card["id"], card.get("name", ""), (card.get("setCode") or "").lower(), card.get("setName", ""),
             card.get("number", ""), card.get("rarity", ""), card.get("colors", ""), card.get("typeLine", ""),
             card.get("manaValue"), finish, cond, lang, price, store, location, ",".join(tags), _now(), _now(),
             session.id, session.name, c.get("note") or "", alt, mis, json.dumps(card)))

    # ------------------------------------------------------------------ reading
    def _where(self, f: dict) -> tuple[str, list]:
        sql, args = ["1=1"], []
        q = (f.get("q") or "").strip()
        if q:
            sql.append("(name LIKE ? OR set_code LIKE ? OR set_name LIKE ? OR tags LIKE ? OR note LIKE ?)")
            args += [f"%{q}%"] * 5
        for key, col in TEXT_FILTERS.items():
            v = f.get(key)
            if v not in (None, "", []):
                vs = v if isinstance(v, list) else [v]
                sql.append(f"{col} COLLATE NOCASE IN ({','.join('?' * len(vs))})")
                args += [str(x) for x in vs]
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
        limit = max(1, min(int(f.get("limit") or 100), 1000))
        off = max(0, int(f.get("offset") or 0))
        with self.lock:
            total = self.con.execute(f"SELECT COUNT(*) n, COALESCE(SUM(qty),0) cards, COALESCE(SUM(price*qty),0) value "
                                     f"FROM items WHERE {where}", args).fetchone()
            rows = self.con.execute(f"SELECT {COLUMNS} FROM items WHERE {where} ORDER BY {order}, id LIMIT ? OFFSET ?",
                                    args + [limit, off]).fetchall()
        return {"items": [self._out(r) for r in rows], "lines": total["n"], "cards": total["cards"],
                "value": round(total["value"], 2), "limit": limit, "offset": off}

    @staticmethod
    def _out(r) -> dict:
        d = {k: r[k] for k in r.keys() if k != "card_json"}
        d["tags"] = _tags(d["tags"])
        d["altered"], d["misprint"] = bool(d["altered"]), bool(d["misprint"])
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
                "locations": sorted(locs, key=str.lower), "binders": binders,
                "sets": col("set_code"), "tags": tags, "conditions": col("condition"), "finishes": col("finish"), "langs": col("lang")}

    def add_name(self, kind: str, name: str) -> None:
        """A store or location name to pick from before any card uses it."""
        if kind in ("store", "location") and name.strip():
            with self.lock:
                self.con.execute("INSERT OR IGNORE INTO lists VALUES (?, ?)", (kind, name.strip()))
                self.con.commit()

    # ------------------------------------------------------------------ changing
    def bulk_edit(self, f: dict, changes: dict) -> int:
        """Changes every line the filter picks (or the chosen ids). changes: condition / finish / store / location /
        note / lang (set), qty (set), priceSet, priceFactor (x), addTags, removeTags, delete (true)."""
        where, args = self._where(f)
        with self.lock:
            # picked once, up front: changing what the filter looks at (say, the location) mustn't lose the lines halfway
            ids = [r["id"] for r in self.con.execute(f"SELECT id FROM items WHERE {where}", args).fetchall()]
            where, args = f"id IN ({','.join(map(str, ids))})", []
            if changes.get("delete"):
                n = self.con.execute(f"DELETE FROM items WHERE {where}", args).rowcount
                self.con.commit()
                return n
            sets, sargs = ["updated_at = ?"], [_now()]
            for k in EDITABLE:
                if changes.get(k) not in (None,):
                    sets.append(f"{k} = ?")
                    sargs.append(str(changes[k]))
            if changes.get("qty") not in (None, ""):
                sets.append("qty = ?")
                sargs.append(max(0, int(changes["qty"])))
            if changes.get("priceSet") not in (None, ""):
                sets.append("price = ?")
                sargs.append(float(changes["priceSet"]))
            if changes.get("priceFactor") not in (None, ""):
                sets.append("price = ROUND(price * ?, 2)")
                sargs.append(float(changes["priceFactor"]))
            n = 0
            if len(sets) > 1:
                n = self.con.execute(f"UPDATE items SET {', '.join(sets)} WHERE {where}", sargs + args).rowcount
            add, rem = _tags(changes.get("addTags")), {t.lower() for t in _tags(changes.get("removeTags"))}
            if add or rem:
                for r in self.con.execute(f"SELECT id, tags FROM items WHERE {where}", args).fetchall():
                    cur = [t for t in _tags(r["tags"]) if t.lower() not in rem]
                    self.con.execute("UPDATE items SET tags = ?, updated_at = ? WHERE id = ?",
                                     (",".join(_tags(cur + add)), _now(), r["id"]))
                n = len(ids)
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
                         "misprint": bool(r["misprint"]), "unchecked": False, "qty": r["qty"]})
        return exports.write_rows(rows, formats)

    def stats(self) -> dict:
        with self.lock:
            t = self.con.execute("SELECT COUNT(*) lines, COALESCE(SUM(qty),0) cards, COALESCE(SUM(price*qty),0) value "
                                 "FROM items").fetchone()
        return {"lines": t["lines"], "cards": t["cards"], "value": round(t["value"], 2)}


# ---------------------------------------------------------------------------------------------- deck / trade helpers
def _owned_by_name(inv: "Inventory") -> dict:
    """lower name (and each face) -> [item rows] for everything in the collection."""
    out: dict = {}
    with inv.lock:
        rows = inv.con.execute(f"SELECT {COLUMNS} FROM items").fetchall()
    for r in rows:
        d = dict(r)
        for key in {d["name"].lower(), *[f.strip().lower() for f in d["name"].split("//")]}:
            out.setdefault(key, []).append(d)
    return out


def deck_check(inv: "Inventory", text: str, lookup=None) -> dict:
    """A pasted deck list against the collection: what you own (and where it is), what's missing, and the tokens the
    deck makes vs the tokens you own. lookup(name) -> card JSON (with "tokens") for cards you don't own."""
    import rules
    owned = _owned_by_name(inv)
    lines, tokens, value_missing = [], {}, 0.0
    for e in rules.parse_deck(text):
        have = owned.get(e["name"].lower(), [])
        n = sum(h["qty"] for h in have)
        where = sorted({(h["location"] or "no location") + (f" ({h['set_code'].upper()})" if h["set_code"] else "") for h in have})
        card = None
        for h in have:
            try:
                card = json.loads(h["card_json"]); break
            except (TypeError, ValueError):
                pass
        if card is None and lookup:
            card = lookup(e["name"])
        price = ((card or {}).get("prices") or {}).get("nonfoil") or 0
        short = max(0, e["qty"] - n)
        value_missing += short * price
        for t in (card or {}).get("tokens") or []:
            tokens.setdefault(t["name"], set()).add(e["name"])
        lines.append({"name": e["name"], "need": e["qty"], "have": n, "missing": short, "where": where, "price": price,
                      "manaValue": (card or {}).get("manaValue"), "typeLine": (card or {}).get("typeLine", "")})
    tok_owned = {}
    with inv.lock:
        for r in inv.con.execute("SELECT name, qty FROM items WHERE type_line LIKE '%Token%'"):
            for f in r[0].split(" // "):
                tok_owned[f.strip().lower()] = tok_owned.get(f.strip().lower(), 0) + r[1]
    tok = [{"name": k, "madeBy": sorted(v), "have": tok_owned.get(k.lower(), 0)} for k, v in sorted(tokens.items())]
    return {"lines": lines, "cards": sum(l["need"] for l in lines), "owned": sum(min(l["have"], l["need"]) for l in lines),
            "missing": sum(l["missing"] for l in lines), "missingValue": round(value_missing, 2), "tokens": tok,
            "putBack": sorted(({"name": l["name"], "where": l["where"]} for l in lines if l["have"]), key=lambda x: (x["where"], x["name"]))}


def trade_extras(inv: "Inventory", keep: int = 4, min_price: float = 1.0, deck_texts=()) -> dict:
    """Trade-binder planner: copies beyond `keep` of a card (basic lands left out), worth at least min_price, minus the
    copies your decks use."""
    import rules
    in_decks: dict = {}
    for t in deck_texts:
        for e in rules.parse_deck(t):
            in_decks[e["name"].lower()] = in_decks.get(e["name"].lower(), 0) + e["qty"]
    with inv.lock:
        rows = inv.con.execute("SELECT name, SUM(qty), MAX(price), GROUP_CONCAT(DISTINCT location), type_line FROM items "
                               "GROUP BY name COLLATE NOCASE").fetchall()
    out = []
    for name, qty, price, locs, tl in rows:
        if "Basic" in (tl or "") or "Token" in (tl or ""):
            continue
        spare = qty - max(keep, in_decks.get(name.lower(), 0))
        if spare > 0 and (price or 0) >= min_price:
            out.append({"name": name, "have": qty, "inDecks": in_decks.get(name.lower(), 0), "spare": spare, "price": price,
                        "value": round(spare * (price or 0), 2), "where": [x for x in (locs or "").split(",") if x]})
    out.sort(key=lambda x: -x["value"])
    unused = []
    if deck_texts:
        unused = [{"name": n, "qty": q, "price": p} for n, q, p, _, tl in rows
                  if (p or 0) >= min_price and n.lower() not in in_decks and "Basic" not in (tl or "")]
        unused.sort(key=lambda x: -(x["price"] or 0))
    return {"spares": out, "spareValue": round(sum(x["value"] for x in out), 2), "notInDecks": unused[:200]}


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
            for r in con.execute("SELECT id, card_id, name, finish, price, qty FROM items").fetchall():
                new = price_of(r[1], r[3])
                if new is None or r[4] == new:
                    continue
                con.execute("UPDATE items SET price = ? WHERE id = ?", (new, r[0]))
                if r[4] is not None and abs(new - r[4]) >= max(0.25, 0.05 * r[4]):
                    con.execute("INSERT INTO price_moves VALUES (?,?,?,?,?,?,?)", (day, r[1], r[2], r[3], r[4], new, r[5]))
                    moved += 1
        cards, value = con.execute("SELECT COALESCE(SUM(qty), 0), COALESCE(SUM(qty * price), 0) FROM items").fetchone()
        con.execute("INSERT OR REPLACE INTO value_history VALUES (?, ?, ?)", (day, cards, round(value, 2)))
        con.commit()
    return {"day": day, "cards": cards, "value": round(value, 2), "moved": moved}


def value_report(inv: "Inventory", days: int = 365) -> dict:
    with inv.lock:
        con = inv.con
        con.execute("CREATE TABLE IF NOT EXISTS value_history (day TEXT PRIMARY KEY, cards INTEGER, value REAL)")
        con.execute("CREATE TABLE IF NOT EXISTS price_moves (day TEXT, card_id TEXT, name TEXT, finish TEXT, old REAL, new REAL, qty INTEGER)")
        hist = [{"day": d, "cards": c, "value": v} for d, c, v in con.execute(
            "SELECT day, cards, value FROM value_history ORDER BY day DESC LIMIT ?", (days,))][::-1]
        since = (dt.date.today() - dt.timedelta(days=7)).isoformat()
        moves = [{"day": d, "name": n, "finish": f, "old": o, "new": w, "qty": q, "change": round((w - o) * q, 2)} for d, n, f, o, w, q in con.execute(
            "SELECT day, name, finish, old, new, qty FROM price_moves WHERE day >= ? ORDER BY ABS((new - old) * qty) DESC LIMIT 40", (since,))]
    return {"history": hist, "moves": moves}


# ---------------------------------------------------------------------------------------------- pack / lot builder (B14)
def build_packs(inv: "Inventory", f: dict, packs: int, recipe: dict, seed: int | None = None, spread_value: bool = True) -> dict:
    """Random packs or lots from the collection lines the filter picks. recipe: {"common": 10, "uncommon": 3,
    "rare": 1, "any": 0} ("rare" takes rares and mythics). With spread_value the rares go out most-valuable-first round
    robin, so no pack gets all the good ones. Nothing is taken out of the collection: it's a pick list."""
    import random
    rnd = random.Random(seed)
    where, args = inv._where(f)
    with inv.lock:
        rows = inv.con.execute(f"SELECT id, name, set_code, number, rarity, price, qty, location FROM items WHERE {where}", args).fetchall()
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
