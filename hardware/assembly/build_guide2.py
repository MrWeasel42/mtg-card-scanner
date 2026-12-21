"""Builds assembly/guide2/index.html (+ img/) from steps2.py. Parts and tools boxes are generated from each step's data."""
import os, sys, html, shutil, re, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, "..", "audit"))
from steps2 import STEPS, SECS
from joint_table import JOINTS
J = {j["name"]: j for j in JOINTS}

PN = [  # actor prefix -> plain name (part number)
 ("rail", "2020 aluminum extrusion rail (Coavoo 2020)"), ("feeder_base", "feeder base (3D printed)"), ("hall_leads", "hall effect sensor (A3144)"),
 ("shaft_feed", "feed shaft, 5 mm steel rod"), ("shaft_exit", "exit shaft, 5 mm steel rod"), ("shaft_pressure", "pressure-roller shaft, 5 mm rod"),
 ("shaft_track", "drive shaft, 5 mm rod"), ("feed_roller", "feed roller (3D printed) + 3 O-rings 23 x 16 x 3.5 mm"), ("exit_roller_top", "pressure roller (3D printed)"),
 ("exit_roller", "exit roller (3D printed) + 2 O-rings 23 x 16 x 3.5 mm"), ("loop_pulleys_122", "2 GT2 20-tooth pulleys, 5 mm bore + GT2 belt loop 6 mm x 122 mm"),
 ("motor_standoff", "motor standoff (3D printed)"), ("nema_", "NEMA 17 stepper motor (StepperOnline 17HS19-2004S1)"), ("coupler", "5 mm to 5 mm flexible shaft coupler"),
 ("idler_slider", "idler slider (3D printed)"), ("idler_stub", "23 mm piece of 5 mm rod"), ("idler_", "idler pulley (3D printed) + 2 bearings 685ZZ"),
 ("card_clear_tcrt", "reflective IR sensor module (TCRT5000)"), ("home_tcrt", "reflective IR sensor module (TCRT5000)"), ("electronics_tray", "electronics tray (3D printed)"),
 ("skr", "motor board (BIGTREETECH SKR Pico v1.0)"), ("v_", "(board outline)"), ("conv6", "24 V to 6 V step-down module (YRDZXG, B0CSPKLF98)"),
 ("conv5", "24 V to 5 V USB-C step-down converter"), ("bay_cover", "bay cover (3D printed)"), ("bay_fan", "30 mm 24 V fan (WINSINN 30 mm) + 4 M3 nuts"),
 ("pressure_bridge", "pressure bridge (3D printed)"), ("raw_tower", "tower (3D printed) + 6 x 3 mm magnets (SRENMSMT)"), ("gate_plate", "gate plate (3D printed) + silicone pad + M3 nut"),
 ("scan_side", "scan module side wall (3D printed)"), ("psu_cradle", "PSU cradle (3D printed) + 2 M3 nuts"), ("psu", "power supply (Mean Well LRS-100-24)"),
 ("inlet_plate", "inlet plate (3D printed)"), ("iec_inlet", "mains inlet with switch and fuse (3Dman, B07RQV2NPN)"), ("scan_floor", "scan floor (3D printed, green)"),
 ("tie_bar", "tie bar (3D printed)"), ("led_channel", "LED channel with diffuser (Muzata) + COB LED strip (BTF-Lighting, 24 V)"), ("hood_lid", "hood lid (3D printed)"),
 ("hood", "hood (3D printed)"), ("sheen_cap", "sheen cap (3D printed) + 50 mm of COB LED strip"), ("camera_plate", "camera plate (3D printed)"),
 ("camera", "HQ camera (Arducam IMX477) with 6 mm lens"), ("bin_side_back", "bin module back wall (3D printed)"), ("bin_side_front", "bin module front wall (3D printed)"),
 ("door", "door (3D printed) + 2 mm x 100 mm stainless pin"), ("servo_link", "link bar (3D printed)"), ("servo_", "door servo (EMAX ES08MA II)"), ("horn", "servo horn (from the servo's bag)"),
 ("beam_tx", "break-beam emitter (Adafruit 2168, one half)"), ("beam_rx", "break-beam receiver (Adafruit 2168, other half)"), ("tof_", "time-of-flight distance sensor (Pololu VL53L1X carrier, #3415)"),
 ("hub_pca9685", "servo driver board (PCA9685, HiLetgo)"), ("hub_mcp23017", "I/O expander (MCP23017, CQRobot)"), ("hub_tca9548a", "I2C multiplexer (TCA9548A, AITRIP)"),
 ("hub_reg_3v3", "3.3 V regulator (Pololu D24V5F3, #2842)"), ("back_panel", "back panel (3D printed)"), ("joint_plate", "joint plate (3D printed)"), ("bin_", "card bin (3D printed)"),
 ("end_side", "end module wall (3D printed)"), ("drive_", "track drive pulley (3D printed, 30-tooth) + M3 nut"), ("end_ramp", "end ramp (3D printed)"), ("end_cap", "end cap (3D printed)"),
 ("belts@B", "2 GT2 belt loops, 10 mm wide, 3000 mm (1500T), drilled every 120 mm"), ("belts", "2 GT2 belts, 10 mm wide"), ("fin", "fin (3D printed)"),
 ("takeup_side", "take-up wall (3D printed)"), ("takeup_block", "take-up block (3D printed)"), ("takeup_stop", "card stop (3D printed)"),
 ("takeup_idler", "idler pulley (3D printed) + 2 bearings 685ZZ"), ("takeup_stub", "23 mm piece of 5 mm rod"), ("guide_wheel", "guide wheel (3D printed)"),
 ("guide_bearing", "bearing 685ZZ"), ("guide_bolt", "M5 x 16 button head + 2 DIN 433 washers + M5 nyloc nut"), ("rib_", "(board outline)"), ("screen_cradle", "screen cradle (3D printed)"), ("screen_block", "Raspberry Pi Touch Display 2 (7 in) with Raspberry Pi 5"),
 ("pod_cover", "pod cover (3D printed)"), ("pod_standoff", "GoPro standoff (3D printed)"), ("mount_wall_gap", "wall mount (3D printed)"),
]
def pn(a):
    for k, v in PN:
        if a.startswith(k): return v
    return a
