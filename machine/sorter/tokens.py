"""Token mode: scan a stack of tokens, flip it, scan it again, and pair the two passes by position.

Many tokens are double-sided (Treasure // Dinosaur), and many single-sided ones have an ad or a rules reminder on the
back instead of a normal Magic back. The art on one side alone doesn't say what the other side is, so:

  pass 1 scans every token in the stack, in order; pass 2 scans the same stack again, flipped, in the same order
  (or the reverse order if you flipped the whole stack over: a setting). Scan N of pass 1 and scan N of pass 2 are the
  two sides of the same token. Every scan counts as a position, even if the machine couldn't read it, so the order
  never slips. Nothing is ever sent to an unknown bin: every token goes to the same bin.

What a scan can be (`kind`):
  face     it matches a token face in the catalog (the catalog has one row per face of a double-sided token: the
           back-face row's id is "<front id>:b")
  mtgback  a normal Magic card back        (learned from your corrections: the "training library")
  adback   an ad / helper back, no card    (learned from your corrections)
  unknown  none of those: the review screen asks you (Single / Double / Ad back), and the answer teaches the library

A pair is then:
  double   one side matches a front face and the other its back face (same card)
  single   one side matches a token, the other is a plain Magic back
  ad       one side matches a token, the other is an ad / helper back
  check    something didn't fit: the review screen shows the candidates
"""
from __future__ import annotations

import json
import os
import threading

import numpy as np

TOKEN_LAYOUTS = {"token", "double_faced_token", "token_back", "emblem"}
TOKEN_MIN = 0.60            # cosine similarity: below this the picture isn't a known token face
LIBRARY_MIN = 0.88          # a scan this close to a labelled crop is that kind of back
LIBRARY_MARGIN = 0.02       # ...unless a catalog token matches at least this much better
CANDIDATES = 12
ALT_GAP = 0.03              # other printings with art this close to the best one are offered as alternatives
MODES = ("single", "double", "ad")
LABELS = ("mtgback", "adback")


COLLECTOR_BONUS = 0.20       # a token whose printed set + number match what was read on the card
NUMBER_ONLY_BONUS = 0.04


def _norm_set(code: str) -> set:
    """Scryfall files tokens under a token set ("txln", "tmh3") but the card prints the parent set ("XLN", "MH3")."""
    c = (code or "").lower()
    return {c, c[1:]} if len(c) >= 4 and c[0] == "t" else {c}


def collector_bonus(p, coll: dict) -> float:
    sets, nums = set(coll.get("sets") or []), set(str(n).lstrip("0") or "0" for n in coll.get("numbers") or [])
    num = (p.number or "").lower().lstrip("0")
    num_ok = bool(nums) and (num in nums or num.split("/")[0].lstrip("0") in nums)
    set_ok = bool(sets & _norm_set(getattr(p, "set_code", "") or getattr(p, "set", "")))
    return COLLECTOR_BONUS if (num_ok and set_ok) else NUMBER_ONLY_BONUS if (num_ok and not sets) else 0.0


def front_id(cid: str) -> str:
    return cid[:-2] if cid.endswith(":b") else cid


def is_back_row(cid: str) -> bool:
    return cid.endswith(":b")


class TrainingLibrary:
    """Crops of backs you've labelled (a normal Magic back, an ad back). A new scan that looks like one of them is
    called that kind straight away. Lives in <data dir>/token_training/."""

    def __init__(self, folder: str):
        self.folder = folder
        self.path = os.path.join(folder, "library.json")
        self.lock = threading.Lock()
        self.items: list[dict] = []           # {"label", "file", "vec"}
        self._mat: np.ndarray | None = None
        if os.path.exists(self.path):
            try:
                self.items = json.load(open(self.path))
            except (OSError, ValueError):
                self.items = []
        self._rebuild()

    def _rebuild(self) -> None:
        self._mat = np.array([i["vec"] for i in self.items], dtype=np.float32) if self.items else None

    def add(self, label: str, crop_jpeg: bytes, vec) -> None:
        if label not in LABELS:
            raise ValueError("label must be mtgback or adback")
        with self.lock:
            d = os.path.join(self.folder, label)
            os.makedirs(d, exist_ok=True)
            name = f"{len(self.items) + 1:05d}.jpg"
            with open(os.path.join(d, name), "wb") as f:
                f.write(crop_jpeg)
            self.items.append({"label": label, "file": f"{label}/{name}", "vec": [round(float(x), 4) for x in vec]})
            os.makedirs(self.folder, exist_ok=True)
            tmp = self.path + ".tmp"
            json.dump(self.items, open(tmp, "w"))
            os.replace(tmp, self.path)
            self._rebuild()

    def nearest(self, vecs) -> tuple[str, float] | None:
        """vecs: the embeddings of the scan (upright and turned around). Best (label, similarity) over the library."""
        if self._mat is None:
            return None
        sims = np.asarray(vecs, dtype=np.float32) @ self._mat.T          # views x items
        i = int(np.argmax(sims.max(axis=0)))
        return self.items[i]["label"], float(sims[:, i].max())

    def counts(self) -> dict:
        out = {k: 0 for k in LABELS}
        for i in self.items:
            out[i["label"]] += 1
        return out


