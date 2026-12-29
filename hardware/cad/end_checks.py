"""Fit checks for the end module: the drive shaft's two places (3 bins / 10 bins), the end cap's card-stop ribs, and what
the start sliders can tension. Called from fitcheck.py; also runs on its own, fast:  python end_checks.py"""
import math
from sorter import *

PRINT_SHORT = 0.003      # allowance: how much shorter than drawn the row of PETG parts may come out (not measured yet)
BELT_TOL = 2.0           # allowance on the 3000 mm belts, either way
PRETENSION = 1.5         # belt stretch at working tension


def run(P, check, pr):
    out = []
    def plain(label, gap, need, ok, note=""):
        out.append(dict(label=label, overlap=0, gap=round(gap, 2), need=need, ok=bool(ok), note=note))
    walls = pr("end_side_back", "end_side_front")
    for u, nm in zip(SHAFT_U, ("inner, 3 bins", "outer, 10 bins")):
        x = END_X0 + u
        so = motor_standoff().translate((x, TRACK_SO_Y, PUL_Z))
        check(f"Track-motor standoff ({nm}) vs end wall (stands on it), end cap", so, pr("end_side_back", "end_cap"), 0.0)
        check(f"Drive shaft ({nm}) vs the end cap's card-stop ribs", cyl_y(x, PUL_Z, 2.5, -60, 60), pr("end_cap"), 1.5)
        for sg in (-1, 1):
            w = "back" if sg > 0 else "front"
            check(f"Drive pulley + hub ({nm}, {w}) vs end walls, end cap", cyl_y(x, PUL_Z, 12.0, *sorted((sg * 35.8, sg * 48.2))).union(
                  cyl_y(x, PUL_Z, 8.0, *sorted((sg * 28.5, sg * 35.8)))), pr("end_side_back", "end_side_front", "end_cap"), 0.3)
            r = cyl_y(x, PUL_Z, 17.7, *sorted((sg * FIN_REACH_Y, sg * FIN_OUT_Y))).union(cyl_y(x, PUL_Z, 14.0, *sorted((sg * FIN_OUT_Y, sg * 43.75))))
            check(f"Fins round the drive pulley ({nm}, {w}) vs end walls, end cap", r, pr("end_side_back", "end_side_front", "end_cap"), 0.2)
            run_ = box(x - 60, x, *sorted((sg * FIN_REACH_Y, sg * FIN_OUT_Y)), PATH - 0.7, PATH + 7)
            check(f"Fins on the bottom run ({nm}, {w}) vs the card-stop ribs", run_, pr("end_cap"), 1.0)
    plain("Plastic between the two bearing seats", SHAFT_U[1] - SHAFT_U[0] - 16.3, 4.0, SHAFT_U[1] - SHAFT_U[0] - 16.3 >= 4)
    d = (SHAFT_U[1] - 15.5) - (SHAFT_U[0] + 15.5) - M3_INSERT
    plain("Plastic between the two sets of motor inserts", d, 2.0, d >= 2.0)
    check("Card-stop ribs vs end bin, end ramp, last tie bar", pr("end_cap"), pr(f"bin_{BINS - 1}", "end_ramp", f"tie_bar_{BINS - 1}"), 1.0)
    plain("A card that hits the stop is still over the bin (its middle, mm inside the bin's far wall)", 110.75 - (CARD_STOP_U - 44.0), 10.0, 110.75 - (CARD_STOP_U - 44.0) >= 10)
    for nm in ("back", "front"):
        k = P[f"end_side_{nm}"].translate((-END_X0, 0, 0)); bb = k.val().BoundingBox()
        dims = sorted((bb.xlen, bb.ylen, bb.zlen))
        plain(f"End wall ({nm}) fits the Neptune 4 Pro with its brim", 225 - 16 - bb.xlen, 0.0, bb.xlen <= 209 and bb.zlen <= 265, f"{dims[2]:.0f} x {dims[1]:.0f} x {dims[0]:.0f} mm")
        plain(f"End wall ({nm}) is one solid", k.solids().size(), 1, k.solids().size() == 1)
    plain("End cap is one solid", P["end_cap"].solids().size(), 1, P["end_cap"].solids().size() == 1)
    # spare joint plates: between bin module BINS-1 and the end module moved t out
    xj = END_X0
    for t in JOINT_PLUS:
        for sg in (-1, 1):
            q = joint_plate_plus(t)
            q = (q if sg > 0 else q.rotate((0, 0, 0), (1, 0, 0), 180)).translate((xj, sg * WALL_OUT, JOINT_Z)); w = "back" if sg > 0 else "front"
            check(f"Spare joint plate +{t:.0f} mm ({w}) vs both modules", q, pr(f"bin_side_{w}_{BINS - 2}").union(P[f"end_side_{w}"].translate((t, 0, 0))), 0.0)
            belt = box(xj - 9, xj + 15, *sorted((sg * FIN_REACH_Y, sg * BELT_Y1)), PATH - 0.7, WALL_TOP)
            check(f"Spare joint plate +{t:.0f} mm ({w}) vs belts, fins", q, belt, 1.0)
            check(f"Spare joint plate +{t:.0f} mm ({w}) vs back panel, tie bar", q, pr(f"back_panel_{BINS - 2}").union(P[f"tie_bar_{BINS - 1}"].translate((t, 0, 0))), 0.0)
    # tension
    lo, hi = loop_length(-SLIDER_TRAVEL), loop_length(SLIDER_TRAVEL)
    if not LONG_BELT:
        plain(f"Belt loop ({BINS} bins) = belt length {BELT_LEN:.0f} mm", loop_length(), BELT_LEN, abs(loop_length() - BELT_LEN) < 0.01)
        return out
    plain(f"Belt lengths the start sliders tension: {lo:.0f}-{hi:.0f} mm (belt {BELT_LEN:.0f}, parts true to size): slack left to put the belts on", BELT_LEN - lo, 2.0, BELT_LEN - lo >= 2.0)
    short = PRINT_SHORT * (DRIVE_X - FIN_START_X)
    need = 2 * short + PRETENSION
    plain(f"Belt the sliders take up vs parts {100 * PRINT_SHORT:.1f} % short ({short:.1f} mm)", hi - BELT_LEN, round(need, 1), hi - BELT_LEN >= need)
    have = loop_length(SLIDER_TRAVEL, max(JOINT_PLUS)) - BELT_LEN
    plain("... with the +4 mm spare joint plates, belts 2 mm long as well", have, round(need + BELT_TOL, 1), have >= need + BELT_TOL)
    return out


