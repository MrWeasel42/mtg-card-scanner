"""Small picture checks, copied from src/CardScanner.Core/Vision: border colour, printed marks (foil shooting star,
List symbol), the ★/• collector mark, the close-up detail compare and the crop refine (ECC overlay)."""
from __future__ import annotations

import math
import os

import cv2
import numpy as np

from . import detector

F32 = np.float32


# ------------------------------------------------------------------------------------------------ CardBorder
def _median_u8(a: np.ndarray) -> float:
    if a.size == 0:
        return 0.0
    return float(np.median(a.astype(np.float64)))


def border_measure(card, frm=0.012, to=0.035):
    h, w = card.shape[:2]
    o, i = int(frm * w), int(to * w)
    mask = np.zeros((h, w), np.uint8)
    mask[o:o + h - 2 * o, o:o + w - 2 * o] = 255
    mask[i:i + h - 2 * i, i:i + w - 2 * i] = 0
    hsv = cv2.cvtColor(card, cv2.COLOR_BGR2HSV)
    sel = hsv[mask != 0]
    return _median_u8(sel[:, 2]), _median_u8(sel[:, 1]), _median_u8(sel[:, 0])


def border_classify(card) -> str | None:
    v, s, _ = border_measure(card)
    measured = "black" if v < 70 else "white" if v > 150 and s < 60 else None
    if measured == "white":
        return measured
    v1, s1, _ = border_measure(card, 0.025, 0.04)
    v2, s2, _ = border_measure(card, 0.04, 0.055)
    if v1 > 140 and s1 < 60 and v2 > 150 and s2 < 60:
        return "white"
    return measured


def border_sides(card) -> str | None:
    """For the order of the other printings only: border_classify, or else the color three of the four sides agree on (one side cut off)."""
    sure = border_classify(card)
    if sure is not None:
        return sure
    h, w = card.shape[:2]
    a, b, m = int(0.012 * w), int(0.035 * w), int(0.06 * w)
    white = black = 0
    for part in (card[a:b, m:w - m], card[h - b:h - a, m:w - m], card[m:h - m, a:b], card[m:h - m, w - b:w - a]):
        _, s, v = np.median(cv2.cvtColor(part, cv2.COLOR_BGR2HSV).reshape(-1, 3), axis=0)
        if v > 150 and s < 90:
            white += 1
        elif v < 70:
            black += 1
    return "white" if white >= 3 else "black" if black >= 3 else None


def border_rules_out(seen, printed) -> bool:
    return printed in ("black", "gold") if seen == "white" else printed == "white" if seen == "black" else False


# ------------------------------------------------------------------------------------------------ PrintedMark
class PrintedMark:
    """A small printed graphic in one area of a straightened 976 x 1360 card, matched on a top-hat filter."""

    def __init__(self, png_path, area, kernel, *scales):
        self.area, self.kernel, self.scales = area, kernel, scales
        t = cv2.imread(png_path, cv2.IMREAD_GRAYSCALE)
        if t is None:
            raise FileNotFoundError(png_path)
        self.template = t.astype(F32)

    def score(self, card) -> float:
        h, w = card.shape[:2]
        x, y = int(w * self.area[0]), int(h * self.area[1])
        rw, rh = int(w * self.area[2]), int(h * self.area[3])
        x0, y0 = max(x, 0), max(y, 0)
        x1, y1 = min(x + rw, w), min(y + rh, h)
        region = card[y0:y1, x0:x1]
        gray = cv2.cvtColor(region, cv2.COLOR_BGR2GRAY)
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (self.kernel, self.kernel))
        top = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, k).astype(F32)
        best = -1.0
        for sc in self.scales:
            t = cv2.resize(self.template, None, fx=sc, fy=sc)
            if t.shape[0] >= top.shape[0] or t.shape[1] >= top.shape[1]:
                continue
            res = cv2.matchTemplate(top, t, cv2.TM_CCOEFF_NORMED)
            mx = cv2.minMaxLoc(res)[1]
            if not math.isnan(mx):
                best = max(best, mx)
        return best


