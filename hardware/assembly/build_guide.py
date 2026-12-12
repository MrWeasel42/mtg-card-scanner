import re, html, json, os
HERE = os.path.dirname(os.path.abspath(__file__))

S = []   # (section title, intro, [step])
def sec(title, intro, steps): S.append((title, intro, steps))
def st(img, title, bullets, warn=None): return dict(img=img, title=title, bullets=bullets, warn=warn)

sec("0 · Inserts first", "Before anything is bolted together, press every M3 heat-set insert (Ruthex M3 x 5.7) with the insert tip, straight in, flush or 0.2 mm below the surface. Let each part cool before you load it.", [
 st(None, "Which part gets how many inserts", [
  "**feeder_base:** 2 tower screws (hopper floor), 4 bay cover, 4 feed-motor standoff, 2 post tops (pressure bridge), 2 tray hold-downs",
  "**idler_slider (x2):** 1 each, hopper-side face. **gate_plate:** 1 in the top",
  "**scan_side_back:** 4 inlet plate, 2 wall top (hood feet), 1 belt-home sensor. **scan_side_front:** 2 wall top, 2 screen mount",
  "**bin_side_back (each):** 4 back panel, 2 joint plates. **bin_side_front (each):** 2 joint plates. **tie_bar (each):** 1 in each end boss",
  "**end_side_back:** 4 track-motor standoff, 2 ramp flange, 1 joint plate, 2 end cap. **end_side_front:** 1 joint plate, 2 end cap",
  "**hood:** 2 sheen cap. **camera_plate:** 2. **screen_cradle:** 4. **pod_cover:** 2 (5 V converter). **pod_standoff:** 2",
  "Totals: 74 inserts for the 3-bin machine, 134 for 9 bins."])])

sec("1 · Frame", "", [
 st("s01_rails", "Cut the 2020 rails and drop in T-nuts", [
  "Back rail **1462 mm** (X 0 to the end cap). Second back rail **976 mm** (X 355 to 1331, under the doors of bin modules 1-8). Front rail **355 mm** (under the feeder base and scan module only).",
  "Drop **M5 T-nuts** in the top slots: 2 per foot, for every foot you'll bolt down. Feet are counterbored, so the screws are **M5 x 10** everywhere."])])

sec("2 · Feeder base", "", [
 st("s02_base", "Set the feeder base on the rails", ["Leave it loose for now; it gets bolted down with 2 x M5 x 10 per foot once the scan module is against it."]),
 st("s02a_hall", "Tower-ID hall sensors", [
  "Bend each A3144's legs down 90° at the body. Branded (lettered) face **up**, legs down the 3 mm hole, body flat in its 6.2 mm pocket; a drop of CA under it.",
  "30 cm female jumper on each leg underneath, heat-shrink each.",
  "Pocket by the front of the hopper = sensor 1 (Z-STOP); the back one = sensor 2 (E0-STOP)."], warn="Before the tray goes in."),
 st("s02b_shafts", "Feed shaft, exit shaft, rollers, 122 mm loop", [
  "Two 685ZZ in the inner ribs, the 625 in the back wall, feed shaft in from the back, the 20T pulley for the 122 mm loop on its front end.",
  "Exit shaft: 625 bearings in the wall slots, exit roller and its 20T pulley. Loop on, push the exit bearings back to tension it.",
  "Feed roller onto the feed shaft (grub on the flat). O-rings on both rollers (3 + 2)."], warn="Tighten both 20T pulley grub screws now. Later you can only reach them through the bay window with a long ball-end key."),
 st("s02c_motor", "Feed motor", [
  "Standoff onto the back wall: 4 x M3 x 10 (the upper two go into the tab above the hopper floor).",
  "Motor onto the standoff: 4 x M3 x 8, then the coupler. Both sets of screw heads sit inside the standoff: use an L-key through its open top or bottom (19 mm of room for the short arm).",
  "Tighten the coupler through the open top."]),
 st("s02d_idlers", "Start idlers (one on each post)", [
  "Drop an **idler_slider** into the pocket in the post top (insert toward the hopper). Two 685ZZ in the idler pulley.",
  "Hold the pulley between the posts and push a **23 mm piece of the 5 mm shaft** in from **outside** the post: through the outer slot, the slider (press fit: a vise or a few light taps), the inner slot and the pulley.",
  "M3 x 20 tension screw from the post's hopper-side face (X 115) into the slider's insert, snug for now."]),
 st("s02e_tray", "Card-clear sensor and electronics tray", [
  "Card-clear TCRT5000 into its pocket under the floor (the window over it must be clear).",
  "SKR Pico on its 4 bosses with **4 x M2 x 8** (self-tapping through the board's 2.7 mm holes). Slide the tray in through the front window (122 wide, window 126) onto the two ledges, and hold it with 2 x M3 x 8 into the ledge inserts at the front corners.",
  "6 V step-down on the left inner wall (foam tape + a zip tie).",
  "Wire the bay as in WIRING.md. Everything for the bins leaves the bay through the opening in the back wall at X 115-146, straight into the back wire channel."]),
 st("s02f_cover", "Bay cover and fan", ["30 mm fan on the cover: 4 x M3 x 12 + nuts. Cover on: 4 x M3 x 8. It now spans the whole base front."]),
 st("s02g_bridge", "Pressure bridge", [
  "Top roller on 40 mm of 5 mm shaft (grub on the flat), a collar outside each hanger, drop the axle into the slots, bridge onto the post tops with 2 x M3 x 10.",
  "The roller rests on the exit roller and lifts freely. Optional: a small O-ring from each axle end to the hook under the slot for more grip."]),
 st("s02h_tower", "Tower and gate", [
  "Magnets into the skirt pockets first (press with a flat bolt head, **south pole down**). Raw tower = front pocket only, single-sleeved = back, double = both.",
  "Gate (v4): silicone pad under its foot; slide the gate up into the track **from below** (tower off the machine), M3 x 12 cap screw down through the boss into the gate's insert, then an M3 nut on the screw on top of the boss as a jam nut.",
  "Turn the screw to set the gap, lock the nut. Set the tower on the floor and fit its 2 x M3 x 16 cap screws.",
  "Gate gap at the foot's exit end: **raw 0.45 mm** (one card slides under, two don't), **single-sleeved 0.70**, **double 0.85**."])])

