"""Per-step assembly pictures (hardware/assembly/img): the audited CAD meshes, built up in the order of ASSEMBLY.md,
parts that go on in the step in orange, everything already fitted in its normal colors.
usage: python3 render_assembly.py [outdir] [only_step_id ...]"""
import os, sys, math, json
import numpy as np, trimesh
from viz import *
from render_stills import base_scene

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "assembly", "img")
ONLY = set(sys.argv[2:])
os.makedirs(OUT, exist_ok=True)
W, H = 1200, 760
ORANGE = (1.0, 0.5, 0.05)

sc = base_scene(W, H)
ALL = list(sc.actors)
ORIG = {n: sc.actors[n].GetProperty().GetColor() for n in ALL}
OPAC = {n: sc.actors[n].GetProperty().GetOpacity() for n in ALL}

def m(k):
    """every part of bin module k (0-based)"""
    return [f"bin_side_back_{k}", f"bin_side_front_{k}", f"door_{k}", f"servo_{k}", f"horn_{k}", f"servo_link_{k}",
            f"beam_tx_{k}", f"beam_rx_{k}", f"tof_{k}", f"back_panel_{k}", f"v_servo_tab_{k}"]
def view(f, d, az, el):
    a, e = math.radians(az), math.radians(el)
    return (f[0] + d * math.sin(a) * math.cos(e), f[1] - d * math.cos(a) * math.cos(e), f[2] + d * math.sin(e))

FIN = [n for n in ALL if n.startswith("fin_")]
RAILS = ["rail_-62", "rail_62", "rail2"]
installed = set()
steps = []
CTX = ["hood", "hood_lid", "led_channel_f", "led_channel_b", "sheen_cap", "camera", "camera_plate", "v_cam_pcb", "raw_tower", "screen_cradle", "screen_block", "pod_cover", "pod_standoff", "conv5", "mount_wall_gap", "nema_feed", "motor_standoff_feed"]
def step(sid, title, new, cam, hide=(), clip=None, also=(), ghost=()):
    """new: parts that go on now (orange). hide: parts hidden for this picture only (they are fitted, but in the way).
    also: parts shown for this picture only (not installed yet: context)."""
    steps.append(dict(id=sid, title=title, new=[n for n in new if n in sc.actors], cam=cam, hide=set(hide), clip=clip, ghost=set(ghost),
                      also=[n for n in also if n in sc.actors]))

# ---- 1 frame
step("s01_rails", "Cut the rails and lay them out", RAILS, (view((680, 0, 10), 1700, -35, 38), (680, 0, 10), 34))
# ---- 2 feeder base
step("s02_base", "Feeder base on the rails", ["feeder_base"], (view((75, 0, 130), 520, -35, 32), (75, 0, 130), 34))
step("s02a_hall", "Tower-ID hall sensors: legs down the 3 mm holes, lettered face up", ["hall_leads"], (view((9, 0, 190), 170, -60, 50), (9, 0, 190), 30), ghost=["feeder_base"])
step("s02b_shafts", "Feed shaft, exit shaft, rollers and the 122 mm loop", ["shaft_feed", "shaft_exit", "feed_roller", "exit_roller", "loop_pulleys_122"],
     (view((100, -20, 195), 300, -50, 40), (100, -20, 195), 32))
step("s02c_motor", "Feed motor: standoff, motor, coupler", ["motor_standoff_feed", "nema_feed", "coupler_feed"],
     (view((95, 90, 195), 360, 150, 35), (95, 90, 195), 32))
step("s02d_idlers", "Start idlers: slider, pulley, 5 mm shaft", ["idler_slider_back", "idler_slider_front", "idler_b", "idler_f", "idler_stub_b", "idler_stub_f"],
     (view((133, 0, 225), 240, -60, 45), (133, 0, 225), 30))
step("s02e_tray", "Card-clear sensor and the electronics tray with the SKR Pico (through the front window)", ["card_clear_tcrt", "electronics_tray", "skr", "v_skr_pcb", "conv6"],
     (view((75, -20, 90), 420, -30, 40), (75, -20, 90), 34), ghost=["feeder_base"])
