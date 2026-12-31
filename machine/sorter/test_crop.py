"""A crop that is far off is found again by the print. Same case as PhonePictureTests.cs on the PC."""
import os

import cv2
import numpy as np

from engine import vision

DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../tests/CardScanner.Core.Tests/Fixtures/stand")
card = cv2.imread(os.path.join(DIR, "blacksmiths_talent_blb_125_foil.jpg"))
other = cv2.imread(os.path.join(DIR, "shivan_fdn_206.jpg"))
w, h = 1132, 1132 * 88 // 63
photo = np.full((h, w, 3), 215, np.uint8)
at = np.float32([[90, 470], [850, 462], [862, 1520], [84, 1530]])           # the top third is desk mat
ch, cw = card.shape[:2]
m = cv2.getPerspectiveTransform(np.float32([[0, 0], [cw, 0], [cw, ch], [0, ch]]), at)
cv2.warpPerspective(card, m, (w, h), photo, borderMode=cv2.BORDER_TRANSPARENT)
x, y = w * .08 / 1.16, h * .08 / 1.16
corners = np.float32([[x, y], [w - 1 - x, y], [w - 1 - x, h - 1 - y], [x, h - 1 - y]])
found = vision.crop_refine(photo, corners, card, False)
assert found is not None and np.linalg.norm(found - at, axis=1).max() < 12, found
assert vision.crop_refine(photo, corners, other, False) is None              # another card: the crop stays
assert vision.crop_find(photo, corners, card, True) is None                  # the wrong way up
assert np.linalg.norm(vision.crop_refine(photo, vision.whole_photo(photo), card, False) - at, axis=1).max() < 12      # no outline was found
crooked = at + np.float32([[60, 90], [-20, 60], [40, -70], [90, -100]])
assert np.linalg.norm(vision.crop_refine(photo, crooked, card, False) - at, axis=1).max() < 12
print("crop: all good")