sec("3 · Scan module", "", [
 st("s03_scan", "Scan module sides", ["Set the two scan sides on the rails against the feeder base. Bolt down in step 6 below."]),
 st("s03a_psu", "PSU cradles and PSU", [
  "Drop an M3 nut into the slot in each cradle's end tab. Hold each cradle between the walls and screw it on from outside: front wall low (Z 40), back wall high (Z 135, above the inlet plate), M3 x 12 into the nuts.",
  "Slide the Mean Well in from the feeder end, over the cradles, terminals toward the feeder, vented cover facing the back of the machine. A zip tie round the PSU and each cradle's base."], warn="PSU goes in before the module is next to the feeder base."),
 st("s03b_inlet", "Mains inlet and belt-home sensor", [
  "The IEC inlet snaps into the plate. Plate on the back wall: 4 x M3 x 8. Mains to the PSU with the inlet's own leads (ferrules, earth to the PSU's earth screw).",
  "Belt-home TCRT5000 under the back strip: M3 x 6 into its insert (or an M3 x 8 with a washer under the head). Wires out of the hole in the back wall."], warn="Check twice: L, N, earth."),
 st("s03c_floor", "Scan floor, tie bar 0, bolt down", [
  "The scan floor sits on the ledges along both strips (no screws). Tie bar 0 goes at the start of bin module 1.",
  "Stand the module on the rails against the feeder base and bolt it down: 2 x M5 x 10 front, 2 back (the back ones through the gaps in the wire channel)."])])

sec("4 · Hood, lid and camera", "", [
 st("s04_hood", "LED channels and hood", [
  "COB strip into each aluminum channel, channels on the front and back ledges, wires joined inside along the back and out through the LED hole.",
  "Sheen LED: one piece of the strip (up to 52 mm) in the sheen cap, cap on the back bosses with 2 x M3 x 12.",
  "Hood onto the scan module's wall tops: 4 x M3 x 10 (X 228 and X 349). Its right end overhangs bin module 1 by 17 mm without fixings."]),
 st("s04a_camera", "Camera", [
  "**4 x M2 x 8** self-tapping into the camera plate, **connector facing LEFT** (toward the hopper). Plate onto the lid's ribs with 2 x M3 x 10 through the slots, lens 115 mm above the card to start.",
  "Ribbon: Pi end first, then out of the pod's back, across the gap just above the conveyor walls, up the outside of the hood's left wall (let it roll over gently: never crease it, never fold it sideways), under the L-rails, over through the slot and straight into the camera."]),
 st("s04b_lid", "Lid on", ["The key at the back only fits one way. Lift it off to adjust height and focus with the live view."])])