SHOOTING_FOIL_AT, SHOOTING_NONFOIL_BELOW = 0.58, 0.50
LIST_SEEN_AT, LIST_ABSENT_BELOW = 0.72, 0.68


class Marks:
    def __init__(self, assets_dir):
        self.shooting = PrintedMark(os.path.join(assets_dir, "shooting_star.png"), (0, 0.80, 0.45, 0.17), 25, 0.85, 0.95, 1.05, 1.15)
        self.list = PrintedMark(os.path.join(assets_dir, "list_symbol.png"), (0, 0.88, 0.14, 0.12), 31, 0.8, 0.9, 1.0, 1.1, 1.25)
        self.promo = PromoStamp(os.path.join(assets_dir, "promo_stamp.png"))


# Newer foils in the old frame: a bigger star across the bottom edge of the text box, of which the lower half shows (ShootingStar.NewerScore).
SHOOTING_NEWER_FOIL_AT = 0.72


def _draw_lower_star():
    size, up = 160, 4
    c = size * up // 2
    big = np.zeros((size * up, size * up), np.uint8)
    for angle, length in ((0, 60), (45, 38), (90, 58), (135, 38), (180, 60)):
        a = math.radians(angle)
        dx, dy, l, w = math.cos(a), math.sin(a), length * up, 4 * up
        cv2.fillConvexPoly(big, np.array([[int(c + dx * l), int(c + dy * l)], [int(c - dy * w), int(c + dx * w)], [int(c + dy * w), int(c - dx * w)]], np.int32), 255)
    soft = cv2.GaussianBlur(cv2.resize(big, (size, size), interpolation=cv2.INTER_AREA), (0, 0), 1.3)
    return soft[size // 2 + 6:size // 2 + 62, size // 2 - 36:size // 2 + 36].astype(np.float32)


_LOWER_STAR = _draw_lower_star()


def newer_star_score(card) -> float:
    """card: straightened, 976x1360."""
    gray, best, slack = cv2.cvtColor(card, cv2.COLOR_BGR2GRAY), -1.0, 14
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21))
    for scale in (.9, 1, 1.1):
        t = cv2.resize(_LOWER_STAR, None, fx=scale, fy=scale)
        x, y = int(215 - 36 * scale) - slack, int(1214 + 6 * scale) - slack
        part = gray[y:y + t.shape[0] + 2 * slack, x:x + t.shape[1] + 2 * slack].copy()
        top = cv2.morphologyEx(part, cv2.MORPH_TOPHAT, k).astype(np.float32)
        mx = cv2.minMaxLoc(cv2.matchTemplate(top, t, cv2.TM_CCOEFF_NORMED))[1]
        if not math.isnan(mx):
            best = max(best, mx)
    return best


# ------------------------------------------------------------------------------------------------ Shimmer
SHIMMER_FOIL_AT = 2.0


