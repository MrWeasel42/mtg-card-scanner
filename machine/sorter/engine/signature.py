"""Signature hint: does the photo show pen marks that the clean print doesn't have?

The straightened photo is lined up with the catalog picture of the same printing and both are brought to the same light.
Whatever is clearly darker, lighter or a different color than anything the print has nearby is a candidate; glare, foil
shine, frame lines, fingers and the card's edge are sorted out by shape, and what's left is scored by how much it looks
like one hand-written mark. It's a hint ("looks signed?"), never an answer: the person confirms it.

Same as SignatureHint.cs in the Windows app: change both together. Tried on 13 signed cards (all found) and 176 of
Eric's normal photos (1 false alarm, a blown-out glare spot). Thin or small ink over dark art is often missed."""
from __future__ import annotations

import cv2
import numpy as np

W, H = 488, 680
LOOKS_SIGNED = 55.0                 # normal cards: nearly all below 40; signed cards: 85 and up
NOT_JUDGED = {"judged": False, "signed": False, "score": None, "box": None}
MIN_MATCHES = 50                    # fewer matching spots: not lined up well enough to compare


def _k(n: int):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def _align(card, ref):
    """The card laid exactly over the clean picture: (card, which pixels are real, matching spots)."""
    sift = cv2.SIFT_create(1500)
    whole = np.full((H, W), 255, np.uint8)
    ka, da = sift.detectAndCompute(cv2.cvtColor(card, cv2.COLOR_BGR2GRAY), None)
    kb, db = sift.detectAndCompute(cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY), None)
    if da is None or db is None or len(ka) < 8 or len(kb) < 8:
        return card, whole, 0
    pairs = [p for p in cv2.BFMatcher().knnMatch(da, db, k=2) if len(p) == 2]
    good = [m for m, n in pairs if m.distance < 0.75 * n.distance]
    if len(good) < MIN_MATCHES:
        return card, whole, 0
    m, inliers = cv2.findHomography(np.float32([ka[g.queryIdx].pt for g in good]),
                                    np.float32([kb[g.trainIdx].pt for g in good]), cv2.RANSAC, 3)
    n = 0 if m is None else int(inliers.sum())
    if n < MIN_MATCHES:
        return card, whole, n
    return cv2.warpPerspective(card, m, (W, H)), cv2.warpPerspective(whole, m, (W, H)), n


def _u8(x):
    return np.clip(x, 0, 255).astype(np.uint8)


def _difference(card, ref, valid):
    """(photo in Lab, how far each pixel is outside what the clean print has nearby: 1 = just noticeable)."""
    p = cv2.cvtColor(card, cv2.COLOR_BGR2LAB).astype(np.float32)
    r0 = cv2.cvtColor(ref, cv2.COLOR_BGR2LAB).astype(np.float32)
    v, r = valid > 0, np.empty_like(p)
    q = np.linspace(1, 99, 25)
    for c in range(3):              # the print in the photo's light: overall first, then slowly varying over the card
        r[..., c] = np.interp(r0[..., c], np.percentile(r0[..., c][v], q) + np.arange(25) * 1e-3, np.percentile(p[..., c][v], q))
    d = _u8(p - r + 128)
    d[~v] = 128
    r += cv2.blur(cv2.medianBlur(d, 61), (31, 31)).astype(np.float32) - 128
    near, thin = _k(9), _k(5)       # "nearby" allows for a small misfit; the 5 px steps take thin printed letters out
    pl, rl = p[..., 0], r[..., 0]
    dark = cv2.erode(cv2.morphologyEx(rl, cv2.MORPH_CLOSE, thin), near) - cv2.morphologyEx(pl, cv2.MORPH_CLOSE, thin)
    light = cv2.morphologyEx(pl, cv2.MORPH_OPEN, thin) - cv2.dilate(cv2.morphologyEx(rl, cv2.MORPH_OPEN, thin), near)
    s = np.maximum(dark / 22, light / 30)
    for c in (1, 2):
        a, b = (cv2.medianBlur(_u8(x[..., c]), 5).astype(np.float32) for x in (p, r))
        s = np.maximum(s, np.maximum(a - cv2.dilate(b, near), cv2.erode(b, near) - a) / 13)
    s = np.maximum(s, 0)
    s[~v] = 0
    return p, s