sec("5 · Bin modules", "Do each module complete before the next one goes on: back side, tie bar, front side, door, servo, link, sensors, looms, back panel, joint plates, bin.", [
 st("s05_back", "Back side, tie bar, front side", [
  "Back side on the rails: 2 x M5 x 10 into the back rail (through the channel gaps) and 2 into the second rail (reach them from the front, through the bin bay).",
  "Tie bar at the module's start: M3 x 12 through the back wall into its insert. Front side: hang it on the tie bar's other end (M3 x 12). The front wall stops above the bin; its other end is carried by the joint plate."]),
 st("s05a_door", "Door", [
  "Bin out. Bring the door up from underneath: its barrels go up into the strip's notches (they're open underneath).",
  "Push the **2 mm x 100 mm pin** in from the module's open end through the first frame knuckle, both barrels and the other knuckles until it's flush. The door should swing freely."], warn="Before the servo, and before the next module goes on."),
 st("s05b_servo", "Servo, horn and link", [
  "Centre the servo (Tools → Test doors, or a servo tester at 1500 µs). With the door hinged and closed, slide the servo into its bracket from the hopper side (top / horn side toward the hopper), lead first, and screw its tabs to the bracket (2 x M2 x 8).",
  "Horn: single-arm horn on the spline pointing down and toward the FRONT (the same angle as the door's lever when closed), its 12 mm hole opened to 1.6 mm.",
  "Link: **M2 x 8** through the link into the door's lever; **M2 x 6** through the link into the horn (an M2 x 8 there runs 1 mm into the servo case). Both snug, not tight: the link has to turn.",
  "Tools → Test doors: open 60°, close flat (the link would touch at about 64°). Tune `closed_us` / `open_us`."]),
 st("s05c_sensors", "Sensors and looms", [
  "Beam emitter (back) and receiver (front) into their pockets, lens to the window; leads in through the slot beside each pocket. Bin-level sensor (VL53L1X carrier, headers soldered) into its pocket under the front strip.",
  "Front looms (receiver, level sensor) along the front wall's inner face under the strip's gusset to the module's start, across **under** the tie bar (clear of both doors), down the back wall into the window and out into the back channel. Back looms (servo, emitter) down the back wall into the window and the channel.",
  "Everything runs to the hub on bin module 2; its own looms go straight to the boards."]),
 st("s05d_panel", "Back panel, joint plates, bin", [
  "Back panel over the window: 4 x M3 x 8.",
  "Next module on its rails, then the **joint plates** across the joint, front and back (2 x M3 x 8 each, just under the floor line): they line the walls up and carry the front wall's end.",
  "Bin in from the front, between the two fingers under the front wall."]),
 st("s05e_mod2", "Module 2: same steps", ["Build it exactly as module 1 (door, servo, link, sensors, tie bar, joint plates, bin). Leave its back panel off for the hub."]),
 st("s05f_hub", "Module 2 only: hub boards", [
  "PCA9685 on its 4 bosses (**M2 x 8**), MCP23017, the two TCA9548A (bridge A0 on the first, A1 on the second) and the 3.3 V regulator on the pads (foam tape + a zip tie through each slot pair).",
  "Clip the header solder tails under those four boards flush first (or use two layers of foam tape), so they sit flat instead of rocking on the tails.",
  "Wire the hub before the panel goes on."]),
 st("s05g_hubpanel", "Hub panel on", ["Back panel over the window: 4 x M3 x 8."]),
 st("s05h_rest", "Modules 3 to 8", ["Repeat section 5 for each, complete before the next one goes on. (A 3-bin machine stops after module 2 plus the end module; see \"Going from 3 bins to 9\" below.)"])])

sec("6 · End module", "", [
 st("s06_end", "Sides, drive shaft, track motor", [
  "Back side on the rail (2 x M5 x 10), tie bar 8, front side, joint plates to bin module 8 (or 2 in stage A).",
  "Drive shaft through the end walls (625 in the back wall), drive pulleys (hubs facing the track), track motor on its standoff on the back wall (4 x M3 x 10 into the wall, 4 x M3 x 8 into the motor).",
  "Drive pulley grub screw: M3 x 4 with the captive M3 nut."]),
 st("s06a_ramp", "Ramp and end cap", [
  "End ramp under the back strip: 2 x M3 x 8 up through its flange into the inserts.",
  "End cap on the end: 4 x M3 x 8 into the inserts in both walls' end faces (it ties the two walls together at the far end). End bin in."])])

sec("7 · Belts and fins", "", [
 st(None, "Drill the belts", ["With the drill jig: a 2 mm hole on the belt's centre line every 61 teeth (122 mm). 10 holes per belt for the 3-bin build (1220 mm loops), 22 per belt for 9 bins (2684 mm loops)."]),
 st("s07_belts", "Fins and belts", [
  "Fins on: M2 x 6 from the tooth side into each fin (mirrored fins on the front belt), silicone square in each face.",
  "Belts round the start idlers and drive pulleys; tension with the two M3 x 20 screws in the post faces."]),
 st("s07a_belts_close", "Fin timing", ["Fin gauge: both fins of a pair must drop into its notches together. If not, loosen one drive pulley's grub, turn it, tighten."])])

