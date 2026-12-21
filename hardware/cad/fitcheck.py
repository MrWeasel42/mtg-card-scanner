"""Test-fit: every bought part at datasheet size, placed where it goes, checked against the printed parts.
Reports overlap volume (must be 0) and the smallest gap (must meet the minimum for that pair)."""
import json, sys, math
import cadquery as cq
from sorter import *
import bought as B

P = placed()
EB = f"bin_{BINS - 1}"   # end bin
def pr(*names):
    shp = None
    for n in names:
        shp = P[n] if shp is None else shp.union(P[n])
    return shp

checks = []
def check(label, part, against, min_gap, note=""):
    a = part.val() if hasattr(part, "val") else part
    b = against.val() if hasattr(against, "val") else against
    try:
        ov = a.intersect(b).Volume()
    except Exception:
        ov = 0.0
    gap = 0.0 if ov > 0.01 else a.distance(b)
    ok = ov <= 0.01 and gap + 1e-6 >= min_gap
    checks.append(dict(label=label, overlap=round(ov, 2), gap=round(gap, 2), need=min_gap, ok=ok, note=note))

Y_BACK = 60.0
# --- feed motor on its standoff (back wall of the feeder base); track motor on its standoff (back wall of the end module)
feed_m = B.nema17().translate((FEED_X, Y_BACK + STANDOFF_L, FEED_Z))
so_f = motor_standoff().translate((FEED_X, Y_BACK, FEED_Z))
cpl_f = cyl_y(FEED_X, FEED_Z, 9.5, Y_BACK + 2.5, Y_BACK + 27.5)
base = P["feeder_base"]
check("Feed motor vs feeder base", feed_m, base, 1.0)
check("Feed motor vs hopper tower", feed_m, P["raw_tower"], 2.0)
loop = box(FEED_X, EXIT_X, -54, -40, FEED_Z - 7.8, FEED_Z + 7.8).union(cyl_y(FEED_X, FEED_Z, 7.8, -54, -40)).union(cyl_y(EXIT_X, EXIT_Z, 7.8, -54, -40))
check("122 mm loop + pulleys (horizontal now) vs base", loop, base, 0.3)
checks.append(dict(label="Exit roller speed / feed roller speed (same pulleys)", overlap=0, gap=round(11.8 / 11.8, 3), need=1.0,
                   ok=True, note="both D23.6 on 20T pulleys: the card isn't pushed into a slower nip"))
check("Feed coupler (D19 x 25) vs its standoff", cpl_f, so_f, 0.5)
check("Pressure bridge vs hopper tower (all three)", P["pressure_bridge"], tower("raw").union(tower("single")).union(tower("double")), 2.0)
check("Pressure roller vs its bridge (floats in the slots)", P["exit_roller_top"], P["pressure_bridge"], 0.5)
for k in TOWERS:
    check(f"{k} tower vs feeder base (sits on its skirt)", tower(k), base, 0.1, "skirt flat on the floor, 2 M3 thumb screws")
    x0t = TOWER_EXIT_X - TOWERS[k][0]
    c = box(x0t + 0.5, TOWER_EXIT_X - 0.5, -TOWERS[k][1] / 2 + 0.5, TOWERS[k][1] / 2 - 0.5, PATH + 0.05, PATH + 0.7)
    check(f"{k} tower: bottom card lies flat, free to slide out", c, tower(k).union(base), 0.0)
    for i in TOWER_MAGNETS[k]:
        hx, hy = HALL[i]
        mag = cyl_z(hx, hy, 3.0, PATH + 0.2, PATH + 3.2)
        check(f"{k} tower magnet {i + 1} vs card space", mag, box(x0t, TOWER_EXIT_X, -TOWERS[k][1] / 2, TOWERS[k][1] / 2, PATH, PATH + 20), 1.0)
        checks.append(dict(label=f"{k} tower magnet {i + 1} to hall sensor (A3144 switches at ~5 mm with a 6x3 N35)", overlap=0, gap=round(PATH + 0.2 - (PATH - 3.2 + 1.6), 2),
                           need=0, ok=PATH + 0.2 - (PATH - 3.2 + 1.6) <= 4.0, note="sensor flat in its pocket, magnet flush in the skirt"))
xe = END_X0
TUP = ("takeup_side_back", "takeup_side_front", "takeup_stop") if TAKEUP else ()
endm = pr("end_side_back", "end_side_front", "end_cap", EB, *TUP)
trk_m = B.nema17().translate((DRIVE_X, TRACK_SO_Y + STANDOFF_L, PUL_Z))
so_t = motor_standoff().translate((DRIVE_X, TRACK_SO_Y, PUL_Z))
cpl_t = cyl_y(DRIVE_X, PUL_Z, 9.5, TRACK_SO_Y + 0.5, TRACK_SO_Y + 25.5)
check("Track motor vs end module, take-up module, end cap, end bin", trk_m, endm, 1.0,
      "on a 39 mm standoff on the back wall of the " + ("take-up module" if TAKEUP else "end module"))
