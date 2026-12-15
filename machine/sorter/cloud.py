"""Sorter -> Schmidt TCG cloud library (Supabase), so cards the machine adds show up in the phone and web apps.

Settings -> Account: sign in once with the same email and password as the apps; the machine keeps a refresh token
(not the password). After that, every change to the machine's collection is pushed:
  - each collection line becomes a line in the cloud library (source "sorter"), with a fixed id made from the
    account and the machine's line id, so pushing again updates it instead of adding a copy;
  - each location ("Box 3") becomes a Box in Binders & lists, and its cards are put in it;
  - lines deleted on the machine are deleted in the cloud too.
It only pushes (the machine doesn't take edits back from the apps): edit a sorted card on the machine and the cloud
copy follows; edit it in the app and the next change on the machine wins for that line.
"""
from __future__ import annotations

import datetime as dt
import json
import threading
import urllib.error
import urllib.request
import uuid

URL = "https://unfevuftxztcaaiwlimq.supabase.co"
KEY = "sb_publishable_WT9YAReH6kzkFFRUsQz4Gw_LZmgqo2e"      # the public key the apps use; rows are locked to their owner
NS = uuid.UUID("5c1d7a3e-1f2b-4b8e-9c55-7a1b9e0d2f10")


def _call(method: str, path: str, body=None, token: str | None = None, headers: dict | None = None, timeout=30):
    req = urllib.request.Request(URL + path, data=None if body is None else json.dumps(body).encode(), method=method)
    req.add_header("apikey", KEY)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            t = r.read()
            return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors="replace")
        try:
            j = json.loads(msg)
            msg = j.get("msg") or j.get("message") or j.get("error_description") or j.get("error") or msg
        except ValueError:
            pass
        raise RuntimeError(f"{e.code}: {msg}") from None


class Cloud:
    def __init__(self, settings: dict, save, log=print):
        self.s, self.save, self.log = settings, save, log
        self.lock = threading.Lock()
        self.access, self.expires = None, 0.0
        self.last_error, self.last_push = "", settings.get("cloudLastPush", "")

    # ---------------------------------------------------------------- account
    @property
    def linked(self) -> bool:
        return bool(self.s.get("cloudRefresh"))

    def sign_in(self, email: str, password: str) -> dict:
        r = _call("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": password})
        self._take(r)
        self.s["cloudEmail"] = email
        self.s["cloudLastPush"] = ""          # a new link: push everything once
        self.save()
        return {"ok": True, "email": email}

    def sign_out(self) -> None:
        for k in ("cloudRefresh", "cloudEmail", "cloudUser", "cloudLastPush"):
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

    def _push(self, inv) -> dict:
        tok = self.token()
        user = self.s["cloudUser"]
        since = self.s.get("cloudLastPush") or ""
        with inv.lock:
            inv.con.execute("CREATE TABLE IF NOT EXISTS tombstones (id INTEGER, at TEXT)")
            inv.con.execute("CREATE TRIGGER IF NOT EXISTS items_tomb AFTER DELETE ON items BEGIN "
                            "INSERT INTO tombstones VALUES (old.id, datetime('now')); END")
            inv.con.commit()
            rows = [dict(r) for r in inv.con.execute("SELECT * FROM items WHERE updated_at > ? OR ? = ''", (since, since))]
            gone = [r[0] for r in inv.con.execute("SELECT id FROM tombstones")]
        started = dt.datetime.now().isoformat(timespec="seconds")
        boxes = {}
        for r in rows:
            loc = (r.get("location") or "").strip()
            if loc and loc not in boxes:
                boxes[loc] = {"id": self._id("box", loc.lower()), "user_id": user, "name": loc, "kind": "box", "deleted": False}
        if boxes:
            _call("POST", "/rest/v1/folders?on_conflict=id", list(boxes.values()), tok,
                  {"Prefer": "resolution=merge-duplicates,return=minimal"})
        out = []
        for r in rows:
            tags = [t for t in (r.get("tags") or "").split(",") if t]
            loc = (r.get("location") or "").strip()
            out.append({"id": self._id("item", r["id"]), "user_id": user, "card_id": r["card_id"], "name": r["name"],
                        "set_code": (r.get("set_code") or "").upper(), "set_name": r.get("set_name") or "", "number": r.get("number") or "",
                        "rarity": r.get("rarity") or "", "type_line": r.get("type_line") or "", "mana_value": r.get("mana_value"),
                        "colors": r.get("colors") or "", "finish": r.get("finish") or "nonfoil", "condition": r.get("condition") or "Near Mint",
                        "lang": r.get("lang") or "en", "qty": r.get("qty") or 1, "price": r.get("price"), "tags": tags,
                        "note": r.get("note") or "", "location": loc, "folder_id": boxes[loc]["id"] if loc else None,
                        "altered": bool(r.get("altered")), "misprint": bool(r.get("misprint")), "source": "sorter",
                        "source_ref": str(r["id"]), "deleted": False})
        for i in range(0, len(out), 500):
            _call("POST", "/rest/v1/items?on_conflict=id", out[i:i + 500], tok, {"Prefer": "resolution=merge-duplicates,return=minimal"})
        if gone:
            for i in range(0, len(gone), 200):
                ids = ",".join(self._id("item", g) for g in gone[i:i + 200])
                _call("PATCH", f"/rest/v1/items?id=in.({ids})", {"deleted": True}, tok, {"Prefer": "return=minimal"})
            with inv.lock:
                inv.con.execute("DELETE FROM tombstones")
                inv.con.commit()
        self.s["cloudLastPush"] = started
        self.save()
        self.last_error = ""
        if out or gone:
            self.log(f"Cloud: sent {len(out)} collection lines" + (f", deleted {len(gone)}" if gone else "") + ".")
        return {"ok": True, "sent": len(out), "deleted": len(gone), "boxes": len(boxes)}
