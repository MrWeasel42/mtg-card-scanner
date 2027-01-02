"""Sorter -> Schmidt TCG cloud library (Supabase), so cards the machine adds show up in the phone and web apps.

Settings -> Account: sign in once with the same email and password as the apps; the machine keeps a refresh token
(not the password). After that, every change to the machine's collection is pushed:
  - each collection line becomes a line in the cloud library (source "sorter"), with a fixed id made from the
    account and the machine's line id, so pushing again updates it instead of adding a copy;
  - each location ("Box 3") becomes a Box in Binders & lists, and its cards are put in it;
  - lines deleted on the machine are deleted in the cloud too.
The decks from the Decks page come in too (one way), to sort with.
It syncs both ways: cards added or changed in the phone or web app come into the machine's collection (their
binder or box name becomes the machine's location; wishlist cards stay out), and deletes go both ways. Each run
sends the machine's changes first, then takes the apps' changes; the newest change to a line wins.
The cloud permanently removes deleted lines KEEP_DAYS after the delete. A machine that hasn't synced in that long may
never hear about some deletes, so it first checks its whole collection against the cloud (see _resync).
"""
from __future__ import annotations

import datetime as dt
import gzip
import json
import threading
import urllib.error
import urllib.request
import uuid

import basics

URL = "https://unfevuftxztcaaiwlimq.supabase.co"
KEY = "sb_publishable_WT9YAReH6kzkFFRUsQz4Gw_LZmgqo2e"      # the public key the apps use; rows are locked to their owner
KEEP_DAYS = 30            # the cloud purges deleted rows this many days after the delete (supabase/migrations)
STALE_DAYS = KEEP_DAYS - 1  # away longer than this (1 day spare for clock drift): full re-sync
PULL_V = 5                # what a pull takes; see _since
NS = uuid.UUID("5c1d7a3e-1f2b-4b8e-9c55-7a1b9e0d2f10")


def _call(method: str, path: str, body=None, token: str | None = None, headers: dict | None = None, timeout=30):
    req = urllib.request.Request(URL + path, data=None if body is None else json.dumps(body).encode(), method=method)
    req.add_header("apikey", KEY)
    req.add_header("Content-Type", "application/json")
    req.add_header("Accept-Encoding", "gzip")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            t = gzip.decompress(r.read()) if r.headers.get("Content-Encoding") == "gzip" else r.read()
            return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        raw = e.read()
        msg = (gzip.decompress(raw) if e.headers.get("Content-Encoding") == "gzip" else raw).decode(errors="replace")
        try:
            j = json.loads(msg)
            msg = j.get("msg") or j.get("message") or j.get("error_description") or j.get("error") or msg
        except ValueError:
            pass
        raise RuntimeError(f"{e.code}: {msg}") from None


def grade_text(g) -> str | None:
    """A graded card's label as this machine shows it: "TAG 10 #Y6304908". None = not graded. It's only read here, never sent."""
    if not isinstance(g, dict) or not g.get("co"):
        return None
    tier = {"black": " Black Label", "pristine": " Pristine"}.get(g.get("tier") or "", "")
    return (f"{g['co']} {'Authentic' if g.get('g') == 'A' else g.get('g') or '?'}{tier}" + (f" #{g['cert']}" if g.get("cert") else "")
            + (" (est. price)" if g.get("est") and g.get("v") is None and g.get("my") is None else ""))