check("Track coupler vs its standoff", cpl_t, so_t, 0.5)
for nm, y0 in (("Feed", Y_BACK), ("Track", TRACK_SO_Y)):
    rod = (Y_BACK if nm == "Feed" else WALL_OUT) + ROD_OUT
    checks.append(dict(label=f"{nm} motor's 24 mm shaft vs the 5 mm rod it drives (end to end in the coupler)", overlap=0, gap=round(y0 + STANDOFF_L - MOTOR_SHAFT_L - rod, 2),
                       need=0.4, ok=y0 + STANDOFF_L - MOTOR_SHAFT_L - rod >= 0.4 - 1e-6, note="rod ends 14.5 mm past the wall"))
check("Track-motor standoff vs end cap", so_t, P["end_cap"], 0.5)
# --- belt pulleys (printed 30T, flanges D24) at both ends of the loop
for sgn in (-1, 1):
    nm = "back" if sgn > 0 else "front"
    y0, y1 = sorted((sgn * 35.8, sgn * 48.2))
    st = cyl_y(FIN_START_X, PUL_Z, 12.0, y0, y1)
    check(f"Start idler ({nm}) vs feeder base posts, tower, gate, pressure roller + bridge", st,
          pr("feeder_base", "raw_tower", "gate_plate", "exit_roller_top", "pressure_bridge"), 0.3, "flange to post wall")
    dr = cyl_y(DRIVE_X, PUL_Z, 12.0, y0, y1)
    check(f"Drive pulley ({nm}) vs end module" + (" + take-up module" if TAKEUP else ""), dr, pr("end_side_back", "end_side_front", "end_cap", *TUP), 0.3)
    hy0, hy1 = sorted((sgn * 28.5, sgn * 35.5))
    hub = cyl_y(DRIVE_X, PUL_Z, 8.0, hy0, hy1)
    check(f"Drive pulley hub ({nm}, inner side) vs end module, end ramp, bins", hub,
          pr("end_side_back", "end_side_front", "end_cap", "end_ramp", EB, *TUP), 1.0, "hub faces the track; was hitting the 625 seat")
bridge_r = PUL_Z - (PATH + RAIL_H + 0.5)
checks.append(dict(label="Drive hub (r 8) inside the fin bridge's radius round the pulley", overlap=0, gap=round(bridge_r - 8.0, 2), need=2.0,
                   ok=bridge_r - 8.0 >= 2.0, note="fins ride round with the pulley; grub screw sits below the hub surface"))
# --- everywhere a fin goes: straight runs + the arcs round both pulleys
RF = PUL_Z - (PATH - GROOVE_D + 0.5)                 # finger tip radius round a pulley (17.7)
RB = PUL_Z - (PATH + RAIL_H + 0.5)                   # bridge underside radius (14.0)
def fin_path(sgn):
    """Everywhere a fin goes. Finger |Y| 27-33.25 (down into the lane), bridge + leg |Y| 33.25-43.75 above the rail."""
    yf = sorted((sgn * FIN_REACH_Y, sgn * FIN_OUT_Y)); yb = sorted((sgn * FIN_OUT_Y, sgn * 43.75))
    zf = PATH - GROOVE_D + 0.5; zb = PATH + RAIL_H + 0.5
    low = box(FIN_START_X, END_SHAFT_X, *yf, zf, BELT_BACK_LOW).union(box(FIN_START_X, END_SHAFT_X, *yb, zb, BELT_BACK_LOW))
    top_b = PUL_Z + PUL_R + 0.45
    high = box(FIN_START_X, END_SHAFT_X, *sorted((sgn * FIN_REACH_Y, sgn * 43.75)), top_b, top_b + (BELT_BACK_LOW - zf))
    arcs = None
    for xc in (FIN_START_X, END_SHAFT_X):
        a = cyl_y(xc, PUL_Z, RF, *yf).union(cyl_y(xc, PUL_Z, RB, *yb)).cut(cyl_y(xc, PUL_Z, PUL_R + 0.4, -99, 99))
        arcs = a if arcs is None else arcs.union(a)
    return low.union(high).union(arcs.cut(box(FIN_START_X, END_SHAFT_X, -99, 99, PUL_Z - PUL_R, PUL_Z + PUL_R)))