def clean(names):
    seen = []
    for n in names:
        v = pn(n)
        if v.startswith("(board") : continue
        if v not in seen: seen.append(v)
    return seen
HEX = {2: "1.5 mm hex key", 3: "2.5 mm hex key", 5: "4 mm hex key"}
def screw_line(jn):
    j = J[jn]; d, L = j["screw"]; n = len(j["pts"]); kind = "pan-head screw" if j.get("head") == "pan" else "socket cap screw"
    return f"{n} x M{d} x {L} {kind}"
EXTRA_TOOLS = [
  ("Cut and lay out", ["hacksaw (or miter saw with a metal blade)", "tape measure", "marker", "flat file for deburring"]),
  ("T-nuts", ["flat-blade screwdriver (to nudge the T-nuts into place)"]),
  ("hall sensors: jumper", ["wire strippers", "heat-shrink tubing and a lighter or heat gun"]),
  ("Door", ["needle-nose pliers"]), ("servo into", ["servo tester (set to 1500 µs)"]),
  ("Hub:", ["flush cutters (to trim the header tails)", "foam tape (Scotch-Mount)", "zip ties"]),
  ("Mains", ["wire strippers", "ferrule crimper (SOMELINE)", "multimeter"]),
  ("24 V", ["wire strippers", "flush cutters", "22 AWG silicone wire, red and black"]),
  ("6 V step-down", ["foam tape (Scotch-Mount)", "zip tie"]),
  ("Drill the belts", ["belt drill jig", "2 mm drill bit and pin vise"]),
  ("Tower: magnets", ["flat bolt head (to press the magnets in)"]),
  ("Gate on", ["small flat screwdriver"]),
  ("Fins", ["silicone sheet, 1.5 mm", "scissors"]),
]
def need(st):
    parts = clean(st["parts"] + ([] if not st["solo"] else st["solo"]))
    lines = parts[:]
    tools = []
    for s in st["screws"]:
        jn = s[0] if isinstance(s, tuple) else s
        lines.append(screw_line(jn))
        d = J[jn]["screw"][0]
        if HEX[d] not in tools: tools.append(HEX[d])
    for jn in st["inserts"]:
        j = J[jn]
        lines.append(f"{len(j['pts'])} x heat-set insert (Ruthex M3 x 5.7)")
    if st["inserts"]:
        for t in ("soldering iron (Pinecil) with insert tip", "flat-faced tool or the iron's tip to seat them flush"): 
            if t not in tools: tools.append(t)
    if st["nuts"]: lines.append("2 x M5 T-nut (2020 T-nut, M5 kit) per foot")
    for w in st["wires"]:
        if w == "End-module motor": w = "Track motor"
        lines.append("cable: " + w.replace(" (", " (").strip())
    for key, tl in EXTRA_TOOLS:
        if key.lower() in st["title"].lower():
            for t in tl:
                if t not in tools: tools.append(t)
    if st["wires"] and "wire strippers" not in tools: tools += ["wire strippers", "flush cutters"]
    for t in st.get("tools", []):
        if t not in tools: tools.append(t)
    for x in st.get("need", []):
        if x not in lines: lines.append(x)
    return lines, tools

