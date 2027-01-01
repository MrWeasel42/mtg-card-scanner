"""The signature hint. Same made-up card and cases as SignatureHintTests.cs on the PC."""
import cv2
import numpy as np

from engine.signature import signature_hint


def made_up_card():
    """A print with enough detail to line up: boxes and dots in fixed made-up places."""
    img, seed = np.full((1040, 745, 3), (150, 170, 190), np.uint8), 7

    def rnd(n):
        nonlocal seed
        seed = (seed * 1103515245 + 12345) % 2147483648
        return seed // 65536 % n
    for i in range(420):
        x, y, w, h = 40 + rnd(620), 90 + rnd(480), 6 + rnd(50), 6 + rnd(50)
        color = (60 + rnd(150), 60 + rnd(150), 60 + rnd(150))
        if i % 2:
            cv2.rectangle(img, (x, y), (x + w, y + h), color, -1)
        else:
            cv2.circle(img, (x, y), w // 2 + 2, color, -1)
    cv2.rectangle(img, (0, 0), (744, 1039), (20, 20, 20), 36)
    return img


def sign(img, color=(25, 20, 20), thick=9):
    pts = np.int32([[180, 800], [240, 690], [270, 850], [330, 700], [360, 840], [430, 720], [450, 830], [560, 740], [600, 790]])
    cv2.polylines(img, [pts], False, color, thick)
    return img


def photo(img):
    """Darker, warmer and turned a little, like a phone photo."""
    m = cv2.getRotationMatrix2D((372, 520), 1.2, 0.985)
    out = cv2.warpAffine(img, m, (745, 1040), borderValue=(20, 20, 20))
    return np.clip(out * np.float32([.72, .8, .88]) + 6, 0, 255).astype(np.uint8)


def test_pen_marks_are_found_and_a_clean_card_isnt():
    ref = made_up_card()
    clean = signature_hint(photo(ref), ref)
    assert clean["judged"] and not clean["signed"] and clean["score"] < 20, clean
    for color in ((25, 20, 20), (200, 60, 30), (245, 245, 245)):
        r = signature_hint(photo(sign(ref.copy(), color)), ref)
        assert r["signed"] and r["score"] > 55, (color, r)
        x, y, w, h = r["box"]
        assert 90 < x < 150 and 430 < y < 480 and 240 < w < 310, r["box"]


def test_black_pen_over_dark_art_counts_as_one_mark():
    """Only the pieces on the lighter parts show (Sphinx of the Final Word, scan 0006)."""
    ref = made_up_card()
    for x in range(150, 640, 110):
        cv2.rectangle(ref, (x, 640), (x + 60, 900), (35, 40, 45), -1)
    assert signature_hint(photo(ref), ref)["score"] < 20
    r = signature_hint(photo(sign(ref.copy(), thick=18)), ref)
    assert r["signed"] and abs(r["score"] - 132.4) < 5, r


def test_soft_shine_isnt_a_signature():
    """Foil shine has the shape and color of ink at times, but it fades in and out."""
    ref = made_up_card()
    shine = cv2.GaussianBlur(sign(np.zeros_like(ref), (255, 255, 255), 20), (0, 0), 9).astype(np.float32) / 255 * .8
    r = signature_hint(photo((ref * (1 - shine) + np.float32([200, 60, 30]) * shine).astype(np.uint8)), ref)
    assert r["judged"] and r["score"] < 20, r


def test_a_finger_isnt_a_signature_and_doesnt_hide_one():
    ref = made_up_card()
    for img, signed in ((ref.copy(), False), (sign(ref.copy()), True)):
        cv2.line(img, (740, 560), (690, 60), (150, 160, 225), 130)
        assert signature_hint(photo(img), ref)["signed"] == signed


def test_no_guess_when_it_cant_be_lined_up():
    ref = made_up_card()
    assert signature_hint(np.full_like(ref, 90), ref) == {"judged": False, "signed": False, "score": None, "box": None}


def test_a_short_scratch_isnt_a_signature():
    ref = made_up_card()
    img = ref.copy()
    cv2.line(img, (300, 800), (345, 770), (240, 240, 240), 6)
    assert not signature_hint(photo(img), ref)["signed"]