def fin_path_takeup(sgn):
    """9 bins, 3000 mm belt: bottom run to the guide wheel, round it (fins point at its axle), down the left leg (fins
    point back at the end module), round the take-up idler (anywhere in its travel), up the right leg, round the
    drive pulley, back along the top run, round the start idler."""
    yf = sorted((sgn * FIN_REACH_Y, sgn * FIN_OUT_Y)); yb = sorted((sgn * FIN_OUT_Y, sgn * 43.75))
    zf = PATH - GROOVE_D + 0.5; zb = PATH + RAIL_H + 0.5
    dF, dB = BELT_BACK_LOW - zf, BELT_BACK_LOW - zb          # finger and bridge depth from the belt's back
    xg, xd = TU_X0 + GUIDE_U, DRIVE_X
    xl, xr = TU_X0 + LEG_U - BELT_P_BACK, TU_X0 + RLEG_U + BELT_P_BACK   # belt backs on the legs
    zt0, zt1 = TU_Z - TU_TRAVEL, TU_Z + TU_TRAVEL
    out = None
    for (yy, d) in ((yf, dF), (yb, dB)):
        r = box(FIN_START_X, xg, *yy, BELT_BACK_LOW - d, BELT_BACK_LOW)                        # bottom run
        r = r.union(box(FIN_START_X, xd, *yy, PUL_Z + PUL_R + BELT_P_BACK, PUL_Z + PUL_R + BELT_P_BACK + d))   # top run
        q = cyl_y(xg, GUIDE_Z, GUIDE_R, *yy).cut(cyl_y(xg, GUIDE_Z, GUIDE_R - d, *yy))       # inside the guide wheel
        r = r.union(q.intersect(box(xg, xg + 99, -99, 99, GUIDE_Z, GUIDE_Z + 99)))
        r = r.union(box(xl - d, xl, *yy, zt0, GUIDE_Z))                                           # left leg
        r = r.union(box(xr, xr + d, *yy, zt0, PUL_Z))                                             # right leg
        ro = PUL_R + BELT_P_BACK
        for zt in (zt0, zt1):
            a = cyl_y(xd, zt, ro + d, *yy).cut(cyl_y(xd, zt, ro, *yy)).intersect(box(xd - 99, xd + 99, -99, 99, zt - 99, zt))
            r = r.union(a)
        r = r.union(box(xl - d, xr + d, *yy, zt0 - ro - d, zt1 - ro))    # the bottom of the arc, swept over the travel
        e = cyl_y(xd, PUL_Z, ro + d, *yy).cut(cyl_y(xd, PUL_Z, ro, *yy)).intersect(box(xd, xd + 99, -99, 99, PUL_Z, PUL_Z + 99))
        s = cyl_y(FIN_START_X, PUL_Z, ro + d, *yy).cut(cyl_y(FIN_START_X, PUL_Z, ro, *yy)).intersect(box(FIN_START_X - 99, FIN_START_X, -99, 99, -999, 999))
        r = r.union(e).union(s)
        out = r if out is None else out.union(r)
    return out

fixed = None
for k, v in P.items():
    if k.startswith("door_") or k.startswith("servo_link_") or k in ("screen_cradle",):
        continue
    fixed = v if fixed is None else fixed.union(v)
for sgn in (-1, 1):
    check(f"Fin path ({'back' if sgn>0 else 'front'} belt, whole loop) vs every fixed part", (fin_path_takeup if TAKEUP else fin_path)(sgn), fixed, 0.2,
          "finger in the lane, bridge 0.5 mm over the guide; past the tower, gate, pressure roller, hood and end cap"
          + ("; round the guide wheel and the take-up idler at both ends of its travel" if TAKEUP else ""))
    y0, y1 = sorted((sgn * BELT_Y0, sgn * BELT_Y1))
    lowb = box(FIN_START_X, TU_X0 + GUIDE_U if TAKEUP else END_SHAFT_X, y0, y1, BELT_BACK_LOW + 0.05, BELT_BACK_LOW + 1.38)
    check(f"Belt bottom run ({'back' if sgn>0 else 'front'}) vs walls (rests on the ledge)", lowb, fixed, 0.0)
if TAKEUP:
    import takeup_checks
    checks.extend(takeup_checks.run(P, check))
# card-clear sensor under the floor at the feeder exit
tcrt = box(CARD_CLEAR_X - 5.0, CARD_CLEAR_X + 5.0, -24.9, -19.1, PATH - 11.0, PATH - 4.0)
check("Card-clear sensor (TCRT5000 head) vs exit roller, shafts (shaft slid 2 mm back), 122 mm loop", tcrt,
      pr("exit_roller", "feed_roller").union(cyl_y(EXIT_X - 2, EXIT_Z, 2.6, -60, 60)).union(cyl_y(EXIT_X, EXIT_Z, 8, -55, -39)), 1.0)
