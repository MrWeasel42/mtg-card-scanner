"""The second look at the small print once the card is lined up. Same cases as SecondLookTests.cs on the PC."""
import cv2
import numpy as np

from types import SimpleNamespace as NS

from engine import promo, vision
from engine.catalog import CardInfo
from engine.collector import CollectorLine
from engine.recognizer import second_look, second_look_again, second_look_by_stamp


def card(set_code, number, name=True, picture=0.8, promo=""):
    return NS(card=NS(id=f"{set_code}-{number}", name="Garenbrig Paladin", set_code=set_code, collector_number=number, promo_types=promo),
              name_matched=name, image_similarity=picture)


def result(cands, pin=None, flag=None, doubt=False):
    return NS(best=cands[0], candidates=cands, pinned=pin is not None, pin_reason=pin, flag_reason=flag, stamp_doubt=doubt, collector=CollectorLine())


def look(cands, read, pin=None, flag=None, list_score=0.4, stamp=None):
    return second_look(result(cands, pin, flag), CollectorLine.parse(read), list_score, stamp)


LINE = "157/269 C ELD·EN"
eld = card("eld", "157")
got = look([card("m20", "174"), eld], LINE)
assert got.card.id == "eld-157" and got.reason == "name + set + number agree (second look)" and got.collector.foil is False
assert look([eld], "158/269 C ELD·EN") is None and look([eld], "157/269 C") is None
assert look([eld], LINE, pin="name + set + number agree") is None
assert look([eld], LINE, flag="Not from the locked sets: the set code reads ELD.") is None
assert look([eld], LINE, pin="name + number (no set code printed)") is not None
for read, code, foil in (("Draw a card. R0355 FRA+EN ARIIWITA", "fra", None), ("R 0001 EOE+EN CHASE STONE", "eoe", None),    # a small ★ (once a •) is read as "+"
                         ("R 0001 EOE•EN CHASE STONE", "eoe", False), ("Draw a card. R0355 FRAEN ARIEWIYA", "fra", None),
                         ("R 0016 SLC.EN", "slc", None), ("napihen unnlendoturm R0344 ECLEN YASIMAIRRA", "ecl", None)):      # both were foils
    line = CollectorLine.parse(read)
    assert code in line.set_codes and line.foil is foil and line.maybe_star == ("+" in read), read
assert vision.star_mark_read((.857, .957), False, True) is False and vision.star_mark_read((.919, .903), False, True) is True
for star, dot, foil in ((.934, .881, True), (.919, .888, True), (.919, .903, None), (.89, .99, False)):
    assert vision.star_mark_read((star, dot)) is foil
assert CollectorLine.parse("R 0016 SLC.EN").maybe_dot and not CollectorLine.parse("R 0016 SLC•EN").maybe_dot
for star, dot, foil in ((.924, .881, True), (.90, .925, False), (.91, .92, None), (.547, .711, None)):
    assert vision.star_mark_read((star, dot), True) is foil
for seen, clean, stamp in (((.48, .48), (.06, .2), True), ((.52, .52), (.52, .52), False), ((.36, .36), (.35, .35), False), ((.5, .5), None, None)):
    assert vision.PromoStamp.decide(seen, clean) is stamp
assert CardInfo(*[""] * 7, "nonfoil", *[""] * 2, None, None, None, "", extra={"borderColor": "white"}).border_color == "white"      # by_look needs it
side = np.full((1360, 976, 3), (170, 215, 231), np.uint8)        # scan 0512: warm light, left border cut off
side[60:-60, :-60] = (40, 60, 200)
side[:, :60] = (40, 60, 200)
assert vision.border_classify(side) is None and vision.border_sides(side) == "white"
assert vision.border_rules_out("white", "black") and not vision.border_rules_out(None, "black") and not vision.border_rules_out("black", "borderless")
both = [eld, card("plst", "ELD-157")]
assert look(both, LINE, list_score=0.68) is None and look(both, LINE, list_score=0.5).card.id == "eld-157"
assert look([card("eld", "157", name=False, picture=0.5)], LINE) is None
assert look([card("eld", "157", name=False)], LINE).reason == "set + number + picture (second look)"
# the promo pack version prints the same line: its stamp has to be known
stamped = card("peld", "157p", promo="promopack,stamped")
assert look([eld, stamped], LINE) is None
assert look([eld, stamped], LINE, stamp=True).card.id == "peld-157p" and look([eld, stamped], LINE, stamp=False).card.id == "eld-157"
assert second_look_by_stamp(result([eld, stamped], doubt=True), True).card.id == "peld-157p"
assert second_look_by_stamp(result([eld, stamped], pin="name + set + number agree"), False) is None
assert second_look_by_stamp(result([eld, stamped]), True) is None
again = result([eld], pin="name + number (no set code printed)")
assert second_look_again(result([card("m20", "174"), eld]), again).reason == "name + number (no set code printed) (second look)"
assert second_look_again(result([card("m20", "174")]), again) is None
assert promo.printed("ptdm", "118p") == ("tdm", "118") and promo.printed("pr23", "3") == ("pr23", "3") and promo.printed("plst", "ELD-157") == ("plst", "ELD-157")
# "Illus." before the artist: an old frame
old = lambda t: CollectorLine.parse(t).old_frame_artist
assert old("Illus.Rob Alexander vu&c2024WizardsoftheCoal") and old("lus. Kaja Foglio") and old("Illus RobAlexander") and not old("R 0118 TDM•EN BILLY CHRISTIAN") and not old("illusion")
# prerelease cards: the gold date on the picture is all that tells them from the regular card
for year, place, text, size in ((2024, (98, 690), "2024", 1.0), (2018, (500, 722), "21-22 April 2018", 1.3)):
    rng = np.random.default_rng(5)
    regular = cv2.GaussianBlur(cv2.resize(rng.integers(20, 160, (34, 25, 3), np.uint8), (976, 1360)), (0, 0), 3)
    dated = cv2.putText(regular.copy(), text, place, cv2.FONT_HERSHEY_SIMPLEX, size, (90, 200, 240), 4, cv2.LINE_AA)
    photo = lambda clean: cv2.convertScaleAbs(cv2.GaussianBlur(np.roll(clean, (12, -20), (0, 1)), (0, 0), 1.6), alpha=0.7, beta=25)
    assert vision.date_stamp_seen(photo(dated), regular, dated, year), vision.date_stamp_score(photo(dated), regular, dated, year)
    assert not vision.date_stamp_seen(photo(regular), regular, dated, year), vision.date_stamp_score(photo(regular), regular, dated, year)
    assert vision.date_stamp_score(photo(dated), regular, regular, year) is None
of = lambda s, n, name="Hell to Pay": NS(set_code=s, collector_number=n, name=name, promo_types="")
regular, dated = of("otj", "126"), of("potj", "126s")
assert promo.dated(regular, [regular, of("potj", "125s"), dated]) is dated
assert promo.dated(dated, [dated]) is None and promo.dated(regular, [of("potj", "126s", "Other")]) is None
# a letter in the four-digit number: what it can be (Cryptic Command SLD #905, Retrofitter Foundry SLC #18)
read = CollectorLine.parse("P 090SSecretLarPromo")
assert {"905", "908"} <= read.numbers and read.guesses == {"905", "908"} and "sld" in read.set_codes
assert "18" in CollectorLine.parse("R001S SLC★EN").numbers and CollectorLine.parse("x").merged(read).guesses == read.guesses
plain = CollectorLine.parse("R 0381 DSK•EN")
assert plain.numbers == {"381"} and not plain.guesses
print("second look: all pass")