def _covered(card, clean, w, h):
    """Fingers and stickers: the card's print doesn't show there, or it's skin-colored, without detail, and comes in from the side."""
    size = (2 * w, 2 * h)

    def detail(p):
        g = cv2.GaussianBlur(cv2.resize(cv2.cvtColor(p, cv2.COLOR_BGR2GRAY), size, interpolation=cv2.INTER_AREA).astype(np.float32), (0, 0), 1.5)
        return g - cv2.GaussianBlur(g, (0, 0), 8)

    a, b = detail(card), detail(clean)
    va, vb, ab = (cv2.GaussianBlur(q, (0, 0), 12) for q in (a * a, b * b, a * b))
    bad = ((vb > 30) & (ab < .35 * np.sqrt(va * vb + 20))).astype(np.uint8)
    bad = cv2.morphologyEx(bad, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    lab = _lab(card, size, 4)
    hue, chroma = np.degrees(np.arctan2(lab[..., 2], lab[..., 1])), np.hypot(lab[..., 1], lab[..., 2])
    skin = ((chroma > 9) & (hue > -10) & (hue < 75) & (va < 14)).astype(np.uint8)
    skin[:8] = 0
    skin = cv2.morphologyEx(skin, cv2.MORPH_OPEN, np.ones((13, 13), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(skin)
    for i in range(1, n):
        x, y, sw, sh, area = stats[i]
        if area > 1500 and (x + sw >= size[0] - 6 or y + sh >= size[1] - 6):
            bad[labels == i] = 1
    bad = cv2.dilate(bad, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (61, 61)))
    return cv2.resize(bad, (w, h), interpolation=cv2.INTER_NEAREST) > 0


def _lab(bgr, size, blur):
    f = cv2.resize(bgr, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    return cv2.cvtColor(cv2.GaussianBlur(f, (0, 0), blur), cv2.COLOR_BGR2LAB)


def shimmer_score(card, clean) -> float:
    """How far the photo's colors spread in every direction once the light's tint is taken out (Shimmer.cs, change together)."""
    w, h = 244, 340
    if card is None or clean is None:
        return 0.0
    use = np.zeros((h, w), bool)
    use[14:h - 14, 12:w - 12] = True
    use[308:, 100:146] = False
    use &= ~_covered(card, clean, w, h)
    if use.sum() < w * h // 3:
        return 0.0
    la, lb = _lab(card, (w, h), 3), _lab(clean, (w, h), 3)
    ys, xs = np.mgrid[0:h, 0:w]
    px, py = xs / w - .5, ys / h - .5
    li, a, b = (lb[..., 0] / 50 - 1).astype(np.float64), lb[..., 1].astype(np.float64) / 30, lb[..., 2].astype(np.float64) / 30
    x = np.stack([np.ones_like(px), px, py, li, a, b, li * li, a * a, b * b, a * b, li * a, li * b, px * li, py * li], -1)[use]
    t = la[use][:, 1:].astype(np.float64)
    weight = np.ones(len(x))
    for _ in range(6):
        c = np.linalg.lstsq(x * weight[:, None], t * weight[:, None], rcond=None)[0]
        r = t - x @ c
        e = np.hypot(r[:, 0], r[:, 1])
        weight = 1 / np.sqrt(1 + (e / (1.5 * (np.median(e) + .5))) ** 2)
    left = np.zeros((h, w, 2), np.float32)
    left[use] = r
    wt = np.where(use, 1 / (1 + (lb[..., 1] ** 2 + lb[..., 2] ** 2) / 625), 0).astype(np.float32)
    under = cv2.GaussianBlur(wt, (0, 0), 9) + .05
    q = np.dstack([cv2.GaussianBlur(left[..., i] * wt, (0, 0), 9) / under for i in (0, 1)])[use].astype(np.float64)
    v = wt[use].astype(np.float64)
    q -= np.average(q, axis=0, weights=v)
    cov = (q * v[:, None]).T @ q / v.sum()
    return float(max(0.0, np.linalg.eigvalsh(cov)[0]) ** .5)


# ------------------------------------------------------------------------------------------------ PromoStamp
STAMP_SEEN_AT, STAMP_ABSENT_BELOW, STAMP_SEEN_ANYWHERE_AT, STAMP_ABSENT_ANYWHERE_BELOW = 0.58, 0.40, 0.68, 0.48


def _directions(gray, faint, weighted=False):
    """Each edge's direction (angle doubled, so light on dark and dark on light are the same), faint ones counting less."""
    soft = cv2.GaussianBlur(gray, (0, 0), 1.2)
    gx, gy = cv2.Sobel(soft, cv2.CV_32F, 1, 0), cv2.Sobel(soft, cv2.CV_32F, 0, 1)
    xx, yy = gx * gx, gy * gy
    strength = xx + yy
    div = strength + F32(faint * faint)
    cos, sin = (xx - yy) / div, 2 * gx * gy / div
    if not weighted:
        return cos, sin
    w = np.sqrt(strength)
    w = w / w.max()
    return cos * w, sin * w, w


class PromoStamp:
    """The foil planeswalker symbol stamped on promo pack cards (PromoStamp.cs, with the measurements)."""
    USUAL, RIGHT_SIDE, WHOLE = (765, 555, 140, 195), (765, 250, 140, 860), (280, 60, 625, 1050)

    def __init__(self, png_path):
        t = cv2.imread(png_path, cv2.IMREAD_GRAYSCALE)
        if t is None:
            raise FileNotFoundError(png_path)
        self.templates = [_directions(cv2.resize(t.astype(F32), None, fx=s, fy=s), 0.001, True) for s in (0.94, 1.0, 1.06)]

    def score(self, card, odd_layout=False):
        gray = cv2.cvtColor(card, cv2.COLOR_BGR2GRAY)
        sized = cv2.resize(gray, (976, 1360), interpolation=cv2.INTER_AREA if gray.shape[1] > 976 else cv2.INTER_CUBIC)

        def best(area):
            x, y, w, h = area
            a, b = _directions(sized[y:y + h, x:x + w].astype(F32), 5)
            return max(float((cv2.matchTemplate(a, c, cv2.TM_CCORR) + cv2.matchTemplate(b, d, cv2.TM_CCORR)).max() / weight.sum())
                       for c, d, weight in self.templates)
        return best(self.USUAL), best(self.WHOLE if odd_layout else self.RIGHT_SIDE)

    @staticmethod
    def decide(s, unstamped=None) -> bool | None:
        """unstamped: the same scores on the clean picture of the version without a stamp (PromoStamp.Decide)."""
        usual, anywhere = s
        if unstamped is not None:
            more, more_anywhere = usual - unstamped[0], anywhere - unstamped[1]
            if usual >= STAMP_ABSENT_BELOW and more >= 0.25:
                return True
            if more < 0.12 and more_anywhere < 0.12:
                return False
        if usual >= STAMP_SEEN_AT or anywhere >= STAMP_SEEN_ANYWHERE_AT:
            return True
        return False if usual < STAMP_ABSENT_BELOW and anywhere < STAMP_ABSENT_ANYWHERE_BELOW else None

    def read(self, card, odd_layout=False, unstamped=None) -> bool | None:
        """True = stamped, False = not, None = can't tell. unstamped: the clean picture of the version without one."""
        return self.decide(self.score(card, odd_layout), None if unstamped is None else self.score(unstamped, odd_layout))


# DateStamp.cs, with the measurements: the gold date on prerelease cards.
DATE_SEEN_AT, DATE_LEAD, _DATE_SLACK = 0.60, 0.30, 36


def _date_edges(bgr, faint, area):
    gray = cv2.cvtColor(cv2.resize(bgr, (976, 1360), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(F32)
    soft = cv2.GaussianBlur(gray, (0, 0), 1.6)
    x, y, w, h = area
    part = np.s_[y - _DATE_SLACK:y + h + _DATE_SLACK, x - _DATE_SLACK:x + w + _DATE_SLACK]
    gx, gy = cv2.Sobel(soft, cv2.CV_32F, 1, 0)[part], cv2.Sobel(soft, cv2.CV_32F, 0, 1)[part]
    xx, yy = gx * gx, gy * gy
    div = xx + yy + F32(faint * faint)
    return (xx - yy) / div, 2 * gx * gy / div, np.sqrt(xx + yy)


def date_stamp_score(card, regular, dated, year):
    """(on the photo, on the regular card's clean picture), or None when the two clean pictures don't show a stamp there."""
    area = (90, 630, 104, 94) if year >= 2021 else (480, 680, 404, 58)
    near = cv2.dilate(_date_edges(regular, 5, area)[2], np.ones((11, 11), np.uint8))
    cos, sin, strength = _date_edges(dated, 1, area)
    inner = np.s_[_DATE_SLACK:-_DATE_SLACK, _DATE_SLACK:-_DATE_SLACK]
    weight = np.clip(strength - F32(1.3) * near - 25, 0, 150)[inner]
    total = float(weight.sum())
    if total < (4000 if year >= 2021 else 8000):
        return None
    c, s = (cos[inner] * weight).astype(F32), (sin[inner] * weight).astype(F32)

    def find(picture):
        a, b, _ = _date_edges(picture, 6, area)
        return float((cv2.matchTemplate(a, c, cv2.TM_CCORR) + cv2.matchTemplate(b, s, cv2.TM_CCORR)).max()) / total
    return find(card), find(regular)


def date_stamp_seen(card, regular, dated, year) -> bool:
    if card is None or regular is None or dated is None:
        return False
    s = date_stamp_score(card, regular, dated, year)
    return s is not None and s[0] >= DATE_SEEN_AT and s[0] - s[1] >= DATE_LEAD


def odd_layout(layout) -> bool:
    """Layouts whose picture ends somewhere else on the card."""
    return layout in ("split", "class", "case")


# ------------------------------------------------------------------------------------------------ StarMark (★ / •)
STAR_FOIL_AT, STAR_FOIL_LEAD, STAR_NONFOIL_AT, STAR_NONFOIL_LEAD = 0.88, 0.03, 0.86, 0.04
_SW, _SH = 976, 1360
_AREA = (20, 1250, 400, 110)
_X0, _X1, _Y0, _Y1 = 80, 125, 45, 75


def _star(size):
    n = size + 6
    c, R = n / 2.0, size / 2.0
    r = R * 0.42
    pts = []
    for i in range(10):
        rad = R if i % 2 == 0 else r
        a = i * math.pi / 5
        pts.append([int(round((c + rad * math.sin(a)) * 4)), int(round((c - rad * math.cos(a)) * 4))])
    t = np.zeros((n, n), F32)
    cv2.fillPoly(t, [np.array(pts, np.int32)], 1.0, cv2.LINE_AA, 2)
    return cv2.GaussianBlur(t, (3, 3), 0)


def _dot(size):
    n = size + 8
    t = np.zeros((n, n), F32)
    cv2.circle(t, (n // 2, n // 2), size // 2, 1.0, -1)
    return cv2.GaussianBlur(t, (3, 3), 0)


_STARS = [_star(s) for s in (11, 13, 15, 17, 19)]
_DOTS = [_dot(s) for s in (5, 6, 7, 9)]


def _best(image, template):
    r = cv2.matchTemplate(image, template, cv2.TM_CCOEFF_NORMED)
    th, tw = template.shape
    x0, y0 = max(0, _X0 - tw // 2), max(0, _Y0 - th // 2)
    x1, y1 = min(r.shape[1] - 1, _X1 - tw // 2), min(r.shape[0] - 1, _Y1 - th // 2)
    if x1 < x0 or y1 < y0:
        return 0.0
    return cv2.minMaxLoc(r[y0:y1 + 1, x0:x1 + 1])[1]


def star_mark_score(card_jpeg: bytes):
    img = cv2.imdecode(np.frombuffer(card_jpeg, np.uint8), cv2.IMREAD_GRAYSCALE)
    if img is None or img.size == 0:
        return 0.0, 0.0
    sized = cv2.resize(img, (_SW, _SH), interpolation=cv2.INTER_AREA)
    x, y, w, h = _AREA
    f = sized[y:y + h, x:x + w].astype(F32)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    e = cv2.morphologyEx(f, cv2.MORPH_TOPHAT, k)
    return max(_best(e, t) for t in _STARS), max(_best(e, t) for t in _DOTS)


def star_mark_read(s, maybe_dot=False, maybe_star=False):
    """maybe_dot: the text reader thought it saw a dot, so a small lead of the dot is enough. maybe_star: it read "+", which stands
    unless the picture shows a dot."""
    star, dot = s
    if star >= STAR_FOIL_AT and star - dot >= STAR_FOIL_LEAD:
        return True
    if dot >= STAR_NONFOIL_AT and dot - star >= STAR_NONFOIL_LEAD:
        return False
    if maybe_star:
        return True
    return False if maybe_dot and dot >= STAR_NONFOIL_AT and dot - star >= 0.02 else None


# ------------------------------------------------------------------------------------------------ DetailCompare
DETAIL_REORDER_MARGIN, DETAIL_PIN_MARGIN = 0.03, 0.08
DETAIL_PIN_AT_LEAST, DETAIL_ONLY_ONE_AT = 0.40, 0.70       # (DetailCompare.PinAtLeast, OnlyOneAt)
_REGIONS = [((0.78, 0.53, 0.17, 0.09), 0.04), ((0.04, 0.86, 0.76, 0.125), 0.035), ((0.06, 0.62, 0.88, 0.12), 0.035)]


def _prep(bgr):
    sized = cv2.resize(bgr, (_SW, _SH), interpolation=cv2.INTER_AREA)
    g = cv2.cvtColor(sized, cv2.COLOR_BGR2GRAY).astype(F32)
    g = cv2.GaussianBlur(g, (5, 5), 0)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    return cv2.GaussianBlur(cv2.magnitude(gx, gy), (5, 5), 0)


def _region_score(photo, cand, p, margin):
    W, H = _SW, _SH
    px, py, pw, ph = int(p[0] * W), int(p[1] * H), int(p[2] * W), int(p[3] * H)
    sx0, sy0 = max(0, int((p[0] - margin) * W)), max(0, int((p[1] - margin) * H))
    sx1, sy1 = min(W, int((p[0] + p[2] + margin) * W)), min(H, int((p[1] + p[3] + margin) * H))
    patch = cand[py:py + ph, px:px + pw]
    area = photo[sy0:sy1, sx0:sx1]
    mx = cv2.minMaxLoc(cv2.matchTemplate(area, patch, cv2.TM_CCOEFF_NORMED))[1]
    return 0.0 if math.isnan(mx) else mx


def detail_scores(photo_jpeg: bytes, candidates) -> list[tuple[str, float]]:
    """candidates: [(id, image path)] -> [(id, score 0..1)]"""
    out = []
    img = cv2.imdecode(np.frombuffer(photo_jpeg, np.uint8), cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        return out
    photo = _prep(img)
    for cid, path in candidates:
        c = cv2.imread(path, cv2.IMREAD_COLOR)
        if c is None or c.size == 0:
            continue
        cand = _prep(c)
        out.append((cid, sum(_region_score(photo, cand, r, m) for r, m in _REGIONS) / len(_REGIONS)))
    return out


# ------------------------------------------------------------------------------------------------ CropRefine
_WD, _HD = 244, 340
_MAX_MOVE, _POLISH_MOVE, _BIG_MOVE, _BIG_MOVE_MIN_FIT = 0.15, 0.05, 0.08, 0.5
_GOOD_FIT, _BETTER_BY = 0.80, 0.03         # (measured: CropRefine.cs)


def _gray(bgr):
    g = cv2.GaussianBlur(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    return g.astype(F32)


def _pass(photo, corners, ref_gray, max_move):
    card = detector.warp(photo, corners, _WD, _HD)
    a = _gray(card)
    w0 = np.eye(3, dtype=F32)
    try:
        fit, wm = cv2.findTransformECC(ref_gray, a, w0, cv2.MOTION_HOMOGRAPHY,
                                       (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-5), None, 5)
    except cv2.error:
        return None
    frame = np.array([[0, 0], [_WD - 1, 0], [_WD - 1, _HD - 1], [0, _HD - 1]], F32)
    in_card = cv2.perspectiveTransform(frame.reshape(-1, 1, 2), wm).reshape(-1, 2)
    move = float(np.max(np.abs(in_card - frame))) / _WD
    if move > max_move or (move > _BIG_MOVE and fit < _BIG_MOVE_MIN_FIT):
        return None
    to_photo = cv2.getPerspectiveTransform(frame, np.asarray(corners, F32))
    return cv2.perspectiveTransform(in_card.reshape(-1, 1, 2).astype(F32), to_photo).reshape(-1, 2)


def crop_find(photo, corners, reference, upside_down):
    """The crop is too far off to be nudged into place: find the print anywhere in the photo by its details. Only when many
    of them, spread over the card, agree on one place that has a card's shape. (CropRefine.Find)"""
    w, h, side, min_matches = 488, 680, 1600, 80
    ph, pw = photo.shape[:2]
    scale = min(1.0, side / max(pw, ph))
    small = cv2.resize(photo, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    printed = cv2.resize(reference, (w, h), interpolation=cv2.INTER_AREA)
    if upside_down:
        printed = cv2.rotate(printed, cv2.ROTATE_180)
    clahe, sift = cv2.createCLAHE(2, (8, 8)), cv2.SIFT_create(3000)
    ka, da = sift.detectAndCompute(clahe.apply(cv2.cvtColor(printed, cv2.COLOR_BGR2GRAY)), None)
    kb, db = sift.detectAndCompute(clahe.apply(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)), None)
    if len(ka) < min_matches or len(kb) < min_matches:
        return None
    good = [p[0] for p in cv2.BFMatcher(cv2.NORM_L2).knnMatch(da, db, k=2) if len(p) == 2 and p[0].distance < .75 * p[1].distance]
    if len(good) < min_matches:
        return None
    at = np.array([ka[g.queryIdx].pt for g in good], F32)
    m, inliers = cv2.findHomography(at, np.array([kb[g.trainIdx].pt for g in good], F32), cv2.RANSAC, 4)
    if m is None or int(np.count_nonzero(inliers)) < min_matches:
        return None
    on = np.sort(at[inliers.ravel() != 0], axis=0)
    n = len(on)
    # the same art in another frame only agrees on the art, and says nothing about where the card's edges are
    reach = on[int(n * .95)] - on[int(n * .05)]
    if reach[0] < .45 * w or reach[1] < .6 * h:
        return None
    found = cv2.perspectiveTransform(np.array([[[0, 0], [w, 0], [w, h], [0, h]]], F32), m)[0] / scale
    return found.astype(F32) if _is_card(found, np.asarray(corners, F32), pw, ph) else None


def _is_card(c, first, pw, ph) -> bool:
    """A card's shape (seen nearly from above), the same way up as the first crop, and mostly in the photo."""
    if not cv2.isContourConvex(c.astype(F32)):
        return False
    top, right, bottom, left = (float(np.linalg.norm(c[(i + 1) % 4] - c[i])) for i in range(4))
    if min(top, bottom) < .85 * max(top, bottom) or min(left, right) < .85 * max(left, right):
        return False
    if abs((top + bottom) / (left + right) * 88 / 63 - 1) > .12:
        return False
    if float(np.dot(c[1] - c[0], first[1] - first[0])) <= 0:
        return False
    edge = .12 * (left + right) / 2
    return bool((c > -edge).all() and (c[:, 0] < pw + edge).all() and (c[:, 1] < ph + edge).all())


def crop_refine(photo, corners, reference, upside_down):
    if corners is None or len(corners) != 4:
        return None
    ref_small = cv2.resize(reference, (_WD, _HD), interpolation=cv2.INTER_AREA)
    if upside_down:
        ref_small = cv2.rotate(ref_small, cv2.ROTATE_180)
    b = _gray(ref_small)
    first = _pass(photo, corners, b, _MAX_MOVE)
    if first is None:
        first = crop_find(photo, corners, reference, upside_down)
    if first is None:
        return None
    second = _pass(photo, first, b, _POLISH_MOVE)
    nudged = first if second is None else second
    fit = _crop_fit(photo, nudged, b)                  # a crop can settle a little crooked: then look for the whole card
    found = crop_find(photo, corners, reference, upside_down) if fit < _GOOD_FIT else None
    if found is None:
        return nudged
    polished = _pass(photo, found, b, _POLISH_MOVE)
    found = found if polished is None else polished
    return found if _crop_fit(photo, found, b) >= fit + _BETTER_BY else nudged


def whole_photo(photo):
    """To start from when no card outline was found."""
    h, w = photo.shape[:2]
    return np.array([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], F32)


def _crop_fit(photo, corners, ref_gray) -> float:
    """How well the crop matches the clean picture, 1 at best."""
    a = _gray(detector.warp(photo, np.asarray(corners, F32), _WD, _HD))
    return float(cv2.matchTemplate(a, ref_gray, cv2.TM_CCOEFF_NORMED)[0, 0])