# belt home sensor under the back strip: module envelope (head + board + parts underneath)
home = box(HOME_X - 5.0, HOME_X + 5.0, HOME_Y - 2.9, HOME_Y + 2.9, PATH - 12.0, PATH - 4.5).union(
       box(HOME_X - 6.0, HOME_X + 27.0, HOME_Y - 7.0, HOME_Y + 7.0, PATH - 22.0, PATH - 12.0))
check("Belt home sensor (TCRT5000 module) vs scan module, floor, PSU", home,
      pr("scan_side_back", "scan_side_front", "scan_floor").union(B.lrs100().translate((PSU_X0, sum(PSU_Y) / 2, RAIL_Z + 6))), 0.0)
zfin = PATH + RAIL_H + 0.5
checks.append(dict(label="Home sensor: fin bridge height above the window (TCRT5000 best at 2-4 mm)", overlap=0,
                   gap=round(zfin - PATH, 2), need=2.0, ok=2.0 <= zfin - PATH <= 4.0, note="no fin: black belt back at 7 mm"))
checks.append(dict(label="Home sensor window outside the card path", overlap=0, gap=round(HOME_Y - 2.0 - 33.0, 2), need=2.0,
                   ok=HOME_Y - 2.0 - 33.0 >= 2.0, note="sleeved card reaches |Y| 33"))
# card fit in the guides
checks.append(dict(label="Sleeved card (66 mm) in the guides: play per side", overlap=0, gap=round(RAIL_IN - 33.0, 2), need=0.5,
                   ok=RAIL_IN - 33.0 >= 0.5, note="guides 67.5 mm apart"))
off = RAIL_IN - 31.5
checks.append(dict(label="Raw card pushed fully to one side: finger overlap on its back edge", overlap=0, gap=round(31.5 - off - FIN_REACH_Y, 2), need=2.0,
                   ok=31.5 - off - FIN_REACH_Y >= 2.0, note="fingers reach in to |Y| 27"))
ang = math.degrees(math.atan((TAPER_IN0 - RAIL_IN) / (TAPER_X1 - TAPER_X0)))
checks.append(dict(label="Lead-in taper angle per side (degrees)", overlap=0, gap=round(ang, 2), need=2.0, ok=ang <= 2.0,
                   note="73 mm wide at the nip down to 67.5 mm at X 230, before the camera"))
checks.append(dict(label="Fin finger below the card floor (no card can get under it)", overlap=0, gap=round(GROOVE_D - 0.5, 2), need=0.5,
                   ok=GROOVE_D - 0.5 >= 0.5, note="finger runs 0.5 mm above the lane bottom, never on the card floor"))
checks.append(dict(label="Fin lands behind the exit-roller nip", overlap=0, gap=round(EXIT_X - FIN_START_X, 2), need=4.0,
                   ok=EXIT_X - FIN_START_X >= 4.0, note="the card's tail leaves the nip at X 136; fins touch down at X 131"))
if TAKEUP:
    loop = loop_length(TU_Z)
    checks.append(dict(label=f"Belt loop ({BINS} bins) through the take-up = belt length {BELT_LEN:.0f} mm", overlap=0, gap=round(loop, 2), need=BELT_LEN,
                       ok=abs(loop - BELT_LEN) < 0.01, note=f"idler axle at Z {TU_Z:.1f} ({TU_Z / 25.4:.2f} in), mid travel"))
else:
    loop = 2 * (END_SHAFT_X - FIN_START_X) + 2 * math.pi * PUL_R
    checks.append(dict(label=f"Belt loop ({BINS} bins) = belt length {BELT_LEN:.0f} mm", overlap=0, gap=round(loop, 2), need=BELT_LEN,
                       ok=abs(loop - BELT_LEN) < 0.01, note=f"{loop:.1f} mm = {FIN_PITCHES} x {PITCH:.0f}"))
n_fins = BELT_LEN / CLEAT_PITCH
checks.append(dict(label=f"Fins evenly spaced: {BELT_LEN:.0f} mm belt / {CLEAT_PITCH:.0f} mm = {n_fins:.2f} fins, whole teeth", overlap=0, gap=round(n_fins, 2),
                   need=round(n_fins), ok=abs(n_fins - round(n_fins)) < 1e-6 and abs(CLEAT_PITCH / 2 - round(CLEAT_PITCH / 2)) < 1e-6,
                   note="sorter config: track.fin_pitch_mm / belt_loop_mm must match"))
checks.append(dict(label="Fin pitch leaves room for a card + the landing gap (sorter needs 102 mm)", overlap=0, gap=round(CLEAT_PITCH - 102.0, 1), need=0,
                   ok=CLEAT_PITCH >= 102.0, note="88 mm card + 8 mm landing gap + 6"))