sec("8 · Screen pod", "", [
 st(None, "Pi and standoff", [
  "Pi 5 on the back of the display, display ribbon and power jumpers as in the display's box.",
  "GoPro standoff onto the pod cover first, while the cover is empty: 2 x M3 x 12 from inside the cover, through the pad on its back wall, into the standoff's inserts."]),
 st("s08_display", "Display into the cradle", ["Display into the cradle (Pi's port edge up)."]),
 st("s08a_pod", "Converter, cover, mount", [
  "5 V converter on its bosses in the pod cover (2 x M3 x 8), USB-C in.",
  "Pod cover on (4 x M3 x 10). Wall mount flat on the scan module's front wall (2 x M3 x 8 into its inserts), pod onto it (M5 thumbscrew), tilt about 15° back."])])

sec("9 · First power-up", "Follow machine/README.md step 3 (\"Set up and test, one part at a time\") before the first run.", [
 st("s09_done", "Finished machine", [])])

sec("Going from 3 bins to 9", "", [
 st(None, "Steps", [
  "Unplug the end module's cables at the hub and the bay (track motor, end bin's level sensor), take the joint plates off and unbolt the end module.",
  "Bolt bin modules 3-8 on in order (each complete, as in section 5), then the end module back on.",
  "New belts: 2684 mm welded loops with 22 fins each. Longer rails if you cut them short for stage A.",
  "config.yaml: `bins: in_use: 9`. Tools → Test doors, Bin levels."])])

SCREWS = [
 ("M5 x 10 + 2020 T-nut", "18", "42", "every foot (counterbored): base 4, scan 4, each bin module 4, end 2"),
 ("M3 x 20", "2", "2", "start-idler tension (post faces)"),
 ("M3 x 16", "2", "2", "tower to base"),
 ("M3 x 12", "19", "31", "tie bars 2 each, PSU cradles 4 (+ 4 nuts), bay fan 4 (+ 4 nuts), gate 1 (+ jam nut), sheen cap 2, GoPro standoff 2"),
 ("M3 x 10", "20", "20", "motor standoffs 8, pressure bridge 2, hood 4, camera plate 2, pod cover 4"),
 ("M3 x 8", "44", "92", "bay cover 4, tray 2, motors 8, inlet 4, ramp 2, end cap 4, screen mount 2, converter 2, back panels 4 per bin module, joint plates 4 per joint"),
 ("M3 x 6", "1", "1", "belt-home sensor (or an M3 x 8 + washer)"),
 ("M2 x 8", "18", "36", "SKR Pico 4, camera 4, PCA9685 4, per bin module: servo tabs 2 + door lever 1"),
 ("M2 x 6", "22", "52", "servo horn 1 per bin module, fins (20 / 44)"),
 ("M3 x 4 grub + M3 nut", "2", "2", "drive pulleys"),
 ("M3 heat-set insert (5.7 long)", "74", "134", "see section 0"),
]