if __name__ == "__main__":
    import os, re
    # fitcheck's own check(), without the rest of the machine
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fitcheck.py")).read()
    k = BINS - 2; x0 = END_X0 - PITCH
    P = {"end_side_back": end_side(1).translate((END_X0, 0, 0)), "end_side_front": end_side(-1).translate((END_X0, 0, 0)),
         "end_cap": end_cap().translate((END_X0 + END_L, 0, 0)), "end_ramp": end_ramp().translate((END_X0, 0, 0)),
         f"bin_{BINS - 1}": bin_box().translate((BIN_X[-1] + BIN_DX, BIN_Y, 0.0)), f"tie_bar_{BINS - 1}": tie_bar().translate((END_X0, 0, 0)),
         f"back_panel_{k}": back_panel().translate((x0, 0, 0))}
    for sg, w in ((1, "back"), (-1, "front")):
        P[f"bin_side_{w}_{k}"] = bin_module_side(sg).translate((x0, 0, 0))
    exec(src[src.index("class Group:"):src.index("Y_BACK = ")])
    checks += run(P, check, pr)
    for c in checks:
        print(("PASS " if c["ok"] else "FAIL ") + f"{c['label']:100s} overlap {c['overlap']:>8} gap {c['gap']:>7} need {c['need']}")
    print(f"shaft X {DRIVE_X:.1f}, end module {END_L:.1f}, machine {LENGTH:.1f} mm ({LENGTH / 25.4:.1f} in)")
    print(len(checks), "checks,", sum(not c["ok"] for c in checks), "fail")