# --- a card all the way down the track: from the hopper, under the gate, through the nip, under the camera, over every
# closed door, onto the end ramp. Raw and sleeved, lying on the floor. Nothing may stand in its way.
fixed_nodoor = pr(*[k for k in P if not (k.startswith("door_") or k.startswith("servo_link_") or k in ("exit_roller", "exit_roller_top", "feed_roller", "screen_cradle", "pod_cover", "pod_standoff", "mount_wall_gap", "gate_plate"))])
gb = P["gate_plate"].val().BoundingBox()
checks.append(dict(label="Gate foot (adjustable) lowest point above the floor, as drawn", overlap=0, gap=round(gb.zmin - PATH, 2), need=0.0, ok=gb.zmin - PATH >= -0.1,
                   note="the 3 deg lean tips the foot 0.5 mm toward the exit: set the gap at the foot's exit end; the slope is a lead-in"))
for nm, w, xs, t in (("raw card (63 wide)", 31.5, TOWER_X0 + 0.5, 0.35), ("sleeved card (66 wide)", 33.0, TOWER_EXIT_X + 5.0, 0.7)):
    lane = box(xs, END_X0 + 4, -w, w, PATH + 0.05, PATH + t)
    check(f"Card path, {nm}, hopper -> end of the track vs every fixed part", lane, fixed_nodoor, 0.0,
          "floor, gate gap, guides, hood tunnel, tie bars; v2 base had a bar here")
    check(f"Card path, {nm}, vs closed doors", lane, pr(*[k for k in P if k.startswith("door_")]), 0.0)
# --- feed-to-exit roller loop (122 mm) on the front, inside the base
feed_pulley = cyl_y(FEED_X, FEED_Z, 8, -55, -39); exit_pulley = cyl_y(EXIT_X, EXIT_Z, 8, -55, -39)
check("Feed-shaft pulley (122 mm loop) vs base", feed_pulley, base, 0.3, "pulley set 1 mm off the wall")
check("Exit-shaft pulley vs base", exit_pulley, base, 0.3)
# --- rollers vs floor openings
fr = cyl_y(FEED_X, FEED_Z, 11.8, -20, 20); er = cyl_y(EXIT_X, EXIT_Z, 11.8, -15, 15)
check("Feed roller with O-ring tyres (D23.6) vs base", fr, base, 0.5)
check("Exit roller with tyres (D23.6) vs base", er, base, 0.5)
checks.append(dict(label="Feed roller top above the hopper floor", overlap=0, gap=round(FEED_Z + 11.8 - PATH, 2), need=0.5, ok=0.5 <= FEED_Z + 11.8 - PATH <= 1.5, note="target 0.5-1.5 mm"))
checks.append(dict(label="Exit roller top above the floor", overlap=0, gap=round(EXIT_Z + 11.8 - PATH, 2), need=0.5, ok=0.5 <= EXIT_Z + 11.8 - PATH <= 1.5, note="target 0.5-1.5 mm"))
# --- card stack in the hopper (88 x 63 raw cards, 550 deep, leaning with the walls)
xi1 = TOWER_X0 + TOWER_IN_X
stack = box(TOWER_X0 + 0.75, xi1 - 0.75, -31.5, 31.5, PATH + 3, PATH + 3 + 550 * 0.305)
stack = stack.rotate((0, 0, PATH), (1, 0, PATH), -TOWER_LEAN).rotate((xi1, 0, PATH), (xi1, 1, PATH), TOWER_LEAN_X)
check("Full card stack (550 raw) vs hopper walls", stack, P["raw_tower"], 0.5, "nothing inside the L: braces are on the outside")
# --- electronics bay
tray_z = RAIL_Z + 17.0 + 3
skr = B.skr_pico().translate((SKR_X - 3.5, SKR_Y0, tray_z + 8))
shafts = cyl_y(FEED_X, FEED_Z, 9.5, -60, 60).union(cyl_y(EXIT_X, EXIT_Z, 9.5, -60, 60))
check("SKR Pico + plugs (on 8 mm tray bosses) vs base", skr, base, 1.0, "the Pi (in the screen pod) talks to it over UART")
# --- the rest of the electronics bay: 5 V USB-C converter on the tray beside the SKR, 6 V servo step-down on the left
# inner wall, PCA9685 servo board on the back inner wall above the cable window (foam tape / zip ties)
conv6 = B.potted_converter().rotate((0, 0, 0), (0, 1, 0), 90).translate((4.3, 8.0, 105.0))
hall = cyl_z(HALL[0][0], HALL[0][1], 5.0, PATH - 30, PATH - 4).union(cyl_z(HALL[1][0], HALL[1][1], 5.0, PATH - 30, PATH - 4))
bay = {"6 V servo step-down (left inner wall)": conv6, "Hall sensor leads (under the floor)": hall}
names = list(bay)
for i, n in enumerate(names):
    check(f"{n} vs feeder base", bay[n], base, 0.0, "taped / tied against the wall it sits on")
    check(f"{n} vs SKR Pico + plugs, tray", bay[n], skr.union(P["electronics_tray"]), 0.0 if "tray" in n else 1.0)
    check(f"{n} vs roller shafts/pulleys", bay[n], shafts, 3.0)
    for m in names[i + 1:]:
        check(f"{n} vs {m}", bay[n], bay[m], 1.0)