def md(t):
    t = html.escape(t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    return re.sub(r"`(.+?)`", r"<code>\1</code>", t)

out = []
n = 0
nav = []
for si, (title, intro, steps) in enumerate(S):
    sid = f"sec{si}"
    nav.append(f'<a href="#{sid}">{html.escape(title.split(" · ")[0] if " · " in title else "↔")}</a>')
    out.append(f'<section id="{sid}"><h2>{html.escape(title)}</h2>')
    if intro: out.append(f'<p class="intro">{md(intro)}</p>')
    for s in steps:
        n += 1
        key = f"{si}-{n}"
        out.append(f'<article class="step"><label class="chk"><input type="checkbox" data-k="{key}"><span class="num">{n}</span><h3>{md(s["title"])}</h3></label>')
        if s["warn"]: out.append(f'<p class="warn">⚠ {md(s["warn"])}</p>')
        if s["img"]: out.append(f'<img loading="lazy" src="img/{s["img"]}.jpg" alt="{html.escape(s["title"])}">')
        if s["bullets"]: out.append("<ul>" + "".join(f"<li>{md(b)}</li>" for b in s["bullets"]) + "</ul>")
        out.append("</article>")
    out.append("</section>")
rows = "".join(f"<tr><td>{md(a)}</td><td>{b}</td><td>{c}</td><td>{md(d)}</td></tr>" for a, b, c, d in SCREWS)
out.append(f'<section id="screws"><h2>Every screw</h2><p class="intro">Stage A = the 3-bin machine; 9 bins adds the rest. No M2.5 screws anywhere: the SKR Pico, camera and PCA9685 take M2 x 8 self-tapping into 2.1 mm pilots. If your kit has no M2 x 6, cut M2 x 8s down (side cutters, then run a nut off to clean the thread).</p><div class="tw"><table><tr><th>Screw</th><th>3 bins</th><th>9 bins</th><th>Where</th></tr>{rows}</table></div></section>')
nav.append('<a href="#screws">Screws</a>')

page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MTG Card Sorter: Illustrated Assembly Guide</title>
<meta name="claude:search" content="Step-by-step illustrated assembly guide for a 3D-printed Magic: The Gathering card sorting machine. Each step has a 3D render with the parts being fitted highlighted in orange, the screws and order of work, and a checkbox to tick off. Also called an assembly manual or build instructions.">
<style>
:root{{--bg:#f6f6f3;--fg:#1d1f23;--mut:#5c6068;--card:#fff;--line:#dcdcd6;--acc:#e8660a;--warn:#fff3cd;--warnfg:#6b4e00}}
@media(prefers-color-scheme:dark){{:root{{--bg:#16171a;--fg:#ececea;--mut:#a0a4ab;--card:#202226;--line:#34373d;--acc:#ff8a3d;--warn:#3a3000;--warnfg:#ffe08a}}}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}}
@media (prefers-reduced-motion:reduce){{*,*::before,*::after{{animation:none!important;transition:none!important}}}}
header{{padding:20px 16px 8px;max-width:860px;margin:0 auto}}h1{{font-size:1.5rem;margin:0 0 6px}}header p{{margin:0;color:var(--mut)}}
nav{{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);display:flex;gap:6px;overflow-x:auto;padding:8px 16px;max-width:none}}
nav a{{flex:none;padding:4px 12px;border:1px solid var(--line);border-radius:99px;color:var(--fg);text-decoration:none;background:var(--card);font-size:.9rem}}
main{{max-width:860px;margin:0 auto;padding:0 12px 60px}}section{{scroll-margin-top:52px}}h2{{font-size:1.25rem;margin:28px 4px 8px;color:var(--acc)}}
.intro{{margin:0 4px 10px;color:var(--mut)}}
.step{{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin:0 0 14px}}
.chk{{display:flex;gap:10px;align-items:center;cursor:pointer}}.chk input{{width:22px;height:22px;flex:none;accent-color:var(--acc)}}
.num{{flex:none;min-width:28px;height:28px;border-radius:99px;background:var(--acc);color:#fff;font-weight:700;display:grid;place-items:center;font-size:.85rem}}
h3{{font-size:1.02rem;margin:0;font-weight:650}}.step img{{width:100%;height:auto;border-radius:8px;margin:10px 0 4px;display:block;border:1px solid var(--line)}}
.step ul{{margin:8px 0 2px;padding-left:20px}}li{{margin:5px 0}}code{{background:rgba(127,127,127,.18);padding:1px 5px;border-radius:4px;font-size:.9em}}
.warn{{margin:8px 0 0;background:var(--warn);color:var(--warnfg);padding:6px 10px;border-radius:8px;font-weight:600;font-size:.92rem}}
.step:has(input:checked){{opacity:.55}}.tw{{overflow-x:auto}}table{{border-collapse:collapse;width:100%;font-size:.9rem}}th,td{{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}}
.legend{{display:inline-block;width:12px;height:12px;border-radius:3px;background:#ff8000;vertical-align:-1px}}
</style></head><body>
<header><h1>MTG Card Sorter: assembly guide</h1><p><span class="legend"></span> Orange = the parts that go on in that step. Grey = already fitted. Tick a step when it's done. Sizes in mm. Every cable and route is in WIRING.md; what to print for each stage is in PRINT_PLAN.md.</p></header>
<nav>{"".join(nav)}</nav><main>{"".join(out)}</main>
<script>
(function(){{var s={{}};try{{s=JSON.parse(localStorage.getItem("mtg-asm")||"{{}}")}}catch(e){{}}
document.querySelectorAll("input[data-k]").forEach(function(c){{c.checked=!!s[c.dataset.k];c.addEventListener("change",function(){{s[c.dataset.k]=c.checked;try{{localStorage.setItem("mtg-asm",JSON.stringify(s))}}catch(e){{}}}})}});}})();
</script></body></html>'''
open(os.path.join(HERE, "index.html"), "w").write(page)
print(n, "steps", len(page) // 1024, "KB")