class TokenReader:
    """Reads one photo: straightens the card, fingerprints it, compares it with every token face in the catalog."""

    def __init__(self, get_recognizer, data_dir: str):
        self.get_rec = get_recognizer              # () -> Recognizer | None
        self.library = TrainingLibrary(os.path.join(data_dir, "token_training"))
        self._rows: tuple | None = None
        self._rows_for = None

    # ------------------------------------------------------------ catalog side
    def _token_rows(self, rec):
        """(ids, matrix) of every token face that has a fingerprint, built once per loaded catalog."""
        if self._rows is not None and self._rows_for is rec:
            return self._rows
        ids, rows = [], []
        for cid, p in rec.cards.by_id.items():
            if p.layout in TOKEN_LAYOUTS and rec.index.contains(cid):
                ids.append(cid)
                rows.append(rec.index.row[cid])
        mat = rec.index.vectors[rows] if rows else np.zeros((0, rec.index.dim), np.float32)
        self._rows, self._rows_for = (ids, mat), rec
        return self._rows

    def ready(self) -> bool:
        return self.get_rec() is not None

    def embed(self, photo):
        """(crop jpeg, [vec upright, vec turned], found) for a BGR photo."""
        import cv2
        from engine import detector
        from engine.recognizer import HI_H, HI_W, _resize
        rec = self.get_rec()
        det = detector.detect(photo)
        hi = detector.warp(photo, det.corners, HI_W, HI_H) if det.found else _resize(photo, HI_W, HI_H)
        small = _resize(hi, detector.WIDTH, detector.HEIGHT)
        vecs = rec.fp.embed_batch([small, cv2.rotate(small, cv2.ROTATE_180)])
        jpeg = cv2.imencode(".jpg", hi, [cv2.IMWRITE_JPEG_QUALITY, 90])[1].tobytes()
        self._hi = (hi, cv2.rotate(hi, cv2.ROTATE_180))             # for the collector line read that follows
        return jpeg, vecs, bool(det.found)

    def read(self, jpeg: bytes) -> dict:
        """-> {"found", "kind", "sim", "candidates": [...], "crop": jpeg}. Never raises: a photo that can't be read is
        kind "unknown" (it still takes its place in the order)."""
        import cv2
        rec = self.get_rec()
        if rec is None:
            return {"found": False, "kind": "unknown", "sim": 0.0, "candidates": [], "crop": None, "error": "card reader not ready"}
        try:
            photo = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
            if photo is None:
                raise ValueError("couldn't open the photo")
            crop, vecs, found = self.embed(photo)
            res = self.classify(rec, vecs)
            coll = self.read_collector(rec, res.get("view", 0), want_both=res["kind"] != "face")
            if coll:                                                    # the printed set + number sharpen the art match
                res = self.classify(rec, vecs, coll)
            return {**res, "coll": coll, "found": found, "crop": crop}
        except Exception as e:                                          # noqa: BLE001
            return {"found": False, "kind": "unknown", "sim": 0.0, "candidates": [], "crop": None, "error": str(e)}

    def read_collector(self, rec, view: int, want_both: bool = False) -> dict | None:
        """The printed line at the bottom left ("012/012 P FNM XLN*EN", "0082 MH3 . EN") -> {"sets": [...], "numbers": [...]}.
        Same reader as for normal cards. Tokens and ad backs both print it."""
        try:
            views = [view, 1 - view] if want_both else [view]
            for v in views:
                cl = rec._read_collector(self._hi[v], 2.0)
                if cl.numbers or cl.set_codes:
                    return {"sets": sorted(x.lower() for x in cl.set_codes), "numbers": sorted(cl.numbers),
                            "view": v, "raw": cl.raw[:60]}
        except Exception:                                               # noqa: BLE001
            pass
        return None

    def classify(self, rec, vecs, coll: dict | None = None) -> dict:
        ids, mat = self._token_rows(rec)
        cands, top, view = [], 0.0, 0
        if len(ids):
            both = mat @ np.asarray(vecs, np.float32).T
            scores = both.max(axis=1)                                     # best of the two views, per token face
            if coll:
                bonus = np.zeros(len(ids), np.float32)
                for i, cid in enumerate(ids):
                    p = rec.cards.by_id[cid]
                    bonus[i] = collector_bonus(p, coll)
                scores = scores + bonus
            k = min(CANDIDATES, len(scores))
            order = np.argpartition(-scores, k - 1)[:k]
            order = order[np.lexsort((order, -scores[order]))]
            info = rec.catalog.get_many([ids[i] for i in order])
            for i in order:
                c = info.get(ids[i])
                if c is None:
                    continue
                cands.append({"id": c.id, "sim": round(float(scores[i]), 4), "printed": bool(coll and collector_bonus(rec.cards.by_id[c.id], coll) >= COLLECTOR_BONUS), "name": c.name, "setCode": c.set_code,
                              "number": c.collector_number, "typeLine": c.type_line, "imageUrl": c.image_url,
                              "side": "back" if is_back_row(c.id) else "front", "card": c.json()})
            top = cands[0]["sim"] if cands else 0.0
            view = int(both[order[0]].argmax()) if len(order) else 0
        lib = self.library.nearest(vecs)
        kind = "face" if top >= TOKEN_MIN else "unknown"
        if lib and lib[1] >= LIBRARY_MIN and lib[1] >= top - LIBRARY_MARGIN:
            kind = lib[0]
        return {"kind": kind, "sim": top, "view": view, "candidates": cands if kind == "face" or kind == "unknown" else cands[:3],
                "libSim": round(lib[1], 4) if lib else None}

    def teach(self, label: str, crop_jpeg: bytes) -> None:
        """You said this crop is a normal back / an ad back: remember what it looks like."""
        import cv2
        rec = self.get_rec()
        img = cv2.imdecode(np.frombuffer(crop_jpeg, np.uint8), cv2.IMREAD_COLOR)
        from engine import detector
        from engine.recognizer import _resize
        small = _resize(img, detector.WIDTH, detector.HEIGHT)
        self.library.add(label, crop_jpeg, rec.fp.embed_batch([small])[0])

    def reclassify(self, crop_jpeg: bytes, coll: dict | None = None) -> dict | None:
        """The kind/candidates of a saved crop with the library as it is now (after teaching)."""
        import cv2
        rec = self.get_rec()
        if rec is None:
            return None
        img = cv2.imdecode(np.frombuffer(crop_jpeg, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return None
        from engine import detector
        from engine.recognizer import _resize
        small = _resize(img, detector.WIDTH, detector.HEIGHT)
        vecs = rec.fp.embed_batch([small, cv2.rotate(small, cv2.ROTATE_180)])
        return self.classify(rec, vecs, coll)


# ------------------------------------------------------------------------------------------------ pairing
def _faces(t: dict) -> list[dict]:
    return t.get("candidates") or [] if t.get("kind") == "face" else []


def _best_double(a: dict, b: dict):
    """The (front id, score) of a double-sided token whose front matched one scan and whose back matched the other."""
    best = None
    for ca in _faces(a)[:6]:
        for cb in _faces(b)[:6]:
            if cb["id"] == ca["id"] + ":b" or ca["id"] == cb["id"] + ":b":
                score = ca["sim"] + cb["sim"]
                if best is None or score > best[1]:
                    best = (front_id(ca["id"]), score, ca, cb)
    return best


def _alts(t: dict, chosen_id: str) -> list[dict]:
    cs = _faces(t)
    if not cs:
        return []
    top = cs[0]["sim"]
    return [c for c in cs if c["id"] != chosen_id and c["sim"] >= top - ALT_GAP][:6]


def _same_number(a: dict, b: dict) -> bool:
    na, nb = (a.get("coll") or {}).get("numbers"), (b.get("coll") or {}).get("numbers")
    return bool(na and nb and set(na) & set(nb))


def resolve_pair(a: dict, b: dict, override: dict | None = None) -> dict:
    """a, b: the two scans' "tok" dicts. Returns {"mode", "status", "reason", "card", "alts"}.
    override: {"mode": single|double|ad, "cardId": ...} from the review screen."""
    override = override or {}
    want = override.get("mode")
    out = {"mode": None, "status": "check", "reason": "", "cardId": None, "faceId": None, "alts": []}
    dbl = _best_double(a, b)
    af, bf = a.get("kind") == "face", b.get("kind") == "face"
    if override.get("cardId"):
        out.update(cardId=override["cardId"], mode=want or ("double" if dbl else "single"), status="ok", reason="you picked it")
        return out
    if dbl and want in (None, "double"):
        out.update(mode="double", status="ok", cardId=dbl[0], reason="front and back both matched" + (" (same printed number)" if _same_number(a, b) else ""))
        return out
    if want == "double":
        if af or bf:
            t = a if af else b
            c = _faces(t)[0]
            out.update(mode="double", status="check", cardId=front_id(c["id"]), reason="you said double-sided, but only one side matched",
                       alts=_alts(t, c["id"]))
        else:
            out.update(mode="double", reason="you said double-sided, but neither side matched a token")
        return out
    # single or ad: one side is a token, the other is a back
    if af != bf or (af and bf and want in ("single", "ad")):
        t, other = (a, b) if af else (b, a)
        c = _faces(t)[0]
        kind = other.get("kind")
        mode = want or ("ad" if kind == "adback" else "single")
        out.update(mode=mode, cardId=front_id(c["id"]) if is_back_row(c["id"]) and not want else c["id"], alts=_alts(t, c["id"]))
        if is_back_row(c["id"]) and not want:
            out.update(status="check", mode="double", reason="matched the back of a double-sided token, the other side didn't match")
        elif kind == "unknown" and not want:
            out.update(status="check", reason="the other side isn't recognized yet: Single, Double or Ad back?")
        else:
            out.update(status="ok", reason="token + " + ("ad back" if mode == "ad" else "normal back"))
        if out["status"] == "ok" and out["alts"]:
            out.update(status="pick", reason=f"{len(out['alts'])} printings with the same art")
        return out
    if af and bf:
        c = max((_faces(a)[0], _faces(b)[0]), key=lambda x: x["sim"])
        out.update(cardId=c["id"], reason="two token faces that don't belong together: one card, or two tokens stuck together?")
        return out
    out.update(reason="neither side matched a token")
    return out


def sides(session_d: dict) -> tuple[list[dict], list[dict]]:
    """The session's scans split into pass 1 and pass 2, each in scan order."""
    p1 = [c for c in session_d["cards"] if (c.get("tok") or {}).get("pass") == 1]
    p2 = [c for c in session_d["cards"] if (c.get("tok") or {}).get("pass") == 2]
    return p1, p2


def pair_up(session_d: dict) -> dict:
    """Pairs scan N of pass 1 with scan N of pass 2 (or the reverse order). -> {"pairs": [...], "pass1", "pass2", "mismatch"}"""
    p1, p2 = sides(session_d)
    order = session_d.get("pass2Order", "same")
    p2o = p2[::-1] if order == "reversed" else p2
    over = session_d.get("tokenOverrides") or {}
    pairs = []
    for i in range(max(len(p1), len(p2o))):
        ca = p1[i] if i < len(p1) else None
        cb = p2o[i] if i < len(p2o) else None
        ov = over.get(str(i + 1))
        if ca is None or cb is None:
            only = ca or cb
            pairs.append({"pos": i + 1, "scans": [ca["n"] if ca else None, cb["n"] if cb else None], "mode": None,
                          "status": "check", "reason": "no scan on the other side (the passes have different counts)",
                          "cardId": None, "alts": [], "override": ov, "kinds": [only["tok"]["kind"]]})
            continue
        r = resolve_pair(ca["tok"], cb["tok"], ov)
        r.update(pos=i + 1, scans=[ca["n"], cb["n"]], override=ov, kinds=[ca["tok"]["kind"], cb["tok"]["kind"]])
        pairs.append(r)
    return {"pairs": pairs, "pass1": len(p1), "pass2": len(p2), "mismatch": len(p1) != len(p2), "order": order}


def find_card(session_d: dict, pair: dict, lookup=None) -> dict | None:
    """The card JSON for a resolved pair. lookup(id) -> card JSON from the catalog is preferred (it has the front row
    even when only the back face was matched); otherwise the candidates of the pair's scans."""
    cid = pair.get("cardId")
    if not cid:
        return None
    if lookup:
        try:
            got = lookup(cid)
        except Exception:                                                  # noqa: BLE001
            got = None
        if got:
            return got
    for n in pair["scans"]:
        if n is None:
            continue
        for c in session_d["cards"][n - 1].get("tok", {}).get("candidates", []):
            if c["id"] == cid or c["id"] == cid + ":b":
                card = dict(c["card"])
                if c["id"] != cid:                    # the scan matched the back row; report the front card
                    card["id"] = cid
                return card
    return None

