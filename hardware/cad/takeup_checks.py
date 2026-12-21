"""Fit checks for the 9-bin take-up module (3000 mm belts). Called from fitcheck.py; also runs on its own (fast):
    python takeup_checks.py"""
import math
from sorter import *


def run(P, check):
    """check(label, part, against, min_gap, note) appends to the caller's list; returns extra plain checks."""
    out = []
    walls = P["takeup_side_back"].union(P["takeup_side_front"])
    tu_all = walls.union(P["takeup_stop"]).union(P["end_cap"]).union(P["end_side_back"]).union(P["end_side_front"])
    zt0, zt1 = TU_Z - TU_TRAVEL, TU_Z + TU_TRAVEL
    xd = DRIVE_X
    for sg in (-1, 1):
        nm = "back" if sg > 0 else "front"
        y0, y1 = sorted((sg * 35.5, sg * 48.5))
        for zt, where in ((zt0, "lowest"), (zt1, "highest")):
            idl = cyl_y(xd, zt, 12.0, y0, y1)
            check(f"Take-up idler ({nm}, {where} setting) vs take-up walls, card stop, end cap, guide wheels", idl,
                  tu_all.union(P["guide_wheel_back"]).union(P["guide_wheel_front"]), 0.3, "flanges D24 on the 30T idler")
            stub = cyl_y(xd, zt, 2.5, *sorted((sg * 35.5, sg * (WALL_OUT + 3.0))))
            check(f"Take-up stub ({nm}, {where}) vs its wall slot", stub, P[f"takeup_side_{nm}"], 0.2, "5 mm stub in a 5.6 mm slot")
            blk = P[f"takeup_block_{nm}"].translate((0, 0, zt - TU_Z))
            check(f"Take-up block ({nm}, {where}) vs its wall (rides in the guide pocket)", blk, P[f"takeup_side_{nm}"], 0.1)
        gw = P[f"guide_wheel_{nm}"]
        check(f"Guide wheel ({nm}) vs take-up wall (turns in its recess)", gw, P[f"takeup_side_{nm}"], 0.3)
        check(f"Guide wheel ({nm}) vs end module, card stop", gw, P["end_side_back"].union(P["end_side_front"]).union(P["takeup_stop"]), 0.5)
        yh = sorted((sg * 40.75, sg * 44.5))
        head = cyl_y(TU_X0 + GUIDE_U, GUIDE_Z, 4.75, *yh)          # M5 button head + DIN 433 washer, track side
        fins_bridge = box(TU_X0 + GUIDE_U - GUIDE_R, TU_X0 + GUIDE_U + GUIDE_R, *sorted((sg * FIN_OUT_Y, sg * 43.75)),
                          GUIDE_Z - 99, GUIDE_Z + 99).intersect(
            cyl_y(TU_X0 + GUIDE_U, GUIDE_Z, GUIDE_R, -99, 99).cut(cyl_y(TU_X0 + GUIDE_U, GUIDE_Z, GUIDE_R - (BELT_BACK_LOW - PATH - RAIL_H - 0.5), -99, 99)))
        check(f"Guide wheel bolt head ({nm}) vs the fin legs going round the wheel", head, fins_bridge, 1.0, "fins point at the axle there")
        drv = cyl_y(xd, PUL_Z, 12.0, *sorted((sg * 35.5, sg * 48.5)))
        check(f"Drive pulley ({nm}) vs guide wheel", drv, gw, 2.0)
    # the belt + fin-screw heads going round the guide wheel vs the drive pulley right above it
    d = math.dist((TU_X0 + GUIDE_U, GUIDE_Z), (xd, PUL_Z)) - (GUIDE_R + 1.38 + 1.6) - 12.0
    out.append(dict(label="Belt + M2 fin-screw heads round the guide wheel vs the drive pulley's flange", overlap=0, gap=round(d, 2), need=2.0,
                    ok=d >= 2.0, note="teeth side faces out on the guide wheel"))
    d = (PUL_Z - 12.0) - (zt1 + 12.0)
    out.append(dict(label="Take-up idler at its highest vs the drive pulley above it (flange to flange)", overlap=0, gap=round(d, 2), need=10.0,
                    ok=d >= 10.0, note=f"drive at Z {PUL_Z:.1f}, idler {zt0:.1f}-{zt1:.1f} ({zt0 / 25.4:.1f}-{zt1 / 25.4:.1f} in)"))
    lo, hi = loop_length(zt1), loop_length(zt0, slider=3.5)
    out.append(dict(label=f"Belt lengths the take-up can tension: {lo:.0f}-{hi:.0f} mm (belt {BELT_LEN:.0f})", overlap=0, gap=round(min(BELT_LEN - lo, hi - BELT_LEN), 1),
                    need=15.0, ok=BELT_LEN - lo >= 15.0 and hi - BELT_LEN >= 15.0, note="idler +-10 mm, start-idler sliders 0-3.5 mm on top"))
    zb = zt0 - 8.0 - 2.0
    eng_top = 35.0 - 6.0 - (zt1 - 8.0 - zb)
    out.append(dict(label="Tension screw M3 x 35: thread left in the block's insert at the highest setting", overlap=0, gap=round(eng_top, 1), need=4.0,
                    ok=eng_top >= 4.0, note="screw from under the boss, into the insert in the block's underside"))
    check("Take-up walls vs end module walls (butt joint)", walls, P["end_side_back"].union(P["end_side_front"]), 0.0)
    check("Card stop vs end bin, end ramp", P["takeup_stop"], P[f"bin_{BINS - 1}"].union(P["end_ramp"]), 1.0)
    trk_m = __import__("bought").nema17().translate((xd, TRACK_SO_Y + STANDOFF_L, PUL_Z))
    check("Track motor vs take-up blocks", trk_m, P["takeup_block_back"], 2.0)
    so = motor_standoff().translate((xd, TRACK_SO_Y, PUL_Z))
    check("Track-motor standoff vs take-up wall (stands on the pad)", so, P["takeup_side_back"], 0.0)
    nut = cq.Workplane("XZ").polygon(6, 8.0 / math.cos(math.pi / 6)).extrude(-4.7).translate((TU_X0 + GUIDE_U, WALL_OUT + TU_PAD - 5.8, GUIDE_Z))
    check("Guide wheel nyloc (back) vs the track-motor standoff", nut.union(cyl_y(TU_X0 + GUIDE_U, GUIDE_Z, 2.5, WALL_OUT - 1, 43.5 + 16.0)), so, 0.09, "M5 x 16 tip ends level with the pad")
    bb = P["takeup_side_back"].val().BoundingBox()
    out.append(dict(label="Take-up walls fit the Neptune 4 Pro upright (225 x 225 x 265)", overlap=0, gap=round(265 - bb.zlen, 1), need=0.0,
                    ok=bb.zlen <= 265 and bb.xlen <= 225 and bb.ylen <= 225, note=f"{bb.xlen:.0f} x {bb.ylen:.0f} x {bb.zlen:.0f} mm"))
    return out


if __name__ == "__main__":
    import sys, json
    P = {k: v for k, v in placed().items()}
    res = []
    def check(label, part, against, min_gap, note=""):
        a = part.val() if hasattr(part, "val") else part
        b = against.val() if hasattr(against, "val") else against
        try:
            ov = a.intersect(b).Volume()
        except Exception:
            ov = 0.0
        gap = 0.0 if ov > 0.01 else a.distance(b)
        res.append(dict(label=label, overlap=round(ov, 2), gap=round(gap, 2), need=min_gap, ok=ov <= 0.01 and gap + 1e-6 >= min_gap, note=note))
    res += run(P, check)
    for c in res:
        print(("PASS " if c["ok"] else "FAIL ") + f"{c['label']:70s} overlap {c['overlap']:>8} gap {c['gap']:>7} need {c['need']}")
    print(len(res), "checks,", sum(not c["ok"] for c in res), "fail")