def _strokes(s, valid):
    """The marks that could be pen strokes."""
    m0, ex, ey = int(W * .045), int(W * .13), int(H * .09)
    hi = (s > 1).astype(np.uint8)
    # thin lines running straight along the card: a frame that's a hair off
    lines = cv2.morphologyEx(hi, cv2.MORPH_OPEN, np.ones((1, 61), np.uint8)) | cv2.morphologyEx(hi, cv2.MORPH_OPEN, np.ones((61, 1), np.uint8))
    hi[(lines > 0) & (cv2.dilate(cv2.morphologyEx(hi, cv2.MORPH_OPEN, _k(15)), _k(5)) == 0)] = 0
    edge = cv2.dilate((valid == 0).astype(np.uint8), _k(15)) > 0
    dist = cv2.distanceTransform(hi, cv2.DIST_L2, 3)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(hi, connectivity=8)
    keep = np.zeros_like(hi)
    for i in range(1, n):
        x, y, w, h, area = (int(t) for t in stats[i])
        if area < 40 or max(w, h) < 14:
            continue
        box = np.s_[y:y + h, x:x + w]
        reg = lab[box] == i
        wide = float(dist[box][reg].max()) * 2
        if wide > 60 or (wide > 14 and area < 1.5 * wide * wide):
            continue                                                            # a patch of light, not a stroke
        if x + w <= ex or x >= W - ex or y + h <= ey or y >= H - ey:
            continue                                                            # all in the card's border
        if (x <= m0 + 3 and x + w < W * .2) or (x + w >= W - m0 - 3 and x > W * .8):
            continue                                                            # a finger holding the card
        if min(w, h) < 14 and max(w, h) > 5 * min(w, h):
            continue                                                            # a straight line
        if np.count_nonzero(edge[box] & reg) > .2 * area:
            continue                                                            # runs along the edge of the photo
        keep[box][reg] = 1
    return keep


def _score(p, s, keep) -> tuple[float, tuple[int, int, int, int] | None]:
    """The mark that looks most like handwriting: (score, its box)."""
    n, lab = cv2.connectedComponents(cv2.dilate(keep, _k(25)))
    best, where = 0.0, None
    for i in range(1, n):
        m = (lab == i) & (keep > 0)
        area = int(m.sum())
        if area < 60:
            continue
        ys, xs = np.nonzero(m)
        w, h = int(np.ptp(xs)) + 1, int(np.ptp(ys)) + 1
        if area < .1 * w * h:
            continue
        ink, strength = p[m], float(np.median(s[m]))
        same = float(np.mean(np.linalg.norm((ink - np.median(ink, axis=0)) * np.float32([.6, 1, 1]), axis=1) < 16))
        if strength >= 2.5:
            same = max(same, .5)                                                # ink in two colors, or with an outline
        score = float(np.sqrt(area)) * min(strength, 2.5) * same * min(1.0, max(w, h) / 140)
        if score > best:
            best, where = score, (int(xs.min()), int(ys.min()), w, h)
    return best, where


def signature_hint_photo(jpeg: bytes, reference_path: str) -> dict:
    """The same from a whole photo. No outline found: the photo is probably cropped to the card already."""
    from engine import detector
    from engine.recognizer import HI_H, HI_W
    photo = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    reference = cv2.imread(reference_path, cv2.IMREAD_COLOR)
    if photo is None or reference is None:
        return dict(NOT_JUDGED)
    det = detector.detect(photo)
    return signature_hint(detector.warp(photo, det.corners, HI_W, HI_H) if det.found else photo, reference)


def signature_hint(card_bgr: np.ndarray, reference_bgr: np.ndarray) -> dict:
    """card: the straightened photo; reference: the catalog picture of the same printing."""
    card, ref = (cv2.resize(x, (W, H), interpolation=cv2.INTER_AREA) for x in (card_bgr, reference_bgr))
    card, valid, matches = _align(card, ref)
    if matches < MIN_MATCHES:
        return dict(NOT_JUDGED)
    m0 = int(W * .045)
    frame = np.zeros((H, W), np.uint8)
    frame[m0:H - m0, m0:W - m0] = 255
    valid = cv2.erode(valid, _k(11)) & frame
    if cv2.countNonZero(valid) < W * H // 4:
        return dict(NOT_JUDGED)
    p, s = _difference(card, ref, valid)
    score, box = _score(p, s, _strokes(s, valid))
    return {"judged": True, "signed": score >= LOOKS_SIGNED, "score": round(score, 1), "box": box}