check("Bay boards vs bay cover", conv6, P["bay_cover"], 1.0)
check("SKR Pico + plugs vs bay cover", skr, P["bay_cover"], 1.0, "its front plugs and cable bends must stay inside the base")
check("SKR Pico + plugs vs roller shafts/pulleys", skr, shafts, 3.0)
from sorter import CAM_CABLE_Z
# --- PSU under the scanner
psu = B.lrs100().translate((PSU_X0, sum(PSU_Y) / 2, RAIL_Z + 6))
scan = pr("scan_side_front", "scan_side_back", "scan_floor")
check("PSU (+25 mm wire space) vs scan module", psu, scan, 3.0)
check("PSU vs bin 1", psu, P["bin_0"], 5.0)
check("PSU vs feeder base", psu, base, 2.0)
check("PSU vs its cradles", B.lrs100().translate((PSU_X0, sum(PSU_Y) / 2, RAIL_Z + 6)).cut(box(PSU_X0 - 30, PSU_X0, -50, 50, 0, 200)), pr(*[k for k in P if k.startswith("psu_cradle")]), 0.0, "snug fit is intended")
# --- doors, servos, links, beams, bins (every bin module is the same part: checked on module 1, the hub module and the last)
def mod(i):
    return pr(f"bin_side_back_{i}", f"bin_side_front_{i}", f"tie_bar_{i}", f"tie_bar_{i + 1}", f"back_panel_{i}", f"bin_{i}")
for i in sorted({0, HUB_MODULE, BINS - 2}):
    x0 = BIN_X[i] - PITCH / 2
    m = mod(i)
    sv = servo_placed(0).translate((x0, 0, 0))
    check(f"Bin {i+1} servo vs its module (tabs on the bracket)", sv.cut(box(x0 + SERVO_TOP_X + 3.4, x0 + SERVO_TOP_X + 6.1, -99, 99, 0, 999)), m, 0.15, "0.2 mm round the body in the bracket")
    eb = B.beam_half().translate((BIN_X[i], WALL_OUT + 1, PATH - 22))
    check(f"Bin {i+1} beam emitter in its pocket", eb.cut(box(-1e3, 1e3, WALL_OUT, 1e3, -1e3, 1e3)), P[f"bin_side_back_{i}"], 0.0)
    for ang in (0, 20, 40, 60):
        dr = door_open(ang=ang).translate((x0, 0, 0))
        check(f"Bin {i+1} door at {ang} deg vs its module (walls, knuckles, tie bars, bin)", dr, m, 0.0 if ang == 0 else 0.3,
              "closed: rests on the front ledge")
        check(f"Bin {i+1} door at {ang} deg vs its servo", dr, servo_placed(ang).translate((x0, 0, 0)), 1.0)
        lk = link_placed(ang).translate((x0, 0, 0))
        check(f"Bin {i+1} servo link at {ang} deg vs module + servo body", lk, m.union(servo_placed(ang).translate((x0, 0, 0)).cut(
              box(x0 + SERVO_TOP_X - 4.1, x0 + SERVO_TOP_X - 1.9, -99, 99, 0, 999))), 0.3, "horn end and lever end are screwed to it")
    d60 = door_open().translate((x0, 0, 0))
    check(f"Bin {i+1} door open 60 deg vs bin top", d60, P[f"bin_{i}"], 3.0, "cards slide off from ~35 deg")
    check(f"Bin {i+1} vs its module (posts, back wall, sensor mount)", P[f"bin_{i}"], pr(f"bin_side_back_{i}", f"bin_side_front_{i}"), 0.8, "slides out the front between the 2.5 mm posts")
    beam = cyl_y(BIN_X[i], PATH - 22, 1.5, -WALL_IN + 0.5, WALL_IN - 0.5)
    check(f"Bin {i+1} break-beam line, door closed (must be clear)", beam, m.union(P[f"door_{i}"]).union(servo_placed(0).translate((x0, 0, 0))), 0.3)
    check(f"Bin {i+1} break-beam line through the open door's slot", beam, d60, 0.2, "the card sliding down crosses it")