step("s02f_cover", "Bay cover with its fan", ["bay_cover", "bay_fan"], (view((75, -30, 80), 380, -35, 20), (75, -30, 80), 34))
step("s02g_bridge", "Pressure bridge on the post tops", ["pressure_bridge", "shaft_pressure", "exit_roller_top"], (view((135, 0, 232), 260, -50, 35), (135, 0, 232), 32))
step("s02h_tower", "Tower and gate (gate slides up into its track from below)", ["raw_tower", "gate_plate"], (view((70, 0, 280), 620, -40, 28), (70, 0, 280), 34))
# ---- 3 scan module
SCAN_SIDES = ["scan_side_front", "scan_side_back"]
step("s03_scan", "Scan module sides on the rails, bolted down", SCAN_SIDES, (view((255, 0, 130), 760, -40, 32), (255, 0, 130), 34), hide=["raw_tower"])
step("s03a_psu", "PSU cradles, then the PSU (slides in from the feeder end)", ["psu_cradle_186", "psu_cradle_292", "psu", "psu_body"],
     (view((245, 0, 85), 520, -15, 28), (245, 0, 85), 34), hide=["scan_side_front", "raw_tower"])
step("s03b_inlet", "Mains inlet plate and the belt-home sensor", ["inlet_plate", "iec_inlet", "home_tcrt", "v_home_pcb"],
     (view((235, 60, 100), 420, 165, 22), (235, 60, 100), 34), hide=["raw_tower"])
step("s03c_floor", "Scan floor lies on the ledges, tie bar 0 at the start of module 1", ["scan_floor", "tie_bar_0"],
     (view((290, 0, 200), 520, -30, 50), (290, 0, 200), 34), hide=["raw_tower"])
# ---- 4 hood
step("s04_hood", "LED channels, then the hood on the wall tops", ["led_channel_f", "led_channel_b", "hood", "sheen_cap"], (view((290, 0, 270), 720, -40, 28), (290, 0, 270), 34), hide=["raw_tower"])
step("s04a_camera", "Camera on its plate (connector toward the hopper)", ["camera_plate", "camera", "v_cam_pcb"], (view((294, 0, 360), 380, -35, 40), (294, 0, 360), 32), hide=["hood_lid", "raw_tower"])
step("s04b_lid", "Lid on (the key at the back fits one way)", ["hood_lid"], (view((294, 0, 340), 520, -35, 28), (294, 0, 340), 32))
# ---- 5 bin module 1
X0 = 416
step("s05_back", "Bin module 1: back side on the rails, tie bar, front side", ["bin_side_back_0", "bin_side_front_0", "tie_bar_1"],
     (view((X0, 0, 150), 600, -30, 35), (X0, 0, 150), 34), hide=CTX)
step("s05a_door", "Door up from underneath; 2 x 100 mm pin in from the open end", ["door_0"],
     (view((X0, 0, 195), 330, -20, 48), (X0, 0, 195), 32), hide=CTX + ["bin_side_front_0"])
step("s05b_servo", "Servo into its bracket, horn, then the link", ["servo_0", "horn_0", "servo_link_0", "v_servo_tab_0"],
     (view((448, 30, 175), 260, 160, 22), (448, 30, 175), 34), hide=CTX + ["bin_side_back_0"])
step("s05c_sensors", "Beam emitter and receiver, bin-level sensor", ["beam_tx_0", "beam_rx_0", "tof_0"],
     (view((416, 0, 190), 330, -25, 55), (416, 0, 190), 32), hide=CTX)
step("s05d_panel", "Back panel over the wire window, joint plates, bin in from the front", ["back_panel_0", "joint_plate_f1", "joint_plate_b1", "bin_0"],
     (view((440, 40, 120), 620, 150, 25), (440, 40, 120), 34), hide=CTX)
# ---- module 2 = hub
M2 = [n for n in m(1) if n != "back_panel_1"] + ["tie_bar_2", "joint_plate_f2", "joint_plate_b2", "bin_1"]
step("s05e_mod2", "Module 2 goes on the same way (door, servo, link, sensors, tie bar, joint plates, bin)", M2,
     (view((540, 0, 150), 640, -30, 35), (540, 0, 150), 34), hide=CTX)
