"""Targeted install-path checks for the NEW assembly order. Each: moving parts, direction, travel, parts already fitted.
FAIL = the moving parts hit something already fitted anywhere along the path (volume > 0.05 mm^3)."""
import os, sys, json, numpy as np, trimesh, manifold3d as m3
PL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "placed")
_c = {}
def T(n):
    if n not in _c: _c[n] = trimesh.load(os.path.join(PL, n + ".stl"))
    return _c[n]
def man(t): return m3.Manifold(m3.Mesh(vert_properties=np.asarray(t.vertices, np.float32), tri_verts=np.asarray(t.faces, np.uint32)))
def U(names):
    out = None
    for n in names:
        m = man(T(n)); out = m if out is None else out + m
    return out
def sweep(label, moving, d, travel, fitted, step=4.0):
    mv = U(moving); st = U(fitted); d = np.asarray(d, float); d /= np.linalg.norm(d)
    worst = 0.0; at = None
    k = 0.0
    while k <= travel + 1e-6:
        M = np.eye(4)[:3]; M[:, 3] = d * k
        v = (mv.transform(M) ^ st).volume()
        if v > worst: worst, at = v, k
        k += step
    ok = worst <= 0.05
    # also: overlap at the final pose (k=0) tells if the part itself collides in place
    v0 = (mv ^ st).volume()
    print(("PASS " if ok else "FAIL ") + f"{label:70s} worst {worst:8.2f} mm3 at {at} ; at rest {v0:.2f}")
    return ok
BASE = ["feeder_base"]
def run():
    # --- feeder base internals, new order: rollers from the top, pulleys+loop from the front, then shafts from the back
    sweep("feed roller drops in from above", ["feed_roller"], (0, 0, 1), 80, BASE)
    sweep("exit roller drops in from above", ["exit_roller"], (0, 0, 1), 80, BASE + ["feed_roller"])
    sweep("pulleys + loop come in through the front window (-y)", ["loop_pulleys_122"], (0, -1, 0), 120, BASE + ["feed_roller", "exit_roller"])
    inside = BASE + ["feed_roller", "exit_roller", "loop_pulleys_122"]
    sweep("feed shaft pushed in from the back (+y -> in)", ["shaft_feed"], (0, 1, 0), 150, inside)
    sweep("exit shaft pushed in from the back", ["shaft_exit"], (0, 1, 0), 150, inside + ["shaft_feed"])
    sweep("OLD ORDER: roller after the feed shaft is in (from above)", ["feed_roller"], (0, 0, 1), 80, BASE + ["shaft_feed"])
    # --- motor
    ins2 = inside + ["shaft_feed", "shaft_exit"]
    sweep("motor standoff onto the back wall (+y)", ["motor_standoff_feed"], (0, 1, 0), 60, ins2)
    sweep("coupler onto the shaft stub from above (standoff on, motor off)", ["coupler_feed"], (0, 0, 1), 60, ins2 + ["motor_standoff_feed"])
    sweep("motor onto the standoff (+y), coupler already on", ["nema_feed"], (0, 1, 0), 60, ins2 + ["motor_standoff_feed", "coupler_feed"])
    sweep("OLD ORDER: coupler after the motor", ["coupler_feed"], (0, 0, 1), 60, ins2 + ["motor_standoff_feed", "nema_feed"])
    # --- idlers
    sweep("idler pulley down between posts (from above)", ["idler_b"], (0, 0, 1), 60, ins2 + ["idler_slider_back"])
    sweep("idler pulley down between posts, stub already in", ["idler_b"], (0, 0, 1), 60, ins2 + ["idler_slider_back", "idler_stub_b"])
    sweep("idler stub pushed in from outside (-y) with pulley in", ["idler_stub_b"], (0, 1, 0), 40, ins2 + ["idler_b"])
    sweep("idler slider drops into post top (from above)", ["idler_slider_back"], (0, 0, 1), 40, ins2)
    # --- bridge/tower
    sweep("pressure bridge down onto the post tops", ["pressure_bridge", "shaft_pressure", "exit_roller_top"], (0, 0, 1), 60, ins2 + ["idler_b", "idler_f", "idler_slider_back", "idler_slider_front", "idler_stub_b", "idler_stub_f"])
    sweep("electronics tray slides in through the front (-y)", ["electronics_tray", "skr"], (0, -1, 0), 150, ins2 + ["motor_standoff_feed", "nema_feed", "coupler_feed"])
    sweep("tower down onto the hopper floor", ["raw_tower", "gate_plate"], (0, 0, 1), 80, ins2 + ["pressure_bridge", "shaft_pressure", "exit_roller_top"])
    # --- scan module
    scan = ["scan_side_front", "scan_side_back"]
    sweep("PSU lowered from above between the scan sides (cradles on)", ["psu", "psu_body"], (0, 0, 1), 200, scan + ["psu_cradle_186", "psu_cradle_292"])
    sweep("PSU slid in from the feeder end (-x) with base NOT there", ["psu", "psu_body"], (-1, 0, 0), 200, scan + ["psu_cradle_186", "psu_cradle_292"])
    sweep("PSU slid in from the feeder end (-x) with base THERE", ["psu", "psu_body"], (-1, 0, 0), 200, scan + ["psu_cradle_186", "psu_cradle_292", "feeder_base"])
    sweep("scan floor lowered from above onto the ledges", ["scan_floor"], (0, 0, 1), 120, scan + ["psu", "psu_body", "psu_cradle_186", "psu_cradle_292", "inlet_plate", "iec_inlet"])
    sweep("hood lowered from above", ["hood"], (0, 0, 1), 120, scan + ["scan_floor", "tie_bar_0"])
    # --- bin module 1
    b0 = ["bin_side_back_0", "bin_side_front_0", "tie_bar_0", "tie_bar_1"] + scan
    sweep("door rises into the strip from below (-z)", ["door_0"], (0, 0, -1), 40, b0)
    sweep("servo slides in from the hopper side (-x -> +x)", ["servo_0", "v_servo_tab_0"], (-1, 0, 0), 30, b0 + ["door_0"])
    sweep("hub panel+boards through the window (+y)", ["hub_pca9685", "hub_mcp23017", "hub_tca9548a_1", "hub_tca9548a_2", "hub_reg_3v3", "back_panel_1"], (0, 1, 0), 40, ["bin_side_back_1", "bin_side_front_1", "tie_bar_1", "tie_bar_2", "door_1", "servo_1"])
    sweep("bin slides in from the front", ["bin_0"], (0, -1, 0), 130, b0 + ["door_0", "servo_0", "servo_link_0", "horn_0", "beam_tx_0", "beam_rx_0", "tof_0", "back_panel_0"])
    # --- end module
    end = ["end_side_back", "end_side_front", "tie_bar_8"]
    sweep("end-module drive shaft from the back (+y)", ["shaft_track"], (0, 1, 0), 150, end + ["drive_f", "drive_b"])
    sweep("end-module drive shaft from the back, pulleys NOT yet placed", ["shaft_track"], (0, 1, 0), 150, end)
    sweep("end cap onto the end (+x)", ["end_cap"], (1, 0, 0), 50, end + ["end_ramp", "drive_f", "drive_b", "shaft_track", "bin_8"])
    sweep("end ramp up from below", ["end_ramp"], (0, 0, 1), 40, end)
    # --- screen pod
    sweep("pod cover onto the cradle (-y)", ["pod_cover", "pod_standoff"], (0, -1, 0), 60, ["screen_cradle", "screen_block", "conv5"])
if __name__ == "__main__":
    run()