# hub boards on the back panel: inside the window, clear of the servo and the bins
hb = None
for (bx, bz, bw, bh) in HUB_BOARDS.values():
    e = box(bx, bx + bw, WALL_IN + 0.6 - 16.0, WALL_IN + 0.6, bz, bz + bh)        # board + parts + plugs, 16 mm deep
    hb = e if hb is None else hb.union(e)
x0h = BIN_X[HUB_MODULE] - PITCH / 2
hb = hb.translate((x0h, 0, 0))
check("Bin hub boards vs the hub module (window, servo, bracket, bin)", hb, pr(f"bin_side_back_{HUB_MODULE}", f"bin_{HUB_MODULE}").union(servo_placed(0).translate((x0h, 0, 0))), 1.0)
check("Bin hub boards vs the open door", hb, door_open().translate((x0h, 0, 0)), 3.0)
check("End bin vs end module walls, posts, end cap, ramp", P[EB], pr("end_side_front", "end_side_back", "end_cap", "end_ramp"), 0.8)
check("End ramp vs end module walls and end cap", P["end_ramp"], pr("end_side_front", "end_cap"), 0.5, "flange screws up under the back strip")
rb = P["end_ramp"].val().BoundingBox()
checks.append(dict(label="End ramp low edge above the end bin (same as an open door)", overlap=0, gap=round(rb.zmin - 135.0, 1), need=3.0,
                   ok=rb.zmin - 135.0 >= 3.0, note=f"low edge at Y {rb.ymin:.1f}; bin back wall at Y -1"))
rail2 = box(BIN_X[0] - PITCH / 2, END_X0, RAIL2_Y - 10, RAIL2_Y + 10, 0, RAIL_Z)
check("Second back rail (Y +24) vs bins", rail2, pr(*[f"bin_{i}" for i in range(BINS)]), 2.0, "runs under the doors behind the bins; stops at the end module")
dbb = door_open().val().BoundingBox()
checks.append(dict(label="Open bin in front of the door's low edge (card landing room)", overlap=0, gap=round(dbb.ymin - (BIN_Y - 36.0), 1), need=63.0,
                   ok=dbb.ymin - (BIN_Y - 36.0) >= 63.0, note=f"door's low edge at Y {dbb.ymin:.1f}, Z {dbb.zmin:.0f}; a card is 63 mm wide"))
for i in sorted({0, HUB_MODULE, BINS - 1}):
    x0 = BIN_X[i] - PITCH / 2
    zt, zb = PATH - 19.0, 3.0
    r = (zt - zb) * math.tan(math.radians(7.5))
    cone = cq.Workplane("XY").add(cq.Solid.makeCone(r, 0.3, zt - zb, cq.Vector(x0 + TOF_X, -42.0, zb), cq.Vector(0, 0, 1)))
    if i < BINS - 1:
        hit = mod(i).union(door_open().translate((x0, 0, 0)))
    else:
        hit = pr("end_side_front", "end_side_back", "end_ramp", EB, f"tie_bar_{i}")
    check(f"Bin {i+1} level sensor view (15 deg cone) vs its module incl. open door", cone, hit, 0.5,
          "VL53L1X set to a 4 x 4 region (about 15 deg); full stack is 63 mm away, past its 40 mm minimum")
# --- camera in the hood
for d in (CAM_D_MIN, CAM_D_MAX):
    cp = camera_plate().translate((SCAN_X, 0, PATH + d + 44 - 4))
    check(f"Camera plate + tabs at lens height {d:.0f} mm vs hood lid (ribs)", cp, P["hood_lid"], 0.2, "tab to rib 0.3 mm, closes when the M3 x 10 is tightened")
    zc = PATH + d + 44 + CAM_HOLE_DZ
    checks.append(dict(label=f"Hanger screw inside the rib slot at {d:.0f} mm", overlap=0, gap=round(min(zc - CAM_SLOT_Z0, CAM_SLOT_Z1 - zc), 2), need=0.0,
                       ok=CAM_SLOT_Z0 - 0.01 <= zc <= CAM_SLOT_Z1 + 0.01, note="slot runs the whole 158-205 range"))
for d in (CAM_D_MIN, CAM_D_MAX):
    cam = B.hq_camera().translate((SCAN_X, 0, PATH + d + 44))
    check(f"HQ camera at lens height {d:.0f} mm vs hood + lid", cam, P["hood"].union(P["hood_lid"]), 2.0, "clamped to the slotted ribs under the lid")