esc = html.escape
def md(t):
    t = esc(t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    return re.sub(r"`(.+?)`", r"<code>\1</code>", t)

out_dir = os.path.join(HERE, "guide2"); os.makedirs(os.path.join(out_dir, "img"), exist_ok=True)
rows = []; nav = []
cur = -1; n = 0
for i, st in enumerate(STEPS):
    if st["sec"] != cur:
        cur = st["sec"]; sc = SECS[cur]
        rows.append(f'<h2 id="s{cur}">{esc(sc["title"])}</h2>' + (f'<p class="intro">{esc(sc["intro"])}</p>' if sc["intro"] else ""))
        nav.append((cur, sc["title"]))
    n += 1
    key, box_id = st["key"], st["box"]
    src = os.path.join(HERE, "img2", f"{key}.jpg")
    ext = "jpg"
    card = os.path.join(HERE, "cards", f"{key}.png")
    if os.path.exists(card):
        shutil.copy(card, os.path.join(out_dir, "img", f"{key}.png")); ext = "png"
    elif st.get("img"):
        wsrc = os.path.join(HERE, "..", st["img"])
        shutil.copy(wsrc, os.path.join(out_dir, "img", f"{key}.png")); ext = "png"
    elif os.path.exists(src): shutil.copy(src, os.path.join(out_dir, "img", f"{key}.jpg"))
    lines, tools = need(st)
    box = ""
    if lines or tools:
        box = '<div class="need">' + ('<div><h4>Parts</h4><ul>' + "".join(f"<li>{esc(x)}</li>" for x in lines) + '</ul></div>' if lines else "") + \
              ('<div><h4>Tools</h4><ul>' + "".join(f"<li>{esc(x)}</li>" for x in tools) + '</ul></div>' if tools else "") + '</div>'
    warn = f'<div class="warn"><b>Careful:</b> {esc(st["warn"])}</div>' if st["warn"] else ""
    rows.append(f'''<section class="step" id="{box_id}"><label class="chk"><input type="checkbox" data-k="{box_id}"><span>Step {n}</span></label>
<h3>{esc(st["title"])}</h3><img loading="lazy" src="img/{key}.{ext}" alt="{esc(st["title"])}">{box}<ol>{"".join(f"<li>{md(t)}</li>" for t in st["text"])}</ol>{warn}</section>''')

CSS = """:root{--bg:#f6f7f8;--card:#fff;--ink:#14212b;--mut:#5a6a75;--line:#d6dde1;--acc:#e8660b;--warn:#fdf0dc;--wt:#8a4b08}
@media(prefers-color-scheme:dark){:root{--bg:#0d1319;--card:#141d26;--ink:#e6edf1;--mut:#9aa9b3;--line:#26333e;--acc:#ff8a3d;--warn:#2e2210;--wt:#f2b36a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif}
header{position:sticky;top:0;background:var(--card);border-bottom:1px solid var(--line);padding:10px 14px;z-index:5}
header h1{font-size:17px;margin:0}.bar{height:5px;background:var(--line);margin-top:6px}.bar i{display:block;height:100%;background:var(--acc);width:0}
.wrap{max-width:820px;margin:0 auto;padding:12px}
nav{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 16px}nav a{font-size:13px;padding:4px 9px;border:1px solid var(--line);border-radius:14px;color:var(--ink);text-decoration:none;background:var(--card)}
h2{margin:30px 0 4px;font-size:22px;border-bottom:2px solid var(--acc);padding-bottom:4px}.intro{color:var(--mut);margin-top:6px}
.step{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;margin:14px 0}.step.done{opacity:.55}
.step h3{margin:4px 0 8px;font-size:18px}.step img{width:100%;height:auto;border-radius:6px;border:1px solid var(--line);display:block}
.chk{display:flex;gap:8px;align-items:center;font-weight:700;color:var(--acc)}.chk input{width:20px;height:20px}
.need{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 12px}
.need h4{margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}.need ul{margin:0;padding-left:18px;font-size:14px}
@media(max-width:560px){.need{grid-template-columns:1fr}}
ol{padding-left:22px;margin:8px 0}li{margin:4px 0}.warn{background:var(--warn);color:var(--wt);padding:8px 10px;border-radius:6px;margin-top:8px}
code{font:.9em ui-monospace,Menlo,Consolas,monospace;background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:1px 4px;overflow-wrap:anywhere}
.key{font-size:13px;color:var(--mut);margin:6px 0}.key b.o{color:#e8660b}.key b.b{color:#1a5fff}.key b.y{color:#b58a10}.key b.c{color:#0aa}"""
JS = """const K='mtg-asm2';let s={};try{s=JSON.parse(localStorage.getItem(K)||'{}')}catch(e){}
const bx=[...document.querySelectorAll('input[data-k]')];
function up(){const n=bx.filter(b=>b.checked).length;document.querySelector('.bar i').style.width=(100*n/bx.length)+'%';document.getElementById('cnt').textContent=n+' / '+bx.length}
bx.forEach(b=>{b.checked=!!s[b.dataset.k];b.closest('.step').classList.toggle('done',b.checked);b.onchange=()=>{s[b.dataset.k]=b.checked;try{localStorage.setItem(K,JSON.stringify(s))}catch(e){}b.closest('.step').classList.toggle('done',b.checked);up()}});up()"""
page = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Card Sorter: step-by-step assembly</title><meta name="claude:search" content="MTG card sorter assembly guide, one picture per step, parts and tools for each step"><style>{CSS}</style></head><body>
<header><h1>Card Sorter assembly · <span id="cnt"></span> steps done</h1><div class="bar"><i></i></div></header><div class="wrap">
<p class="key">Picture colors: <b class="o">orange</b> = the part going on now · <b class="b">blue</b> = screws going in now · <b class="y">brass</b> = heat-set inserts / T-nuts · <b class="c">cyan</b> = the wire you are running now · brown = wires already run · grey = already fitted. Transparent parts are only there to show where things go.</p>
<nav>{"".join(f'<a href="#s{a}">{esc(b.split(" · ")[0])}</a>' for a, b in nav)}</nav>{"".join(rows)}</div><script>{JS}</script></body></html>"""
open(os.path.join(out_dir, "index.html"), "w").write(page)
print(n, "steps", len(page) // 1024, "KB")
