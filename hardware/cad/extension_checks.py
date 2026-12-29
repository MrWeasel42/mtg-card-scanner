"""Fit checks for the 9-bin end extension (3000 mm belts, straight loop). Called from fitcheck.py; also runs on its own:
    python extension_checks.py"""
import math
from sorter import *

PRINT_SHORT = 0.003      # allowance: how much shorter than drawn the row of PETG parts may come out (not measured yet)
BELT_TOL = 2.0           # allowance on the 3000 mm belts, either way
PRETENSION = 1.5         # belt stretch at working tension


def run(P, check):
    out = []
    def plain(label, gap, need, ok, note=""):
        out.append(dict(label=label, overlap=0, gap=round(gap, 2), need=need, ok=bool(ok), note=note))
    ext = {sg: P[f"extension_side_{nm}"] for sg, nm in ((-1, "front"), (1, "back"))}
    walls = ext[1].union(ext[-1])
    endw = P["end_side_back"].union(P["end_side_front"])
    check("Extension walls vs end module walls (butt joint)", walls, endw, 0.0)
    check("Extension walls vs end cap (butt joint)", walls, P["end_cap"], 0.0)
    check("Card stop vs end bin, end ramp", P["card_stop"], P[f"bin_{BINS - 1}"].union(P["end_ramp"]), 1.0)
    check("Card stop vs extension walls (sits on the wall tops)", P["card_stop"], walls, 0.0)
    for sg, nm in ((-1, "front"), (1, "back")):
        fins = box(EX_X0 - 5, EX_X0 + 15, *sorted((sg * FIN_REACH_Y, sg * 43.75)), PATH - 0.7, WALL_TOP - 0.5)
        check(f"Fins on both runs ({nm}) vs the card stop", fins, P["card_stop"], 0.4)
        for t, L in EX_SCREW.items():              # joint screws, head bearing on 4 mm of wall (+ shims)
            for (yc, zc) in END_CAP_PTS:
                head = cyl_x(sg * yc, zc, 2.75, EX_X0 + 4.0 + 0.02, EX_X0 + 7.0)
                check(f"Joint screw M3 x {L} head ({nm}, Z {zc:.0f}) vs its pocket", head, ext[sg], 0.0)
                drive_in = cyl_x(sg * yc, zc, 2.75, EX_X0 + 4.0 + 0.02, EX_X0 + 4.0 + L + 3.0)
                check(f"Joint screw M3 x {L} ({nm}, Z {zc:.0f}) goes into the pocket straight", drive_in, ext[sg], 0.0)
    for t, L in EX_SCREW.items():
        eng = L - 4.0 - t
        plain(f"Joint screw M3 x {L} with {t} mm of shims: thread in the insert (hole 6.5 deep)", eng, 4.0, 4.0 <= eng <= 6.3)
    for t in EX_SHIMS:
        sh = extension_shim(t)
        for sg in (-1, 1):
            k = (sh if sg > 0 else sh.mirror("XZ")).translate((EX_X0, 0, 0))
            w = ext[sg].translate((t, 0, 0))
            check(f"{t:.0f} mm shim ({'back' if sg > 0 else 'front'}) between the end module and the extension", k, w.union(endw), 0.0)
            belt = box(EX_X0 - 5, EX_X0 + 15, *sorted((sg * BELT_Y0, sg * BELT_Y1)), BELT_BACK_LOW, WALL_TOP)
            belt = belt.union(box(EX_X0 - 5, EX_X0 + 15, *sorted((sg * FIN_OUT_Y, sg * 43.75)), PATH + RAIL_H + 0.5, WALL_TOP))   # fin legs
            belt = belt.union(box(EX_X0 - 5, EX_X0 + 15, *sorted((sg * FIN_REACH_Y, sg * FIN_OUT_Y)), PATH - 0.7, WALL_TOP))      # fingers
            check(f"{t:.0f} mm shim ({'back' if sg > 0 else 'front'}) vs the belt and fins", k, belt, 1.0)
    # --- tension: what the start sliders alone cover, and with shims
    lo, hi = loop_length(-SLIDER_TRAVEL), loop_length(SLIDER_TRAVEL)
    plain(f"Belt lengths the sliders alone can tension, parts true to size: {lo:.0f}-{hi:.0f} mm", hi - BELT_LEN, BELT_TOL + PRETENSION,
          min(BELT_LEN - lo, hi - BELT_LEN) >= BELT_TOL + PRETENSION)
    short = PRINT_SHORT * (DRIVE_X - FIN_START_X)
    need = 2 * short + BELT_TOL + PRETENSION
    have = loop_length(SLIDER_TRAVEL, sum(EX_SHIMS)) - BELT_LEN
    plain(f"Belt slack the sliders + both shims take up, vs parts {100 * PRINT_SHORT:.1f} % short ({short:.1f} mm) + a long belt", have, round(need, 1), have >= need,
          f"sliders alone take {hi - BELT_LEN:.0f} mm")
    steps = sorted({0.0, *EX_SHIMS, sum(EX_SHIMS)})
    plain("Biggest step between shim settings vs the sliders' whole travel (no dead spots)", 2 * SLIDER_TRAVEL, max(b - a for a, b in zip(steps, steps[1:])),
          2 * SLIDER_TRAVEL >= max(b - a for a, b in zip(steps, steps[1:])))
    # the foot slots (+-4 mm) and the T-nuts slide, so the extension's feet follow the shims
    so = motor_standoff().translate((DRIVE_X, TRACK_SO_Y, PUL_Z))
    check("Track-motor standoff vs extension wall (stands on it)", so, ext[1], 0.0)
    for nm in ("front", "back"):
        bb = P[f"extension_side_{nm}"].val().BoundingBox()
        plain(f"Extension wall ({nm}) fits the Neptune 4 Pro upright (225 x 225 x 265)", 265 - bb.zlen, 0.0,
              bb.zlen <= 265 and bb.xlen <= 225 - 16 and bb.ylen <= 225 - 16, f"{bb.xlen:.0f} x {bb.ylen:.0f} x {bb.zlen:.0f} mm + brim")
        plain(f"Extension wall ({nm}) is one solid", P[f"extension_side_{nm}"].solids().size(), 1, P[f"extension_side_{nm}"].solids().size() == 1)
    return out