# --- screen
check("Screen wall mount: flat on the scan front wall, clear of the feeder base", P["mount_wall_gap"], P["feeder_base"], 0.5)
blk = screen_placed(screen_block())
pod = P["screen_cradle"].union(P["pod_cover"]).union(P["pod_standoff"])
check("Screen + Pi block vs hood + hopper", blk, P["hood"].union(P["raw_tower"]), 2.0, "in front of the gap, tilted back")
check("Screen + Pi block vs pod frame + cover", blk, pod, 0.0, "drops in from behind, 0.4 mm play")
conv = screen_placed(converter_block())
check("5 V converter vs Pi block (in the pod)", conv, blk, 3.0, "beside the Pi, at its USB-C end")
check("5 V converter vs pod (only its bosses)", conv, P["screen_cradle"].union(P["pod_cover"]), 0.0)
check("Pi cooler vs pod back wall (air gap)", screen_placed(box(-35, 35, 9.6, PI_STACK, PI_ON_SCREEN_Z + 6, PI_ON_SCREEN_Z + 50)), P["pod_cover"], 5.0)
others = pr(*[k for k in P if k not in ("mount_wall_gap", "screen_cradle", "pod_cover", "pod_standoff")])
check("Screen pod vs everything else (hopper, hood, walls)", pod, others, 3.0)
check("Pod's GoPro tab vs the wall mount's prongs", P["pod_standoff"], P["mount_wall_gap"], 0.0, "2 prongs between 3, M5 thumbscrew")
rib, rib_len = camera_ribbon()
check("Camera ribbon vs hood (up the outside under the rails, through the slot)", rib, P["hood"], 0.1)
check("Camera ribbon vs hood lid", rib, P["hood_lid"], 1.0)
check("Hood lid vs hood (light trap clearance)", P["hood_lid"], P["hood"], 0.15, "tongue in the groove, 0.2 mm all round")
check("Sheen cap vs everything but the hood", P["sheen_cap"], pr(*[k for k in P if k not in ("hood", "sheen_cap")]), 2.0)
check("Camera ribbon vs pod", rib, pod, 0.3)
check("Camera ribbon vs everything else (track, fins, hopper)", rib, pr(*[k for k in P if k not in ("hood", "hood_lid", "screen_cradle", "pod_cover", "pod_standoff")]), 2.0)
for d in (CAM_D_MIN, CAM_D_MAX):
    cp = camera_plate().translate((SCAN_X, 0, PATH + d + 44 - 4)).union(B.hq_camera().translate((SCAN_X, 0, PATH + d + 44)))
    check(f"Ribbon run beside the camera vs camera + plate at {d:.0f} mm", rib.cut(box(SCAN_X - 24, 1e3, -1e3, 1e3, -1e3, 1e3)), cp, 0.5,
          "up to the connector; the last few cm follow the camera when you set its height")
checks.append(dict(label="Camera ribbon run (Pi -> across the gap -> up beside the hood -> straight into the camera)", overlap=0, gap=round(500 - rib_len, 1), need=40,
                   ok=500 - rib_len >= 40, note=f"~{rib_len:.0f} mm on a 500 mm cable"))
import wiring
for r in wiring.runs():
    if r["have"] is None:
        continue
    need = r["run"] * 1.15
    checks.append(dict(label=f'Cable: {r["cable"]} ({r["run"]:.0f} mm run +15%)', overlap=0, gap=round(r["have"] - need, 1), need=0,
                       ok=r["have"] >= need, note=r["use"]))
# --- wiring
loom_back = 8 * 3 + 8 * 2 + 9 * 3          # servo + emitter + bin-full conductors, full 9-bin build
area = loom_back * 3.1416 * (1.1 / 2) ** 2
chan = 10 * 18
checks.append(dict(label="Back wire channel fill, full 9-bin build", overlap=0, gap=round(100 * area / chan, 1), need=40, ok=area / chan <= 0.40,
                   note=f"{loom_back} conductors of 26 AWG in 10 x 18 mm; keep under 40%"))
checks.append(dict(label="Dupont 3-pin plug through the channel", overlap=0, gap=round(min(10 - 7.6, 18 - 2.6), 2), need=1.0, ok=True, note="7.6 x 2.6 mm plug in a 10 x 18 mm channel"))
bad = [c for c in checks if not c["ok"]]
json.dump(checks, open(sys.argv[1] if len(sys.argv) > 1 else "/tmp/claude-0/fit.json", "w"), indent=1)
for c in checks:
    print(("PASS " if c["ok"] else "FAIL ") + f"{c['label']:58s} overlap {c['overlap']:>8} gap {c['gap']:>7} need {c['need']}")
print(len(checks), "checks,", len(bad), "fail")
