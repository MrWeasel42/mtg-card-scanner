"""Scan for a friend: a session whose cards go to someone else's Schmidt TCG account, not this machine's collection.

The friend signs in on the start screen (his email and password go straight to the account server; the password is
never stored). The machine keeps only a temporary login token, on that one session, until "Send to his account": then
only that session's cards are uploaded to his library (each bin's binder/box, if the bins were tagged, made in his
account if he doesn't have it yet), the token is signed out and deleted. A friend's session can never be added to
this machine's own collection.
"""
from __future__ import annotations

import datetime as dt
import secrets
import threading
import time
import uuid

import cloud
import exports
import rules

_PENDING: dict[str, dict] = {}       # signed in on the start screen, not attached to a session yet (id -> login)
_LOCK = threading.Lock()


def _now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _folders(token: str) -> list[dict]:
    rows = cloud._call("GET", "/rest/v1/folders?select=id,name,kind&deleted=eq.false&kind=neq.deckfolder&order=name", None, token) or []
    return [{"id": r["id"], "name": r["name"], "kind": r.get("kind") or "box"} for r in rows]


def sign_in(email: str, password: str) -> dict:
    """The friend's login for a session about to start. Returns {ok, id, email, folders}."""
    email = (email or "").strip()
    if not email or not password:
        return {"ok": False, "error": "Enter his email and password."}
    try:
        r = cloud._call("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": password})
    except Exception as e:                                        # noqa: BLE001
        msg = str(e)
        return {"ok": False, "error": "Wrong email or password." if "invalid" in msg.lower() or "400" in msg else f"Couldn't sign in: {msg}"}
    folders = _folders(r["access_token"])
    gid = secrets.token_hex(8)
    with _LOCK:
        for k in [k for k, v in _PENDING.items() if time.time() - v["at"] > 3600]:   # forget sign-ins nobody used
            _PENDING.pop(k, None)
        _PENDING[gid] = {"email": email, "user": r["user"]["id"], "refresh": r["refresh_token"], "at": time.time()}
    return {"ok": True, "id": gid, "email": email, "folders": [{"name": f["name"], "kind": f["kind"]} for f in folders]}


def cancel(gid: str) -> None:
    with _LOCK:
        g = _PENDING.pop(gid, None)
    if g:
        _logout(g)


def attach(session, gid: str) -> bool:
    """Ties a signed-in friend to the session that just started."""
    with _LOCK:
        g = _PENDING.pop(gid, None)
    if not g:
        return False
    session.d["guest"] = {"email": g["email"], "user": g["user"], "refresh": g["refresh"], "attachedAt": _now()}
    session.save()
    return True


def info(session) -> dict | None:
    """What the screens may show about a friend's session (never the token)."""
    g = session.d.get("guest")
    return {k: g.get(k) for k in ("email", "sentAt", "sent", "lines", "skipped")} if g else None


def _access(g: dict) -> str:
    r = cloud._call("POST", "/auth/v1/token?grant_type=refresh_token", {"refresh_token": g["refresh"]})
    g["refresh"] = r["refresh_token"]
    return r["access_token"]


def _logout(g: dict) -> None:
    try:
        cloud._call("POST", "/auth/v1/logout?scope=local", {}, _access(g))
    except Exception:                                             # noqa: BLE001
        pass


def send(session) -> dict:
    """Uploads the session's cards to the friend's account, then signs him out of this machine."""
    g = session.d.get("guest")
    if not g:
        return {"ok": False, "error": "This isn't a friend's session."}
    if not g.get("refresh"):
        return {"ok": False, "error": f"Already sent to {g.get('email')} ({g.get('sent', 0)} cards). He'd need to sign in again to send more."}
    try:
        tok = _access(g)
        session.save()                                            # the refreshed token
        user = g["user"]
        folders = {f["name"].lower(): f["id"] for f in _folders(tok)}
        rows = [r for r in exports._rows(session.cards, session.setup) if not r["unchecked"] and not r["proxy"]]
        skipped = sum(1 for c in session.cards if c.get("card") and c.get("flagged") and not c.get("verdict"))
        new = {}
        for r in rows:                                            # a tagged bin's binder/box he doesn't have yet: make it
            n = (r.get("binder") or "").strip()
            if n and n.lower() not in folders and n.lower() not in new:
                new[n.lower()] = {"id": str(uuid.uuid4()), "user_id": user, "name": n, "kind": r.get("binderType") or "box", "deleted": False}
        if new:
            cloud._call("POST", "/rest/v1/folders", list(new.values()), tok, {"Prefer": "return=minimal"})
            folders.update({k: v["id"] for k, v in new.items()})
        out = []
        for k, r in enumerate(rows):
            c, n = r["card"], (r.get("binder") or "").strip()
            price = (c.get("prices") or {}).get(r["finish"]) or (c.get("prices") or {}).get("nonfoil")
            out.append({"id": str(uuid.uuid5(cloud.NS, f"{user}:guest:{session.id}:{k}")), "user_id": user, "card_id": c["id"],
                        "name": c.get("name", ""), "set_code": (c.get("setCode") or "").upper(), "set_name": c.get("setName", ""),
                        "number": c.get("number", ""), "rarity": c.get("rarity", ""), "type_line": c.get("typeLine", ""),
                        "mana_value": c.get("manaValue"), "colors": c.get("colors", ""), "finish": r["finish"], "condition": r["condition"],
                        "lang": c.get("lang") or "en", "qty": r["qty"], "price": price, "tags": [], "note": "", "location": n,
                        "folder_id": folders.get(n.lower()) if n else None, "altered": r["altered"], "misprint": r["misprint"],
                        "signed": r["signed"], "signed_by": r["signedBy"],
                        "source": "sorter", "source_ref": f"friend:{session.id}", "deleted": False})
        for i in range(0, len(out), 500):
            cloud._call("POST", "/rest/v1/items?on_conflict=id", out[i:i + 500], tok, {"Prefer": "resolution=merge-duplicates,return=minimal"})
        cards = sum(o["qty"] for o in out)
        try:
            cloud._call("POST", "/auth/v1/logout?scope=local", {}, tok)
        except Exception:                                         # noqa: BLE001
            pass
        session.d["guest"] = {"email": g["email"], "sentAt": _now(), "sent": cards, "lines": len(out), "skipped": skipped}
        session.save()
        return {"ok": True, "email": g["email"], "sent": cards, "lines": len(out), "skipped": skipped, "newBoxes": [v["name"] for v in new.values()]}
    except Exception as e:                                        # noqa: BLE001
        return {"ok": False, "error": f"Couldn't send: {e}"}


def forget(session) -> dict:
    """Signs the friend out without sending (the session stays; its CSVs still have his cards)."""
    g = session.d.get("guest")
    if g and g.get("refresh"):
        _logout(g)
        session.d["guest"] = {k: v for k, v in g.items() if k in ("email", "sentAt", "sent", "lines", "skipped")}
        session.d["guest"]["forgotten"] = True
        session.save()
    return {"ok": True}