step("s05f_hub", "Module 2 only: hub boards on the back panel's bosses (clip header tails flush first)", ["hub_pca9685", "v_pca_pcb", "hub_mcp23017", "hub_tca9548a_1", "hub_tca9548a_2", "hub_reg_3v3"],
     (view((535, 40, 95), 330, 180, 10), (535, 40, 95), 36), hide=CTX)
step("s05g_hubpanel", "Hub panel on (wire the hub first)", ["back_panel_1"], (view((535, 40, 110), 450, 170, 18), (535, 40, 110), 36), hide=CTX)
# ---- more modules + end
MID = []
for k in range(2, 8):
    MID += m(k) + [f"bin_{k}", f"tie_bar_{k+1}", f"joint_plate_f{k+1}", f"joint_plate_b{k+1}"]
step("s05h_rest", "Bin modules 3 to 8, each complete before the next goes on", MID, (view((900, 0, 120), 1500, -30, 32), (900, 0, 120), 34), hide=CTX)
END = ["end_side_front", "end_side_back", "tie_bar_8", "bin_8", "joint_plate_f8", "joint_plate_b8", "shaft_track", "drive_f", "drive_b",
       "motor_standoff_track", "nema_track", "coupler_track"]
step("s06_end", "End module: sides, drive shaft and pulleys, track motor", END, (view((1400, 20, 190), 520, 150, 30), (1400, 20, 190), 34), hide=CTX)
step("s06a_ramp", "End ramp under the back strip, end cap on the end", ["end_ramp", "end_cap"], (view((1400, 0, 190), 520, -65, 32), (1400, 0, 190), 34), hide=CTX + ["end_side_front"])
# ---- belts
step("s07_belts", "Belts round the idlers and drive pulleys, fins on", ["belts"] + FIN, (view((700, 0, 215), 950, -30, 38), (700, 0, 215), 34), hide=CTX)
step("s07a_belts_close", "Belts and fins at the start idlers", [], (view((160, 0, 225), 330, -35, 40), (160, 0, 225), 32), hide=["raw_tower"])
# ---- pod
step("s08_display", "Screen pod: display into the cradle (Pi's port edge up)", ["screen_cradle", "screen_block"], (view((190, -130, 250), 560, -40, 20), (190, -130, 250), 34))
step("s08a_pod", "5 V converter and standoff in the pod cover, cover on, wall mount on the scan module", ["pod_standoff", "pod_cover", "conv5", "mount_wall_gap"],
     (view((190, -120, 250), 620, -55, 22), (190, -120, 250), 34))
L0 = (END_X0 + END_L) * 0.45
step("s09_done", "Done", [], (view((L0, 0, 150), 1700, -35, 30), (L0, 0, 150), 30))

# ---------------------------------------------------------------- render
for st in steps:
    ns = set(st["new"])
    if ONLY and st["id"] not in ONLY and st["id"].split("_")[0] not in ONLY:
        installed |= ns; continue
    for n in ALL:
        a = sc.actors[n]; p = a.GetProperty()
        vis = (n in installed or n in ns or n in st["also"]) and n not in st["hide"]
        a.SetVisibility(1 if vis else 0)
        if n in st["ghost"]:
            p.SetColor(*ORIG[n]); p.SetOpacity(0.22)
        elif n in ns:
            p.SetColor(*ORANGE); p.SetOpacity(1.0)
        else:
            p.SetColor(*ORIG[n]); p.SetOpacity(OPAC[n])
    sc.unclip()
    if st["clip"]:
        sc.clip(ALL, *st["clip"])
    pos, foc, ang = st["cam"]
    sc.camera(pos, foc, up=(0, 0, 1), angle=ang)
    sc.clear_text()
    sc.png(os.path.join(OUT, st["id"] + ".png")); print(st["id"], flush=True)
    installed |= ns
json.dump([dict(id=s["id"], title=s["title"]) for s in steps], open(os.path.join(OUT, "steps.json"), "w"), indent=1)