if __name__ == "__main__":
    P = {"end_side_back": end_side(1).translate((END_X0, 0, 0)), "end_side_front": end_side(-1).translate((END_X0, 0, 0)),
         "extension_side_back": extension_side(1).translate((EX_X0, 0, 0)), "extension_side_front": extension_side(-1).translate((EX_X0, 0, 0)),
         "card_stop": card_stop().translate((EX_X0, 0, 0)), "end_cap": end_cap().translate((EX_X0 + EX_L, 0, 0)),
         "end_ramp": end_ramp().translate((END_X0, 0, 0)), f"bin_{BINS - 1}": bin_box().translate((BIN_X[-1] + BIN_DX, BIN_Y, 0.0))}
    res = []
    def check(label, part, against, min_gap, note=""):
        a, b = part.val(), against.val()
        ov = a.intersect(b).Volume()
        gap = 0.0 if ov > 0.01 else a.distance(b)
        res.append(dict(label=label, overlap=round(ov, 2), gap=round(gap, 2), need=min_gap, ok=ov <= 0.01 and gap + 1e-6 >= min_gap, note=note))
    res += run(P, check)
    for c in res:
        print(("PASS " if c["ok"] else "FAIL ") + f"{c['label']:90s} overlap {c['overlap']:>8} gap {c['gap']:>7} need {c['need']}")
    print(f"shaft {DRIVE_X:.1f}, module {EX_L:.1f}, machine {LENGTH:.1f}")
    print(len(res), "checks,", sum(not c["ok"] for c in res), "fail")
