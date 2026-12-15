"""Condition hint (not a grade): looks for white wear along the edges of a dark-bordered card.

A black or dark-bordered card shows wear as light specks and streaks ("whitening") on its outer edge. On the straightened
card picture we take a thin band all round the edge and count pixels much lighter than the border's own color. Light
borders (white-bordered, borderless art) can't be judged this way, so the hint says so instead of guessing. The camera's
resolution decides how small a nick it can see; treat the hint as "worth a look", never as the condition."""
from __future__ import annotations

import cv2
import numpy as np


def wear_hint(card_bgr: np.ndarray) -> dict:
    h, w = card_bgr.shape[:2]
    band = max(2, int(round(min(h, w) * 0.012)))
    gray = cv2.cvtColor(card_bgr, cv2.COLOR_BGR2GRAY)
    edge = np.concatenate([gray[:band].ravel(), gray[-band:].ravel(), gray[:, :band].ravel(), gray[:, -band:].ravel()])
    base = float(np.median(edge))
    if base > 110:
        return {"judged": False, "text": "Light border: wear can't be judged from the photo.", "score": None}
    bright = float(np.mean(edge > base + 70))
    corners = [gray[:band * 3, :band * 3], gray[:band * 3, -band * 3:], gray[-band * 3:, :band * 3], gray[-band * 3:, -band * 3:]]
    corner = float(np.mean([np.mean(c > base + 70) for c in corners]))
    score = round(bright * 100 + corner * 40, 1)
    text = ("Edges look clean." if score < 2 else "Some edge whitening: check for Lightly Played." if score < 6
            else "Visible edge or corner wear: probably Moderately Played or worse.")
    return {"judged": True, "score": score, "edges": round(bright * 100, 1), "corners": round(corner * 100, 1), "text": text,
            "suggest": "Near Mint" if score < 2 else "Lightly Played" if score < 6 else "Moderately Played"}


def wear_hint_jpeg(jpeg: bytes) -> dict:
    from engine import detector
    from engine.recognizer import HI_H, HI_W, _resize
    img = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return {"judged": False, "text": "Couldn't open the photo.", "score": None}
    det = detector.detect(img)
    if not det.found:
        return {"judged": False, "text": "Couldn't find the card's edges in the photo.", "score": None}
    return wear_hint(detector.warp(img, det.corners, HI_W, HI_H))
