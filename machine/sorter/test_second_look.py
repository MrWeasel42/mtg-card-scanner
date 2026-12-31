"""The second look at the small print once the card is lined up. Same cases as SecondLookTests.cs on the PC."""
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
print("second look: all pass")