class Cloud:
    def __init__(self, settings: dict, save, log=print):
        self.s, self.save, self.log = settings, save, log
        self.lock = threading.Lock()
        self.access, self.expires = None, 0.0
        self.last_error = ""

    # ---------------------------------------------------------------- account
    @property
    def linked(self) -> bool:
        return bool(self.s.get("cloudRefresh"))

    def sign_in(self, email: str, password: str) -> dict:
        r = _call("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": password})
        self._take(r)
        self.s["cloudEmail"] = email
        self.s["cloudLastPush"] = ""          # a new link: send everything once, take everything once
        self.s["cloudPullSince"] = ""
        self.s["cloudDecksSince"] = {}
        self.s["cloudLastPull"] = ""
        self.save()
        return {"ok": True, "email": email}

    def relink(self, inv) -> None:
        """After signing in: send every line once, and start over with the decks (it may be another account)."""
        self.ensure(inv)
        with inv.lock:
            inv.con.execute("DELETE FROM cloud_decks")
            inv.con.execute("DELETE FROM cloud_deck_cards")
            inv.con.execute("DELETE FROM cloud_opened")
            inv.set_basic_rule(None)
            inv.con.execute("DELETE FROM wish_queue")
            inv.con.execute("DELETE FROM proxy_queue")
            inv.con.execute("UPDATE items SET dirty = 1")
            inv.con.commit()

    def sign_out(self) -> None:
        for k in ("cloudRefresh", "cloudEmail", "cloudUser", "cloudLastPush", "cloudPullSince", "cloudLastPull", "cloudDecksSince", "cloudMarks"):
            self.s.pop(k, None)
        self.access = None
        self.save()

    def _take(self, r: dict) -> None:
        self.access = r["access_token"]
        self.expires = dt.datetime.now().timestamp() + int(r.get("expires_in", 3600)) - 120
        self.s["cloudRefresh"] = r["refresh_token"]
        self.s["cloudUser"] = r["user"]["id"]
        self.save()

    def token(self) -> str:
        if not self.access or dt.datetime.now().timestamp() > self.expires:
            self._take(_call("POST", "/auth/v1/token?grant_type=refresh_token", {"refresh_token": self.s["cloudRefresh"]}))
        return self.access

    def status(self) -> dict:
        return {"linked": self.linked, "email": self.s.get("cloudEmail", ""), "lastPush": self.s.get("cloudLastPush", ""),
                "error": self.last_error}

    # ---------------------------------------------------------------- push
    def _id(self, kind: str, key) -> str:
        return str(uuid.uuid5(NS, f"{self.s['cloudUser']}:{kind}:{key}"))

    def push(self, inv) -> dict:
        """Pushes collection lines changed since the last push, and deletes. Safe to call any time."""
        if not self.linked:
            return {"ok": False, "error": "Not signed in."}
        with self.lock:
            try:
                return self._push(inv)
            except Exception as e:                                             # noqa: BLE001
                self.last_error = str(e)
                self.log(f"Cloud sync failed: {e}")
                return {"ok": False, "error": str(e)}

    @staticmethod
    def ensure(inv) -> None:
        """The machine's collection keeps, per line, its cloud id and whether it changed since it was last sent."""
        with inv.lock:
            con = inv.con
            cols = {r[1] for r in con.execute("PRAGMA table_info(items)")}
            if "cloud_id" not in cols:
                con.execute("ALTER TABLE items ADD COLUMN cloud_id TEXT")
            if "dirty" not in cols:
                con.execute("ALTER TABLE items ADD COLUMN dirty INTEGER DEFAULT 1")
            con.execute("CREATE INDEX IF NOT EXISTS idx_items_cloud ON items(cloud_id)")
            con.execute("CREATE TABLE IF NOT EXISTS tomb2 (id INTEGER, cloud_id TEXT, at TEXT)")
            con.execute("DROP TRIGGER IF EXISTS items_tomb")
            con.execute("CREATE TRIGGER IF NOT EXISTS items_tomb2 AFTER DELETE ON items BEGIN "
                        "INSERT INTO tomb2 VALUES (old.id, old.cloud_id, datetime('now')); END")
            # any change made on the machine marks the line to be sent (the sync itself writes dirty = -1 / 0)
            con.execute("CREATE TRIGGER IF NOT EXISTS items_dirty AFTER UPDATE ON items WHEN NEW.dirty = OLD.dirty AND OLD.dirty = 0 "
                        "BEGIN UPDATE items SET dirty = 1 WHERE id = NEW.id; END")
            con.execute("CREATE TABLE IF NOT EXISTS cloud_folders (id TEXT PRIMARY KEY, name TEXT, kind TEXT, deleted INTEGER)")
            con.execute("CREATE TABLE IF NOT EXISTS cloud_decks (id TEXT PRIMARY KEY, name TEXT, format TEXT)")
            con.execute("CREATE TABLE IF NOT EXISTS cloud_deck_cards (id TEXT PRIMARY KEY, deck_id TEXT, card_id TEXT, name TEXT, qty INTEGER, board TEXT)")
            con.execute("CREATE TABLE IF NOT EXISTS cloud_opened (id TEXT PRIMARY KEY, name TEXT, day TEXT, price REAL, done INTEGER)")
            con.execute("CREATE TABLE IF NOT EXISTS wish_queue (id TEXT PRIMARY KEY, cards TEXT)")
            con.execute("CREATE TABLE IF NOT EXISTS proxy_queue (id TEXT PRIMARY KEY, cards TEXT)")
            con.execute("CREATE INDEX IF NOT EXISTS idx_deck_cards ON cloud_deck_cards(deck_id)")
            con.commit()

    def _push(self, inv) -> dict:
        tok = self.token()
        user = self.s["cloudUser"]
        self.ensure(inv)
        if self.stale():
            self._resync(inv, tok)
        marks = self._marks(tok)
        # the newest change of each table is the same as after the last whole pull: nothing to ask for (one small request instead of five)
        settled = bool(marks) and marks == self.s.get("cloudMarks") and self.s.get("cloudPullV") == PULL_V and bool(self.s.get("cloudPullSince")) \
            and inv.basic_rule(known=True) is not None
        if not settled:
            self._pull_folders(inv, tok)      # first: a location that is already a binder in the apps must not become a second one
        with inv.lock:
            rows = [dict(r) for r in inv.con.execute("SELECT * FROM items WHERE dirty = 1")]
            gone = [dict(r) for r in inv.con.execute("SELECT * FROM tomb2")]
            folders = {r["name"].lower(): r["id"] for r in inv.con.execute("SELECT * FROM cloud_folders WHERE deleted = 0 AND kind NOT IN ('wishlist', 'deckfolder')")}
        boxes = {}
        kind = self.s.get("newLocationKind", "box") if self.s.get("newLocationKind") in ("box", "binder") else "box"
        for r in rows:
            loc = (r.get("location") or "").strip()
            if loc and loc.lower() not in folders and loc.lower() not in boxes:
                boxes[loc.lower()] = {"id": self._id("box", loc.lower()), "user_id": user, "name": loc, "kind": kind, "deleted": False}
        if boxes:
            _call("POST", "/rest/v1/folders?on_conflict=id", list(boxes.values()), tok, {"Prefer": "resolution=merge-duplicates,return=minimal"})
            folders.update({k: v["id"] for k, v in boxes.items()})
            with inv.lock:
                inv.con.executemany("INSERT OR REPLACE INTO cloud_folders VALUES (?, ?, ?, 0)", [(b["id"], b["name"], b["kind"]) for b in boxes.values()])
                inv.con.commit()
        out = []
        for r in rows:
            loc = (r.get("location") or "").strip()
            r["_cid"] = r.get("cloud_id") or self._id("item", r["id"])
            out.append({"id": r["_cid"], "user_id": user, "card_id": r["card_id"], "name": r["name"],
                        "set_code": (r.get("set_code") or "").upper(), "set_name": r.get("set_name") or "", "number": r.get("number") or "",
                        "rarity": r.get("rarity") or "", "type_line": r.get("type_line") or "", "mana_value": r.get("mana_value"),
                        "colors": r.get("colors") or "", "finish": r.get("finish") or "nonfoil", "condition": r.get("condition") or "Near Mint",
                        "lang": r.get("lang") or "en", "qty": r.get("qty") or 1, "price": r.get("price"),
                        "tags": [t for t in (r.get("tags") or "").split(",") if t], "note": r.get("note") or "", "location": loc,
                        "folder_id": folders.get(loc.lower()) if loc else None, "altered": bool(r.get("altered")),
                        "misprint": bool(r.get("misprint")), "signed": bool(r.get("signed")), "signed_by": r.get("signed_by") or "", "source": "sorter" if not r.get("cloud_id") or r.get("session_id") else "phone",
                        "source_ref": str(r["id"]), "deleted": False})
            # only with a new line: after that the web app keeps these, and what a line cost, up to date
            if not r.get("cloud_id") and r.get("for_trade"):
                out[-1]["for_trade"] = True              # a copy split off a listed line stays listed
            if not r.get("cloud_id") and r.get("acquired_ref"):
                out[-1].update({k: r[k] for k in ("acquired_at", "acquired_how", "acquired_ref", "acquired_value")})
        for i in range(0, len(out), 500):
            batch = out[i:i + 500]
            ours = [o for o in batch if o["source"] == "sorter"]
            # the source/source_ref of a line that came from the app stays as it was. These go in their own request: the
            # cloud refuses one whose rows don't all have the same fields
            apps = [{k: v for k, v in o.items() if k not in ("source", "source_ref")} for o in batch if o["source"] != "sorter"]
            same = {}
            for o in ours + apps:
                same.setdefault(tuple(sorted(o)), []).append(o)
            for part in same.values():
                _call("POST", "/rest/v1/items?on_conflict=id", part, tok, {"Prefer": "resolution=merge-duplicates,return=minimal"})
        with inv.lock:
            for r in rows:                      # sent: clean, unless it changed again meanwhile
                inv.con.execute("UPDATE items SET cloud_id = ?, dirty = 0 WHERE id = ? AND updated_at IS ? AND dirty = 1",
                                (r["_cid"], r["id"], r.get("updated_at")))
            inv.con.commit()
        if gone:
            ids = [g.get("cloud_id") or self._id("item", g["id"]) for g in gone]
            for i in range(0, len(ids), 200):
                _call("PATCH", f"/rest/v1/items?id=in.({','.join(ids[i:i + 200])})", {"deleted": True}, tok, {"Prefer": "return=minimal"})
            with inv.lock:
                inv.con.execute("DELETE FROM tomb2")
                inv.con.commit()
        self._wishes(inv, tok)
        self._proxies(inv, tok)
        pulled = {"changed": 0}
        if settled:
            self.s["cloudLastPull"] = dt.datetime.now().isoformat(timespec="seconds")
        else:
            self.s["cloudMarks"] = None               # until all of it is in
            pulled = self._pull(inv, tok)
            self._pull_decks(inv, tok)
            self._pull_opened(inv, tok)
            self.s["cloudMarks"] = marks
        self.s["cloudLastPush"] = dt.datetime.now().isoformat(timespec="seconds")
        self.save()
        self.last_error = ""
        if out or gone or pulled["changed"]:
            self.log(f"Cloud: sent {len(out)} lines" + (f", deleted {len(gone)}" if gone else "") + f", got {pulled['changed']} changes from the apps.")
        return {"ok": True, "sent": len(out), "deleted": len(gone), "boxes": len(boxes), "received": pulled["changed"]}

    def _marks(self, tok) -> dict | None:
        """The newest change of each table (sync_marks in supabase/migrations). None: ask every table, like before it was there."""
        try:
            r = _call("POST", "/rest/v1/rpc/sync_marks", {}, tok)
            return r if isinstance(r, dict) else None
        except RuntimeError as e:
            if str(e)[:3] in ("404", "500", "502", "503", "504"):
                return None
            raise

    def _wishes(self, inv, tok) -> None:
        """Tells the cloud what sessions added, so it goes off the wishlist (wish_added in supabase/migrations, CheckWishesAsync in
        CloudSync.cs). The cloud counts a batch once, so sending it again is safe. Trouble here never stops the sync."""
        with inv.lock:
            queue = [tuple(r) for r in inv.con.execute("SELECT id, cards FROM wish_queue ORDER BY rowid")]
            lists = {(r[0] or "").strip().lower() for r in inv.con.execute("SELECT name FROM cloud_folders WHERE kind = 'list' AND deleted = 0")}
        for batch, cards in queue:
            cards = [{k: v for k, v in c.items() if k != "place"} for c in json.loads(cards) if c["place"].strip() not in lists]   # a list (cube, gifts) isn't owned
            try:
                r = (_call("POST", "/rest/v1/rpc/wish_added", {"batch": batch, "cards": cards}, tok) or {}) if cards else {}
            except Exception as e:                                             # noqa: BLE001
                self.log(f"Couldn't check the wishlist, trying again with the next sync: {e}")
                return
            with inv.lock:
                inv.con.execute("DELETE FROM wish_queue WHERE id = ?", (batch,))
                inv.con.commit()
            if r.get("taken") or r.get("ask"):
                self.log(f"Wishlist: {r.get('taken') or 0} cards taken off" + (f", {r['ask']} are on it in another printing (answer in the app)" if r.get("ask") else "") + ".")

    def _proxies(self, inv, tok) -> None:
        """Scanned proxies go on the list of proxies (proxy_added in supabase/migrations, SendProxiesAsync in CloudSync.cs). The cloud counts a
        batch once. Trouble here never stops the sync."""
        with inv.lock:
            queue = [tuple(r) for r in inv.con.execute("SELECT id, cards FROM proxy_queue ORDER BY rowid")]
        for batch, cards in queue:
            try:
                _call("POST", "/rest/v1/rpc/proxy_added", {"batch": batch, "cards": json.loads(cards)}, tok)
            except Exception as e:                                             # noqa: BLE001
                self.log(f"Couldn't send the proxies, trying again with the next sync: {e}")
                return
            with inv.lock:
                inv.con.execute("DELETE FROM proxy_queue WHERE id = ?", (batch,))
                inv.con.commit()

    def stale(self) -> bool:
        """True when the last successful pull was more than STALE_DAYS ago (a fresh link pulls everything anyway)."""
        last = self.s.get("cloudLastPull") or self.s.get("cloudLastPush") or ""
        if not last or not self.s.get("cloudPullSince"):
            return False
        try:
            return dt.datetime.now() - dt.datetime.fromisoformat(last) > dt.timedelta(days=STALE_DAYS)
        except ValueError:
            return True

    def _all(self, tok, path: str) -> list:
        out, off = [], 0
        while True:
            rows = _call("GET", f"/rest/v1/{path}&updated_at=gt.1970-01-01T00%3A00%3A00%2B00%3A00&order=id.asc&offset={off}&limit=1000",
                         None, tok) or []
            out += rows
            if len(rows) < 1000:
                return out
            off += 1000

    def _resync(self, inv, tok) -> None:
        """Full re-sync for a machine that was away longer than the cloud keeps deletes. Lines the cloud no longer has
        are removed here (not sent back up), except the machine's own changes from the last KEEP_DAYS days. Then every
        line is pulled again on this run."""
        self.log(f"Cloud: last sync was over {STALE_DAYS} days ago, checking the whole collection against the cloud.")
        folders = self._all(tok, "folders?select=id,name,kind,deleted")
        live = {r["id"] for r in self._all(tok, "items?select=id,deleted") if not r.get("deleted")}
        cutoff = (dt.datetime.now() - dt.timedelta(days=KEEP_DAYS)).isoformat(timespec="seconds")
        with inv.lock:
            con = inv.con
            con.execute("DELETE FROM cloud_decks")
            con.execute("DELETE FROM cloud_deck_cards")
            con.execute("DELETE FROM cloud_folders")             # purged folders must not be used as folder_id again
            con.executemany("INSERT OR REPLACE INTO cloud_folders VALUES (?, ?, ?, ?)",
                            [(f["id"], f["name"], f["kind"], int(bool(f["deleted"]))) for f in folders])
            gone = [r["id"] for r in con.execute("SELECT id, cloud_id, dirty, updated_at FROM items WHERE cloud_id IS NOT NULL")
                    if r["cloud_id"] not in live and not (r["dirty"] == 1 and (r["updated_at"] or "") >= cutoff)]
            for i in range(0, len(gone), 500):
                part = gone[i:i + 500]
                marks = ",".join("?" * len(part))
                con.execute(f"DELETE FROM items WHERE id IN ({marks})", part)
                con.execute(f"DELETE FROM tomb2 WHERE id IN ({marks})", part)   # deleted in the cloud already: don't send
            con.commit()
        self.s["cloudDecksSince"] = {}
        self.s["cloudPullSince"] = ""                            # this run's pull takes everything again
        self.save()
        if gone:
            self.log(f"Cloud: removed {len(gone)} lines that were deleted in the apps while the machine was away.")

    # ---------------------------------------------------------------- pull (changes made in the phone / web app)
    lookup = None                  # card_id -> card JSON from the machine's catalog (set by the machine)

    def _since(self) -> str:
        # Pull format 2 sorts by id after updated_at: a 500-row upload shares one timestamp, and paging on the timestamp
        # alone could skip rows at a page edge. Format 3 also takes how a card was acquired, format 4 its grade, format 5 if it's up for trade. Machines on an older format
        # re-download everything once.
        return (self.s.get("cloudPullSince") if self.s.get("cloudPullV") == PULL_V else None) or "1970-01-01T00:00:00+00:00"

    def _pull_folders(self, inv, tok) -> None:
        """Binders and boxes: their names are the machine's "locations". One renamed in an app is renamed on its lines too."""
        frows = _call("GET", f"/rest/v1/folders?select=id,name,kind,deleted,updated_at&updated_at=gt.{urllib.request.quote(self._since(), safe='')}"
                             "&order=updated_at", None, tok) or []
        with inv.lock:
            con = inv.con
            for f in frows:
                was = con.execute("SELECT name FROM cloud_folders WHERE id = ?", (f["id"],)).fetchone()
                if was and was["name"] and was["name"] != f["name"] and not f["deleted"]:
                    con.execute("UPDATE items SET location = ?, dirty = CASE dirty WHEN 0 THEN -1 ELSE dirty END WHERE location = ? COLLATE NOCASE",
                                (f["name"], was["name"]))
                    con.execute("UPDATE items SET dirty = 0 WHERE dirty = -1")
                con.execute("INSERT OR REPLACE INTO cloud_folders VALUES (?, ?, ?, ?)", (f["id"], f["name"], f["kind"], int(bool(f["deleted"]))))
            con.commit()

    def refresh_decks(self, inv) -> None:
        """Just the decks, right before a sort that uses one. Without a connection the last known ones do."""
        if not self.linked or not self.lock.acquire(timeout=5):
            return
        try:
            self.ensure(inv)
            self._pull_decks(inv, self.token(), timeout=5)
            self.save()
        except Exception as e:                                                 # noqa: BLE001
            self.log(f"Couldn't check the decks for changes: {e}")
        finally:
            self.lock.release()

    def _pull_decks(self, inv, tok, timeout: int = 30) -> None:
        """The decks from the Decks page. They only come in: the machine never changes a deck."""
        marks = dict(self.s.get("cloudDecksSince") or {})
        for table, cols in (("decks", ("id", "name", "format")), ("deck_cards", ("id", "deck_id", "card_id", "name", "qty", "board"))):
            since = newest = marks.get(table) or "1970-01-01T00:00:00+00:00"
            live = "" if marks.get(table) else "&deleted=is.false"
            off = 0
            while True:
                rows = _call("GET", f"/rest/v1/{table}?select={','.join(cols)},deleted,updated_at&updated_at=gt.{urllib.request.quote(since, safe='')}{live}"
                                    f"&order=updated_at.asc,id.asc&offset={off}&limit=1000", None, tok, timeout=timeout) or []
                with inv.lock:
                    for r in rows:
                        newest = max(newest, r["updated_at"])
                        if r.get("deleted"):
                            inv.con.execute(f"DELETE FROM cloud_{table} WHERE id = ?", (r["id"],))
                        else:
                            inv.con.execute(f"INSERT OR REPLACE INTO cloud_{table} VALUES ({','.join('?' * len(cols))})", [r.get(c) for c in cols])
                    inv.con.commit()
                if len(rows) < 1000:
                    break
                off += 1000
            marks[table] = newest
        self.s["cloudDecksSince"] = marks

    def _pull_opened(self, inv, tok) -> None:
        """Packs and boxes from the "Opened packs and boxes" page, and the amounts that decide which basic lands count (see basics.py). They only come in, and there are never many: all of them."""
        rows = _call("GET", "/rest/v1/logs?select=id,kind,day,data,deleted,updated_at&kind=in.(opened,basicsrule)&deleted=is.false"
                            "&updated_at=gt.1970-01-01T00%3A00%3A00%2B00%3A00&order=updated_at.desc&limit=1000", None, tok) or []
        rule = max((r for r in rows if r["kind"] == "basicsrule" and not r.get("deleted")), key=lambda r: r["updated_at"], default=None)
        rows = [r for r in rows if r["kind"] == "opened"]
        with inv.lock:
            inv.set_basic_rule(basics.rule_of(rule and rule["data"]))
            inv.con.execute("DELETE FROM cloud_opened")
            inv.con.executemany("INSERT OR REPLACE INTO cloud_opened VALUES (?, ?, ?, ?, ?)",
                                [(r["id"], (r["data"] or {}).get("name") or "", r.get("day") or "", (r["data"] or {}).get("price") or 0,
                                  int(bool((r["data"] or {}).get("done")))) for r in rows if not r.get("deleted")])
            inv.con.commit()

    def _pull(self, inv, tok) -> dict:
        since = self._since()
        enc = lambda t: urllib.request.quote(t, safe="")
        newest, changed = since, 0
        with inv.lock:
            fmap = {r["id"]: dict(r) for r in inv.con.execute("SELECT * FROM cloud_folders")}
        off = 0
        while True:
            rows = _call("GET", f"/rest/v1/items?select=*&updated_at=gt.{enc(since)}&order=updated_at.asc,id.asc&offset={off}&limit=1000", None, tok) or []
            with inv.lock:
                con = inv.con
                for it in rows:
                    newest = max(newest, it["updated_at"])
                    f = fmap.get(it.get("folder_id") or "")
                    local = con.execute("SELECT id FROM items WHERE cloud_id = ?", (it["id"],)).fetchone()
                    if it.get("deleted") or (f and f["kind"] == "wishlist") or (it.get("qty") or 0) <= 0:
                        if local:
                            con.execute("DELETE FROM items WHERE id = ?", (local["id"],))
                            con.execute("DELETE FROM tomb2 WHERE id = ?", (local["id"],))   # don't send the delete back
                            changed += 1
                        continue
                    loc = f["name"] if f and not f["deleted"] else (it.get("location") or "")
                    vals = (it["card_id"], it["name"], (it.get("set_code") or "").lower(), it.get("set_name") or "", it.get("number") or "",
                            it.get("rarity") or "", it.get("colors") or "", it.get("type_line") or "", it.get("mana_value"),
                            it.get("finish") or "nonfoil", it.get("condition") or "Near Mint", it.get("lang") or "en", it.get("qty") or 1,
                            it.get("price"), loc, ",".join(it.get("tags") or []), it.get("note") or "", int(bool(it.get("altered"))),
                            int(bool(it.get("misprint"))), int(bool(it.get("signed"))), it.get("signed_by") or "",
                            it.get("acquired_at"), it.get("acquired_how"), it.get("acquired_ref"), it.get("acquired_value"), grade_text(it.get("grade")),
                            int(bool(it.get("for_trade"))))
                    if local:
                        con.execute("UPDATE items SET card_id=?, name=?, set_code=?, set_name=?, number=?, rarity=?, colors=?, type_line=?, "
                                    "mana_value=?, finish=?, condition=?, lang=?, qty=?, price=?, location=?, tags=?, note=?, altered=?, "
                                    "misprint=?, signed=?, signed_by=?, acquired_at=?, acquired_how=?, acquired_ref=?, acquired_value=?, grade=?, for_trade=?, updated_at=?, dirty=-1 WHERE id=?", vals + (dt.datetime.now().isoformat(timespec="seconds"), local["id"]))
                    else:
                        card = None
                        try:
                            card = self.lookup(it["card_id"]) if self.lookup else None
                        except Exception:                                      # noqa: BLE001
                            card = None
                        card = card or {"id": it["card_id"], "name": it["name"], "setCode": it.get("set_code") or "", "setName": it.get("set_name") or "",
                                        "number": it.get("number") or "", "rarity": it.get("rarity") or "", "typeLine": it.get("type_line") or "",
                                        "colors": it.get("colors") or "", "manaValue": it.get("mana_value"), "lang": it.get("lang") or "en",
                                        "prices": {"nonfoil": it.get("price")}}
                        now = dt.datetime.now().isoformat(timespec="seconds")
                        con.execute("INSERT INTO items (card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, "
                                    "condition, lang, qty, price, location, tags, note, altered, misprint, signed, signed_by, "
                                    "acquired_at, acquired_how, acquired_ref, acquired_value, grade, for_trade, added_at, updated_at, session_id, "
                                    "session_name, card_json, store, cloud_id, dirty) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'','',?,'',?,-1)",
                                    vals + (now, now, json.dumps(card), it["id"]))
                    changed += 1
                con.execute("UPDATE items SET dirty = 0 WHERE dirty = -1")
                con.commit()
            if len(rows) < 1000:
                break
            off += 1000
        self.s["cloudPullSince"] = newest
        self.s["cloudPullV"] = PULL_V
        self.s["cloudLastPull"] = dt.datetime.now().isoformat(timespec="seconds")
        return {"changed": changed}
