"""One action = one picture.  Each step: what goes on (parts / screws / inserts / wires) + plain-language text.
Used by render_guide2.py (pictures) and build_guide2.py (page).  Part numbers are the ones on the parts list."""
STEPS = []
SECS = []

def sec(title, intro=""):
    SECS.append(dict(title=title, intro=intro))

def S(title, text, parts=(), screws=(), inserts=(), wires=(), nuts=(), hide=None, ghost=(), solo=None, frame=None,
      az=-35, el=35, dmul=1.0, focus=None, dist=None, warn=None, tool=None, id=None, clip=None, tools=(), need=(), img=None, key=None, gone=()):
    """key: picture name + checkbox name. Leave it out only on the 236 original steps: they are numbered in order (000...,
    n1...), and the ticks people already saved on the page hang on those numbers. Every added step gets its own key.
    gone: part / joint names that come OFF in this step (drawn orange here, not drawn afterwards)."""
    old = sum(1 for t in STEPS if t["box"] != t["key"])
    STEPS.append(dict(key=key or f"{old:03d}", box=key or f"n{old + 1}", gone=list(gone), sec=len(SECS) - 1, title=title, text=list(text), parts=list(parts), screws=list(screws), inserts=list(inserts),
                      wires=list(wires), nuts=list(nuts), hide=hide, ghost=list(ghost), solo=solo, frame=frame, az=az, el=el, dmul=dmul,
                      focus=focus, dist=dist, warn=warn, tool=tool, clip=clip, tools=list(tools), need=list(need), img=img))

# part-name groups hidden from pictures until they are fitted (they hide the work)
HOODS = ["hood", "hood_lid", "led_channel_f", "led_channel_b", "sheen_cap", "camera", "camera_plate", "v_cam_pcb"]
POD = ["screen_cradle", "screen_block", "pod_cover", "pod_standoff", "conv5", "mount_wall_gap"]
TOWER = ["raw_tower", "gate_plate"]
NOHOOD = HOODS + POD
RAILS = ["rail_-62", "rail_62", "rail2"]

import os, json as _json
_CUTS = _json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cuts.json")))
_RUNS = {r["cable"]: r for r in _CUTS["runs"]}
def cab(prefix):
    """one line of real numbers from cad/wiring.py: run length, and how long to cut / what to use"""
    r = [v for k, v in _RUNS.items() if k.startswith(prefix)][0]
    if r["have"] is None:
        cut = f"cut each wire {r['need']} mm ({r['need'] / 25.4:.1f} in)"
    else:
        cut = f"the {r['have']} mm ({r['have'] / 25.4:.1f} in) cable you have is long enough"
    return f"Run {r['run']} mm ({r['run'] / 25.4:.1f} in) along the route; {cut}. Use: {r['use']}."
SHAFT = {k: round(v, 1) for k, v in _CUTS["shafts"].items()}
BUS_SLEEVE = _CUTS["sleeves"]["bin_bus"]["cut"]

TU_L, A_DX, A_DY = (_CUTS["takeup"][k] for k in ("module_l", "a_dx", "a_dy"))   # where the drive sat in the end module, against where it ends up
FINS_A = [f"fin_{sg}_{k}" for sg in (1, -1) for k in range(22)]
FINS_B = [f"finB_{sg}_{k}" for sg in (1, -1) for k in range(25)]

def shifted(name, dx):
    return (name, dx)


# ====================================================================================================== A
sec("A · Cut and prepare everything first",
    "Everything that has to be cut is cut here, before any assembly, so every later step starts with finished parts. The only things cut later are wire, wire sleeve and heat-shrink, at the step that needs them (lengths come from cad/wiring.py, run length plus 15 % slack).")
S("Cut the three aluminum rails", [
    "Measure with the tape measure and mark each cut line all the way round the 2020 aluminum extrusion with the marker. Cut square with a hacksaw (or a miter saw with a metal blade).",
    "Cut: back rail 1522 mm (59.9 in; the last 60 mm / 2.4 in carries the 9-bin take-up module), second back rail 976 mm (38.4 in), front rail 355 mm (14 in), and one 55 mm (2.2 in) piece that goes under the take-up module's front foot. A 3-bin machine only needs the first 3 modules' worth of rail, but cutting the full lengths now saves doing it again when you add bins.",
    "One 1000 mm stick is shorter than the back rail: join two sticks end to end with 2020 joining plates (SeekLiny) and screws.",
    "Deburr both ends of every cut with the flat file and clear the chips out of the slots with a small screwdriver."],
  parts=["rail_-62", "rail_62", "rail2"], hide=NOHOOD + TOWER, az=-30, el=40, focus=(680, 0, 10), dist=1900,
  tools=["hacksaw (or miter saw with metal blade)", "tape measure", "marker", "flat file"], need=["2020 aluminum extrusion, 1000 mm sticks (Coavoo)", "2020 joining plates (SeekLiny)"])
S("Cut the steel shafts", [
    f"Cut these pieces from the 5 mm x 300 mm steel rods (MewuDecor): feed shaft {SHAFT['shaft_feed']} mm ({SHAFT['shaft_feed'] / 25.4:.2f} in), exit shaft {SHAFT['shaft_exit']} mm ({SHAFT['shaft_exit'] / 25.4:.2f} in), drive shaft for the end module {SHAFT['shaft_track']} mm ({SHAFT['shaft_track'] / 25.4:.2f} in), pressure-roller axle {SHAFT['shaft_pressure']} mm ({SHAFT['shaft_pressure'] / 25.4:.2f} in), and four idler stubs of {SHAFT['idler_stub_b']} mm ({SHAFT['idler_stub_b'] / 25.4:.2f} in): two for the start idlers, two for the 9-bin take-up module. These lengths are measured from the CAD model.",
    "Suggested cutting plan (a saw cut eats about 2 mm): rod 1 = feed shaft + exit shaft (about 255 mm of 300). Rod 2 = drive shaft + pressure axle + 4 stubs (about 270 mm of 300).",
    "Mark with the marker, clamp the rod in a vise (rag or soft jaws so it isn't scored), and cut with a hacksaw or a rotary tool with a cut-off wheel. Check each piece with the calipers."],
  solo=["shaft_feed", "shaft_exit", "shaft_track", "shaft_pressure", "idler_stub_b", "idler_stub_f"], az=-20, el=35, dmul=1.5,
  tools=["hacksaw or rotary tool with cut-off wheel", "vise", "calipers", "marker"], need=["2 x steel rod 5 mm x 300 mm (MewuDecor)"])
S("Deburr the shaft ends", [
    "File or grind a small chamfer on both ends of every rod and remove the burr, so the rods slide through the bearings, rollers and pulleys without catching.",
    "Test each rod: it must slide into a 625-2RS bearing by hand.",
    "Optional: file a short flat (about 2 mm wide, 8 mm long) where a grub screw will land. This is not in the CAD; it just makes the grub screws hold better. The feed and exit shafts each carry a roller and a pulley, the drive shaft carries two pulleys, and the pressure axle carries one roller."],
  solo=["shaft_feed", "shaft_exit", "shaft_track", "shaft_pressure", "idler_stub_b", "idler_stub_f"], az=-20, el=35, dmul=1.5,
  tools=["flat file", "calipers"], need=["a 625-2RS bearing to test the fit"])
S("Drill the GT2 track belts", [
    "This is for the 3-bin machine's 1220 mm (48 in) loops. The 9-bin machine's 3000 mm (118.1 in) loops use a different jig and spacing; they have their own step in section S.",
    "Press a straight run of the 10 mm belt into the belt drill jig, teeth down on the ridges, and tape it. Drill a 2 mm hole through each of the jig's two guide holes with the pin vise: by hand, not a power drill. They are 61 teeth (122 mm / 4.8 in) apart, on the belt's center line.",
    "Slide the belt along until the jig's first hole sits over the last hole you drilled, drill the next one, and go on round the loop: 10 holes per belt, two belts. Trim burrs with the hobby knife."],
  parts=["belts"], hide=NOHOOD + TOWER, az=-30, el=38, focus=(700, 0, 215), dist=1700,
  tools=["belt drill jig, 122 mm (printed, no notches)", "2 mm drill bit in a pin vise", "hobby knife"], need=["2 x GT2 belt loop, 10 mm wide, 1220 mm"])
S("Cut the braided sleeves", [
    f"The CAD has no sleeve length; these lengths are my recommendation, worked out from the wire routes. Seal every cut end with a lighter (the braid melts together) or tape.",
    f"Pi loom sleeve: 200 mm (7.9 in) of 1/4 in braided sleeve (Alex Tech). The loom hangs free 123 mm between the pod's bottom notch and the bay-cover slot; the sleeve covers that plus about 35 mm each side.",
    f"Bin-bus sleeve: {BUS_SLEEVE} mm ({BUS_SLEEVE / 25.4:.1f} in). The trunk runs inside the back wire channel (channel is 28 mm tall) for about 462 mm to the window of module 2's back panel, where the five boards sit; the rest of the run (bay end and board end) stays bare. Leave the sleeves on the spool end for now: slide each one onto its wires BEFORE you put a connector or solder joint on the far end (section B).",
    "Everything else (door servos, beam sensors, distance sensors, motor cables) uses ready-made cables that stay bare; they are pushed into the channel one at a time."],
  tools=["scissors", "lighter", "tape measure"], need=["1/4 in braided sleeve (Alex Tech)"], img="wiring/4-bin-hub.png")

S("Snap the print-only rib out of the servo brackets", [
    "Every bin module's back wall (8 for the 9-bin machine) is printed with a thin rib, 0.9 mm (0.035 in), standing in the middle of the servo bracket's pocket. It only holds the pocket's roof up while it prints.",
    "Grip it with needle-nose pliers, twist, and pull it out. Shave off what's left with the hobby knife: the servo has to slide in flat.",
    "Leave the two small bosses behind the bracket alone. The servo's M2 screws thread into them."],
  parts=["rib_servo"], solo=["bin_side_back_0"], az=-38, el=22, key="rib_servo", focus=(462, 37, 176), dist=150, warn="Do this before the servo goes in: it doesn't fit with the rib there.",
  tools=["needle-nose pliers", "hobby knife"])
S("Snap out the other print-only ribs", [
    "Bin module front walls: one 0.9 mm (0.035 in) rib in each break-beam sensor pocket, on the outside face.",
    "Towers: five thin ribs in the card slot at the foot of the exit wall. The slot must be clear.",
    "End module front wall: a 0.2 mm (0.008 in) skin closes the shaft hole at the bottom of the bearing seat. Cut it out with the hobby knife before you press the 625 bearing in."],
  parts=["rib_sensor"], solo=["bin_side_front_0"], az=-25, el=20, key="rib_sensor", focus=(416, -52, 183), dist=170,
  tools=["needle-nose pliers", "hobby knife"], need=["tower and end module front wall (3D printed)"])

sec("B · Wiring you do at the bench",
    "Everything here is done on the bench, before the machine exists, so you never solder inside a tight space. Wire work during the build (plugging in, pushing into channels) comes later at the step that needs it.")
S("Solder headers on the distance sensors", [
    "Each bin gets a time-of-flight distance sensor (Pololu VL53L1X carrier #3415): 3 for the 3-bin build, 9 in all.",
    "Solder a 4-pin 0.1 in header onto VIN, GND, SDA and SCL (short pins down through the board). Leave XSHUT and GPIO1 empty: each sensor sits alone on its own multiplexer channel.",
    "Check with the multimeter that no two neighboring pins are bridged."],
  solo=["tof_0"], az=-30, el=35, dmul=2.0, tools=["soldering iron and solder", "multimeter"], need=["VL53L1X carrier (Pololu #3415)", "4-pin 0.1 in header"])
S("Distance-sensor jumper sets", [
    "For each bin make a set of four jumper wires, VIN red, GND black, SDA blue, SCL yellow, chained from 50 cm (20 in) female-female/male-female jumpers (EDGELEC kit). The number of 50 cm pieces per bin is in the cable table: bin 1: 2, bin 2: 1, bin 3: 2, bin 4: 2, bin 5: 2 (longer for bins 6-9, see WIRING.md).",
    "Tape each set together every 15 cm and put a bin-number label on it. Push each set onto its sensor's header now."],
  solo=["tof_0", "tof_1"], az=-30, el=35, dmul=2.0, tools=["tape", "marker"], need=["jumper wires 50 cm (EDGELEC kit)"])
S("Break-beam leads: extension cables", [
    "Each bin has an infrared break-beam pair (Adafruit 2168): an emitter (red, black) and a receiver (red, black, signal), each with 25 cm (10 in) leads that end in bare wire.",
    "The parts list says 'Dupont crimped on the leads' but it has no crimper in it. My proposal (not in the original BOM): cut the female plug off a servo extension cable (ACEIRMC, 30 / 50 / 100 cm packs) and solder its wires onto the beam leads (red to red, black to black, signal to signal), then cover each joint with heat-shrink. Check each joint with the multimeter.",
    "Which extension each bin needs is in the cable table: the extra length is listed in each bin's 'beam emitter' and 'beam receiver' wire steps (bin 1: emitter +30 cm, receiver +50 cm; bin 2: emitter none, receiver +30 cm; and so on up to +100 cm). Do all of them now."],
  solo=["beam_tx_0", "beam_rx_0"], az=-30, el=35, dmul=2.0,
  tools=["soldering iron and solder", "wire strippers", "multimeter", "heat-shrink and lighter"], need=["break-beam pairs (Adafruit 2168)", "servo extension cables (ACEIRMC)"])
S("Pi loom: USB cable and I2C jumpers", [
    "Slide the 200 mm braided sleeve onto the USB-A to USB-C data cable (50 cm / 20 in) from the USB-C end, together with three 40 cm (16 in) female-female jumpers: blue (SDA), yellow (SCL), black (GND). Center the sleeve with about 150 mm of cable sticking out each side.",
    "The jumpers' Pi ends go on header pins 3 (SDA), 5 (SCL) and 9 (GND) later, in the pod section. Pin 1 is the corner pin with the square pad.",
    cab("USB to the motor board") + " " + cab("I2C to the bay junction")],
  img="wiring/3-pi5.png", tools=["tape"], need=["USB-A to USB-C cable, 50 cm", "3 x female-female jumper, 40 cm: blue, yellow, black", "braided sleeve, 200 mm (from the previous section)"])
S("Bin-bus trunk and its sleeve", [
    f"Cut 4 wires of 22 AWG silicone wire (Tuofeng): red (6 V), black (GND), blue (SDA), yellow (SCL), each {_RUNS['Bin bus (6 V, GND, SDA, SCL)']['need']} mm ({_RUNS['Bin bus (6 V, GND, SDA, SCL)']['need'] / 25.4:.1f} in).",
    "Twist SDA with GND and SCL with GND (about one twist every 2 cm) to cut noise on the I2C pair.",
    f"Slide the {BUS_SLEEVE} mm braided sleeve onto the bundle now, about 120 mm in from one end (that end goes to the bay), while both ends are still bare. Strip 5 mm from each end and tin the ends with solder.",
    "Connectors and splices come later: at the bay junction, and at the five boards on module 2's back panel."],
  img="wiring/4-bin-hub.png", tools=["wire strippers", "flush cutters", "soldering iron and solder"], need=["22 AWG silicone wire: red, black, blue, yellow", f"braided sleeve, {BUS_SLEEVE} mm"])
S("5 V converter leads", [
    "The 24 V to 5 V USB-C converter has its own red and black input leads. Solder a pair of 22 AWG red and black wires to them (solder + heat-shrink): " + cab("24 V -> 5 V") + " Cut the wire to length when you run it (the pod section); for now just splice a short stub (about 100 mm).",
    "Short check: multimeter continuity between red and black must read open."],
  parts=["conv5"], solo=["conv5"], az=-35, el=35, dmul=2.0, tools=["soldering iron and solder", "heat-shrink", "multimeter"], need=["24 V to 5 V USB-C converter", "22 AWG red + black wire"])
S("Mains inlet leads", [
    "The mains inlet (3Dman, B07RQV2NPN) comes with its own 18 AWG leads: " + cab("Mains"),
    "Strip 8 mm from each lead and crimp a wire-end ferrule on each (ferrule crimper kit, SOMELINE). Identify live (L), neutral (N) and earth by the inlet's markings, not by color alone."],
  parts=["iec_inlet"], solo=["iec_inlet"], az=-35, el=35, dmul=2.0, tools=["wire strippers", "ferrule crimper"], need=["mains inlet (3Dman)", "ferrules"], warn="Not connected to anything yet.")

# ====================================================================================================== 0
sec("C · Heat-set inserts",
    "Press every M3 heat-set insert (Ruthex M3 x 5.7) into the printed parts first, with the soldering iron (Pinecil) and its insert tip. "
    "Straight in, flush or 0.2 mm (0.008 in) below the surface. Let each part cool before you handle it. Brass dots in the pictures are the inserts.")
S("Inserts in the feeder base (14)", [
    "Heat-set insert (Ruthex M3 x 5.7), 14 in the feeder base: 2 for the tower screws (hopper floor), 4 for the bay cover (front, beside the window), 4 for the feed-motor standoff (back wall), 2 on the post tops, 2 tray hold-downs (inside the bay).",
    "Soldering iron (Pinecil) with the insert tip, straight down, stop when the insert is flush."],
  inserts=["tower thumb screws", "bay cover", "feed-motor standoff -> base", "pressure bridge -> post tops", "electronics tray hold-downs"],
  solo=["feeder_base"], az=-35, el=40, dmul=1.15)
S("Inserts in the start-idler sliders and the gate", [
    "1 heat-set insert in the hopper-side face of each idler slider (2 sliders).",
    "1 heat-set insert in the top of the gate plate."],
  inserts=["start idler tension (front)", "start idler tension (back)", "gate adjust screw (gate hangs on it)"],
  solo=["idler_slider_back", "idler_slider_front", "gate_plate"], az=-35, el=35, dmul=1.6)
S("Inserts in the scan module's back wall (7)", [
    "7 heat-set inserts: 4 for the mains inlet plate, 2 in the wall top for the hood feet, 1 under the back strip for the belt-home sensor."],
  inserts=["inlet plate", "belt-home sensor board"], solo=["scan_side_back"], az=170, el=30)
S("Inserts in the scan module's front wall (4)", [
    "4 heat-set inserts: 2 in the wall top for the hood feet, 2 on the outer face for the screen mount."],
  inserts=["screen wall mount"], solo=["scan_side_front"], az=-35, el=30)
S("Inserts in the bin-module walls and tie bar", [
    "Back wall: 4 around the window for the back panel, 2 on the outer face for the joint plates. Front wall: 2 for the joint plates. Tie bar: 1 in each end boss.",
    "Do this for every bin module (1 to 8)."],
  inserts=["bin 1: back panel", "bin 1: tie bar (both walls)"], solo=["bin_side_back_0", "bin_side_front_0", "tie_bar_0"], az=150, el=25, dmul=1.2)
S("Inserts in the end module (9)", [
    "End wall, back: 4 for the track-motor standoff, 2 under the strip for the ramp, 1 joint plate, 2 for the end cap. Front wall: 1 joint plate, 2 for the end cap."],
  inserts=["track-motor standoff -> end wall", "end ramp flange -> back strip"], solo=["end_side_back", "end_side_front"], az=150, el=30, dmul=1.2)
S("Inserts in the hood, camera plate, screen cradle and pod parts", [
    "Hood: 2 for the sheen cap (back bosses). Camera plate: 2 in the tabs. Screen cradle: 4 in the ears. Pod cover: 2 for the 5 V converter. GoPro standoff: 2 in the face that meets the pod.",
    "Total: 74 inserts for the 3-bin machine, 146 for the full 9-bin machine (12 of them are in the take-up module, section S)."],
  inserts=["sheen cap", "GoPro standoff -> pod cover (from inside the pod)"], solo=["hood", "pod_standoff", "camera_plate", "screen_cradle"], az=-35, el=30, dmul=1.6)

# ====================================================================================================== 1
sec("D · Frame", "The rails are 2020 aluminum extrusion. Everything bolts to them with M5 x 10 screws into T-nuts.")
S("Lay out the three rails", [
    "Lay the three rails you cut in section A on the bench, slots up: the back rail and the front rail 124 mm (4.9 in) apart center to center, and the second back rail between them in the middle section. The pictured rails are the full 9-bin length."],
  parts=RAILS, hide=NOHOOD + TOWER, az=-30, el=40, focus=(680, 0, 10), dist=1900, need=["the 3 cut rails from section A"])
S("Drop in the M5 T-nuts", [
    "Slide 2 T-nuts (2020 T-nut from the M5 kit) into the top slot for every foot you'll bolt down. The brass markers show where they go for the feeder base.",
    "Feet are counterbored, so the screw is always M5 x 10."],
  parts=[], nuts=["feeder base -> rails"], hide=NOHOOD + TOWER, az=-30, el=45, focus=(75, 0, 20), dist=520)

# ====================================================================================================== 2
sec("E · Feeder base", "The base holds the hopper, the feed roller, the electronics bay and two sensors. The order matters here: the hall sensors go in before the tray.")
S("Set the feeder base on the rails", [
    "Set the feeder base on the front rail (355 mm) and the back rail. Leave it loose; you bolt it down in a moment."],
  parts=["feeder_base"], hide=NOHOOD + TOWER, az=-35, el=30, focus=(75, 0, 130), dist=560)
S("Bolt the feeder base down", [
    "4 x M5 x 10 socket cap screws (M5 kit) through the counterbored feet into the T-nuts.",
    "Use a 4 mm hex key. Snug, not crushing."],
  screws=["feeder base -> rails"], hide=NOHOOD + TOWER, az=-35, el=40, focus=(75, 0, 40), dist=420)
S("Hall sensors (tower ID) into their pockets", [
    "Take both hall effect sensors (A3144). Bend each one's legs down 90 degrees right at the body.",
    "Lettered face up, legs down the 3 mm hole, body flat in its 6.2 mm (0.24 in) pocket under the front of the hopper (sensor 1) and the back of the hopper (sensor 2). A drop of CA glue under each.",
    "From the bay below, push a 30 cm (12 in) female-female jumper onto each of the 6 legs, then slide a short piece of heat-shrink over each joint and shrink it. " + cab("Tower-ID hall sensor 1")],
  parts=["hall_leads"], wires=["Tower-ID hall sensor 1", "Tower-ID hall sensor 2"], ghost=["feeder_base"], hide=NOHOOD + TOWER, az=-55, el=55, focus=(9, 0, 190), dist=230,
  warn="Do this before the electronics tray goes in: afterwards you can't reach under the floor.",
  tools=["lighter or heat gun", "CA glue"], need=["2 x hall effect sensor (A3144)", "6 x female-female jumper wire, 30 cm", "heat-shrink tubing"])
S("Bearings", [
    "Press two 685ZZ bearings into the inner ribs (front and back rib) and one 625-2RS bearing into the back wall's seat, from the outside. Press the exit shaft's two 625-2RS bearings into the wall slots (one each wall; they slide a little for belt tension). Press each in square with the flat of a bolt head or a vise.",
    "Check each bearing spins freely."],
  parts=[], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-40, el=35, focus=(110, 0, 195), dist=360, tools=["bolt or vise to press bearings"], need=["2 x 685ZZ bearing", "3 x 625-2RS bearing"],
  warn="Bearings first: the shafts pass through them, so they go in before the rollers and pulleys.")
S("Feed roller: O-rings, then in from above", [
    "Stretch 3 nitrile O-rings (23 x 16 x 3.5 mm) into the grooves of the feed roller on the bench.",
    "Lower the roller straight down through the opening in the hopper floor, between the two ribs, with its bore lined up with the bearings. It is only held loosely until the shaft goes through it."],
  parts=["feed_roller"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-40, el=35, focus=(95, 0, 195), dist=320,
  warn="The roller goes in BEFORE the shaft. With the shaft in, the roller cannot reach its place.", need=["feed roller (printed)", "3 x O-ring 23 x 16 x 3.5 mm"])
S("Exit roller: O-rings, then in from above", [
    "Stretch 2 O-rings (23 x 16 x 3.5 mm) onto the exit roller and lower it straight down into its opening between the walls, shaft not in yet."],
  parts=["exit_roller"], hide=NOHOOD + TOWER, ghost=["feeder_base", "feed_roller"], az=-40, el=35, focus=(125, 0, 195), dist=320, need=["exit roller (printed)", "2 x O-ring 23 x 16 x 3.5 mm"])
S("Exit pulley: in through the bay window", [
    "Take a 20-tooth GT2 pulley (5 mm bore). Turn it so its grub screw faces the front, where you can reach it later. Slide it straight in from the front of the base, at its own final height, to its place beside the exit roller. It sits loose for now; the electronics tray stays out until later.",
    "Checked in the CAD: with both rollers already in, this pulley moves straight in and out the front with nothing in the way."],
  parts=["loop_pulleys_122"], hide=NOHOOD + TOWER, ghost=["feeder_base", "feed_roller", "exit_roller"], az=-60, el=-15, focus=(136, -47, 194), dist=300,
  need=["2 x GT2 pulley 20-tooth, 5 mm bore (WINSINN)"], warn="The picture shows both pulleys at their final spot; the other one is fitted in the next step.")
S("Feed pulley: in through the bay window, then up", [
    "Take the second 20-tooth GT2 pulley (grub screw facing the front). It cannot go straight in at its final height: the CAD shows it is blocked there. Bring it in from the front about 105 mm (4.1 in) lower than its final height, then lift it straight up into its place beside the feed roller.",
    "Put the GT2 belt loop (6 mm wide, 122 mm) over both pulleys while you can still reach them from the window. The belt is not in the CAD, so this step is reasoned, not checked; if it is awkward, put the loop on before the feed pulley goes up."],
  parts=["loop_pulleys_122"], hide=NOHOOD + TOWER, ghost=["feeder_base", "feed_roller", "exit_roller"], az=-60, el=-15, focus=(115, -47, 194), dist=320, need=["GT2 belt loop 6 mm x 122 mm"])
S("Feed shaft: push it in from the back", [
    f"Take the feed shaft ({SHAFT['shaft_feed']} mm). Push it in from the BACK of the machine: through the back wall's 625-2RS bearing, the back rib's 685ZZ bearing, the feed roller, the front rib's bearing and the front pulley. The back end sticks out behind the back wall for the coupler.",
    "Check that the roller is centered and the pulley lines up with the exit pulley (the loop must run straight).",
    "Tighten the grub screws (M3 x 4) on the roller (from above, through the floor opening) and on the pulley (through the bay window) with the ball-end hex key."],
  parts=["shaft_feed"], hide=NOHOOD + TOWER, ghost=["feeder_base", "feed_roller", "loop_pulleys_122"], az=150, el=30, focus=(95, 10, 195), dist=400,
  tools=["2 mm ball-end hex key"], need=["feed shaft (cut in section A)", "2 x M3 x 4 grub screw"], warn="Tighten the pulley's grub screw now. Later it is only reachable through the bay window.")
S("Exit shaft: push it in from the back", [
    f"Take the exit shaft ({SHAFT['shaft_exit']} mm). Push it in from the back through the back wall's bearing, the exit roller and the exit pulley, ending in the front wall's bearing.",
    "Tighten the grub screws on the exit roller (from above) and exit pulley (through the bay window). Slide the exit bearings away from the feed shaft (toward +X) until the belt loop is snug, no flap."],
  parts=["shaft_exit"], hide=NOHOOD + TOWER, ghost=["feeder_base", "exit_roller", "loop_pulleys_122"], az=150, el=30, focus=(115, 10, 195), dist=400,
  tools=["2 mm ball-end hex key"], need=["exit shaft (cut in section A)", "2 x M3 x 4 grub screw"])
S("Feed-motor standoff", [
    "Use the 39 mm (1.54 in) long standoff. The first ones printed were 30 mm (1.18 in): on those the motor's own 24 mm (0.94 in) shaft runs into the feed shaft before the motor sits down.",
    "Hold the standoff against the back wall at the end of the feed shaft and fasten it with 4 x M3 x 10 screws into the heat-set inserts. The upper two go into the tab above the hopper floor."],
  parts=["motor_standoff_feed"], screws=["feed-motor standoff -> base"], hide=NOHOOD + TOWER, az=150, el=30, focus=(95, 90, 160), dist=330)
S("Shaft coupler on the feed shaft", [
    "Slide the 5 mm to 5 mm flexible coupler in through the round hole in the standoff's outer plate and onto the end of the feed shaft, so about half of it (12 mm / 0.5 in) sits on the shaft. Leave its two set screws loose.",
    "The coupler has to be on the shaft BEFORE the motor, because the motor's shaft would block the access."],
  parts=["coupler_feed"], hide=NOHOOD + TOWER, ghost=["motor_standoff_feed"], az=130, el=25, focus=(95, 62, 192), dist=250, need=["5 mm to 5 mm coupler"], warn="Coupler before motor.")
S("Feed motor on the standoff", [
    "Place the NEMA 17 stepper motor (StepperOnline 17HS19-2004S1) on the standoff, shaft pointing into the base and entering the coupler.",
    "4 x M3 x 8 screws into the motor's threaded holes. The heads sit inside the standoff: use an L-shaped hex key through its open top or bottom."],
  parts=["nema_feed"], screws=["feed motor -> standoff"], hide=NOHOOD + TOWER, az=150, el=25, focus=(95, 90, 190), dist=330)
S("Tighten the coupler", [
    "Tighten both coupler set screws through the standoff's open top. Spin the coupler by hand: it must not wobble."],
  parts=[], hide=NOHOOD + TOWER, ghost=["motor_standoff_feed", "nema_feed"], az=130, el=45, focus=(95, 62, 192), dist=250, tools=["2 mm hex key"])
S("Start idler sliders", [
    "Drop an idler slider into the pocket in the top of each post (back and front), heat-set insert toward the hopper."],
  parts=["idler_slider_back", "idler_slider_front"], hide=NOHOOD + TOWER, az=-40, el=45, focus=(133, 0, 235), dist=300)
S("Start idler pulley (back post)", [
    "Put two 685ZZ bearings into the idler pulley and hold it between the posts from above, lined up with the slider hole. The rod is NOT in yet: the pulley goes in first."],
  parts=["idler_b"], hide=NOHOOD + TOWER, az=-40, el=40, focus=(133, 30, 225), dist=230, need=["idler pulley (printed)", "2 x 685ZZ bearing"])
S("Idler rod (back post)", [
    "Push a 23.2 mm piece of 5 mm rod in from OUTSIDE the post: through the outer slot, the slider (press fit: a vise or a few light taps), the pulley's bearings and the inner slot."],
  parts=["idler_stub_b"], hide=NOHOOD + TOWER, az=-40, el=35, focus=(133, 40, 225), dist=230)
S("Tension screw (back post)", [
    "M3 x 20 screw from the post's hopper-side face (X 115) into the slider's insert. Snug for now; you tension the belt with it later."],
  parts=[], screws=["start idler tension (back)"], hide=NOHOOD + TOWER, az=-40, el=30, focus=(125, 30, 230), dist=210)
S("Start idler pulley and rod (front post)", [
    "Same on the front post: two 685ZZ bearings in the pulley, pulley down between the posts from above, then the 23.2 mm rod in from outside."],
  parts=["idler_f", "idler_stub_f"], hide=NOHOOD + TOWER, az=-40, el=35, focus=(133, -40, 225), dist=240)
S("Tension screw (front post)", [
    "M3 x 20 screw from the front post's hopper-side face into the front slider's insert."],
  parts=[], screws=["start idler tension (front)"], hide=NOHOOD + TOWER, az=-40, el=30, focus=(125, -30, 230), dist=210)
S("Card-clear sensor", [
    "Push the reflective IR sensor module (TCRT5000) into its pocket under the floor. Its window must be clear.",
    "It tells the machine when a card has left the feeder."],
  parts=["card_clear_tcrt"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-35, el=55, focus=(124, -22, 195), dist=210)
S("Motor board on the electronics tray", [
    "Put the motor board (BIGTREETECH SKR Pico v1.0) on the tray's 4 bosses.",
    "4 x M2 x 8 screws, self-tapping through the board's 2.7 mm holes into the bosses (no nuts)."],
  parts=["electronics_tray", "skr", "v_skr_pcb"], screws=["SKR Pico -> tray bosses (M2 self-tapping)"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-35, el=55, focus=(60, 0, 55), dist=330)
S("Slide the tray into the bay", [
    "Slide the tray in through the front window (the tray is 122 mm wide, the window 126 mm) onto the two ledges.",
    "Hold it with 2 x M3 x 8 screws into the ledge inserts at the front corners."],
  screws=["electronics tray hold-downs"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-35, el=35, focus=(60, 0, 60), dist=400)
S("6 V step-down for the door servos", [
    "Stick the 24 V to 6 V step-down module (YRDZXG, B0CSPKLF98) on the bay's left inner wall with foam tape (Scotch-Mount) and a zip tie."],
  parts=["conv6"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-60, el=35, focus=(11, 18, 105), dist=260)

# ---- wiring of the bay
sec("F · Wiring the bay", "The Mean Well power supply goes in on the next page of work; the 24 V wires that start there are drawn here so you can see where they will go. Every cable and its length is in WIRING.md. Wire colors: cyan = the cable you're adding now, brown = already on.")
S("Feed motor cable to the motor board", [
    "Plug the motor's own 1 m (39 in) 4-pin cable into the X driver on the motor board (BIGTREETECH SKR Pico). Coil the extra length in the bay."],
  wires=["Feed motor"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=150, el=30, focus=(70, 85, 90), dist=360)
S("Card-clear sensor to X-STOP", [
    "30 cm female-female jumpers: card-clear sensor (TCRT5000) 3.3 V, GND, signal to the X-STOP header on the motor board."],
  wires=["Card-clear sensor"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-35, el=40, focus=(80, -10, 90), dist=330)
S("Hall sensors to Z-STOP and E0-STOP", [
    "Hall effect sensors (A3144): signal and GND to Z-STOP (sensor 1) and E0-STOP (sensor 2). Their 5 V comes from the 5 V pin of the probe header.",
    "Heat-shrink each leg."],
  wires=["Tower-ID hall sensor 1", "Tower-ID hall sensor 2"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-35, el=45, focus=(60, -10, 110), dist=330)
S("Bay cover with its fan", [
    "30 mm 24 V fan (WINSINN 30 mm) on the bay cover: 4 x M3 x 12 screws with 4 M3 nuts.",
    "Cover onto the base front: 4 x M3 x 8 screws into the inserts."],
  parts=["bay_cover", "bay_fan"], screws=["bay cover"], wires=["Bay fan"], hide=NOHOOD + TOWER, az=-35, el=25, focus=(75, -60, 90), dist=420)
S("Pressure bridge: shaft and roller", [
    "Top roller on a 40 mm piece of 5 mm rod (grub screw on the flat). A shaft collar (5 mm) outside each hanger.",
    "Drop the axle into the bridge's slots."],
  parts=["shaft_pressure", "exit_roller_top"], hide=NOHOOD + TOWER, az=-35, el=30, focus=(135, 0, 232), dist=300)
S("Pressure bridge on the post tops", [
    "Set the bridge on the post tops: 2 x M3 x 10 screws.",
    "The roller rests on the exit roller and lifts freely. Optional: a small O-ring from each axle end to the hook under the slot for more grip."],
  parts=["pressure_bridge"], screws=["pressure bridge -> post tops"], hide=NOHOOD + TOWER, az=-35, el=35, focus=(135, 0, 232), dist=300)
S("Tower: magnets", [
    "Press 6 x 3 mm magnets (SRENMSMT 6 x 3) into the skirt pockets with a flat bolt head, south pole down.",
    "Raw tower = front pocket only, single-sleeved = back, double = both."],
  parts=["raw_tower"], hide=NOHOOD + ["gate_plate"], az=-35, el=30, focus=(70, 0, 280), dist=620)
S("Gate on the tower", [
    "Silicone pad (1.5 mm silicone sheet) under the gate's foot. Slide the gate up into its track from below (tower off the machine).",
    "M3 x 12 cap screw down through the boss into the gate's insert, then an M3 nut on top as a jam nut. The gate hangs on the screw: turn it to set the gap, lock the nut."],
  parts=["gate_plate"], screws=["gate adjust screw (gate hangs on it)"], hide=NOHOOD, az=-35, el=30, focus=(70, 0, 235), dist=330)
S("Tower onto the base", [
    "Set the tower on the hopper floor and fit its 2 x M3 x 16 cap screws.",
    "Gate gap at the foot's exit end: raw cards 0.45 mm, single-sleeved 0.70 mm, double-sleeved 0.85 mm."],
  screws=["tower thumb screws"], hide=NOHOOD, az=-35, el=30, focus=(70, 0, 200), dist=520)

# ====================================================================================================== scan
sec("G · Scan module", "This is the middle section with the camera hood. The power supply goes in before the module goes next to the feeder base.")
S("Scan module sides on the rails", [
    "Set the two scan sides on the rails against the feeder base."],
  parts=["scan_side_front", "scan_side_back"], hide=NOHOOD + TOWER, az=-35, el=32, focus=(255, 0, 130), dist=800)
S("PSU cradle (front wall)", [
    "Drop an M3 nut into the slot in the cradle's end tab. Hold the cradle between the walls and screw it to the front wall, low (Z 40): M3 x 12 screws."],
  parts=["psu_cradle_186"], screws=["PSU cradles (front, M3 nut in the cradle)"], hide=NOHOOD + TOWER + ["scan_side_front"], az=-30, el=25, focus=(245, 0, 85), dist=520)
S("PSU cradle (back wall)", [
    "Same on the back wall, high (Z 135, above the inlet plate): 2 x M3 x 12 into the nuts."],
  parts=["psu_cradle_292"], screws=["PSU cradles (back, M3 nut in the cradle)"], hide=NOHOOD + TOWER + ["scan_side_front"], az=-30, el=25, focus=(245, 0, 85), dist=520)
S("Power supply onto the cradles", [
    "Slide the Mean Well LRS-100-24 power supply in from the open +X end (the end toward the bins), terminals toward the feeder base, vented cover facing the back of the machine. It rides in over the cradles. Checked in the CAD: it slides in cleanly with the feeder base already bolted down.",
    "A zip tie round the supply and each cradle's base."],
  parts=["psu", "psu_body"], hide=NOHOOD + TOWER + ["scan_side_front"], az=-30, el=25, focus=(245, 0, 85), dist=520, warn="The PSU only goes in from the +X end, and only before the scan floor, tie bar 0 and the hood are on.")
S("Mains inlet into its plate", [
    "Snap the IEC mains inlet with switch and fuse (3Dman, B07RQV2NPN) into the inlet plate. The plate is thinned to 2.5 mm round the cutout for its clips."],
  parts=["inlet_plate", "iec_inlet"], hide=NOHOOD + TOWER, az=170, el=22, focus=(235, 60, 100), dist=430)
S("Inlet plate on the back wall", [
    "4 x M3 x 8 screws through the plate into the back wall's inserts."],
  screws=["inlet plate"], hide=NOHOOD + TOWER, az=170, el=22, focus=(235, 60, 100), dist=430)
S("Mains wiring: inlet to power supply", [
    "Use the inlet's own pre-wired 18 AWG leads with the ferrules you crimped in section B: live (L), neutral (N) and earth to the matching terminals on the Mean Well. Tug each wire once to check it is clamped. " + cab("Mains"),
    "Earth to the power supply's earth screw."],
  wires=["Mains (IEC inlet"], hide=NOHOOD + TOWER + ["scan_side_front"], az=-30, el=35, focus=(250, 30, 100), dist=420, warn="Check twice: L, N, earth. Unplugged while you wire.")
S("24 V to the motor board and the 6 V step-down", [
    "22 AWG silicone wire, red + black, from the PSU +V / -V terminals, through the pass-through into the bay: one pair to the motor board's VIN terminal, one pair to the 6 V step-down's input.",
    "Cut each 22 AWG pair to length: " + cab("24 V -> SKR Pico") + " " + cab("24 V -> 6 V step-down")],
  wires=["24 V -> SKR Pico", "24 V -> 6 V step-down"], hide=NOHOOD + TOWER + ["scan_side_front", "bay_cover"], az=-35, el=35, focus=(150, 0, 80), dist=520)
S("Belt-home sensor", [
    "Reflective IR sensor module (TCRT5000) under the scan module's back strip: M3 x 6 screw into its insert (or M3 x 8 with a washer).",
    "It looks up at the belt fins as they pass about 3 mm (0.12 in) above it."],
  parts=["home_tcrt", "v_home_pcb"], screws=["belt-home sensor board"], hide=NOHOOD + TOWER, az=170, el=-15, focus=(235, 50, 190), dist=240)
S("Scan floor", [
    "Slide the scan floor in from the open +X end, along the ledges on both strips, until it stops against the feeder base. It cannot be lowered from above. No screws.",
    "Tie bar 0 goes at the start of bin module 1."],
  parts=["scan_floor", "tie_bar_0"], hide=NOHOOD + TOWER, az=-30, el=50, focus=(290, 0, 200), dist=520)
S("Bolt the scan module down (front)", [
    "Push the module against the feeder base. 2 x M5 x 10 screws at the front feet into the T-nuts. Add 2 T-nuts per foot first."],
  screws=["scan module -> rails (front)"], hide=NOHOOD + TOWER, az=-35, el=40, focus=(250, -55, 30), dist=380)
S("Bolt the scan module down (back)", [
    "2 x M5 x 10 at the back feet, through the gaps in the wire channel."],
  screws=["scan module -> rails (back)"], hide=NOHOOD + TOWER, az=160, el=40, focus=(250, 55, 30), dist=380)
S("Belt-home sensor wire", [
    "50 cm (20 in) female-female jumper wires from the belt-home sensor (TCRT5000) out of the hole in the back wall, down the back channel to Y-STOP on the motor board."],
  wires=["Belt-home sensor"], hide=NOHOOD + TOWER + ["scan_side_front"], az=160, el=30, focus=(190, 60, 70), dist=520)

# ====================================================================================================== hood
sec("H · Hood, lid and camera")
S("LED strips in their channels", [
    "Press the 24 V COB LED strip (BTF-Lighting, 5000 K) into each aluminum LED channel (Muzata) and click on the diffusers.",
    "Channels onto the front and back ledges inside the hood; join the strips inside along the back."],
  parts=["led_channel_f", "led_channel_b"], hide=["hood_lid", "camera", "camera_plate", "v_cam_pcb"] + POD + TOWER + ["hood"], az=-35, el=45, focus=(290, 0, 230), dist=520)
S("Hood onto the scan module", [
    "Set the hood on the scan module's wall tops. 4 x M3 x 10 screws into the wall-top inserts (X 228 and X 349).",
    "Its right end overhangs bin module 1 by 17 mm (0.7 in) without fixings."],
  parts=["hood"], screws=["hood feet -> wall tops"], hide=["hood_lid", "camera", "camera_plate", "v_cam_pcb"] + POD + TOWER, az=-35, el=30, focus=(290, 0, 250), dist=700)
S("Sheen LED cap", [
    "A 50 mm piece of the COB LED strip in the sheen cap. Cap onto the hood's back bosses: 2 x M3 x 12 screws."],
  parts=["sheen_cap"], screws=["sheen cap"], hide=["hood_lid", "camera", "camera_plate", "v_cam_pcb"] + POD + TOWER, az=160, el=30, focus=(294, 86, 250), dist=360)
S("Hood LED wires", [
    "22 AWG red + black from the motor board's HE0 output, down the bay, along the back channel and up the scan module's back wall to the hood's LED hole.",
    "White + green pair the same way from FAN2 to the sheen LED (last 7 cm outside the hood)."],
  wires=["Hood LED strips", "Sheen LED"], hide=["hood_lid", "camera", "camera_plate", "v_cam_pcb"] + POD + TOWER + ["bay_cover"], az=160, el=25, focus=(220, 70, 150), dist=700)
S("Camera on its plate", [
    "Put the HQ camera (Arducam IMX477 with the 6 mm lens) on the camera plate, connector facing LEFT (toward the hopper).",
    "4 x M2 x 8 screws, self-tapping."],
  parts=["camera_plate", "camera", "v_cam_pcb"], screws=["HQ camera -> camera plate (M2 self-tapping)"], hide=["hood_lid"] + POD + TOWER, az=-35, el=35, focus=(294, 0, 360), dist=300)
S("Camera plate onto the lid", [
    "Camera plate onto the lid's ribs: 2 x M3 x 10 screws through the slots. Lens 115 mm (4.5 in) above the card to start."],
  parts=["hood_lid"], screws=["camera plate -> lid ribs (lid off)"], hide=POD + TOWER, az=-35, el=30, focus=(294, 0, 330), dist=520)

# ====================================================================================================== bins
def module(k):
    n = k + 1
    x0 = 355 + 122 * k
    # exact joint names exist for modules 1, 2, 8; others reuse module 1's at an offset of 122 mm per module
    def J(fmt, base_k=0):
        ex = fmt.format(n=n)
        return ex
    cx = x0 + 61
    focus = (cx, 0, 150)
    sec(f"{'IJKLMNOP'[k]} · Bin module {n}", "Each module is built complete before the next one goes on: back side, tie bar, front side, door, servo, link, sensors, wires, back panel, joint plates, bin." if k == 0 else "Building the 3-bin machine first? Skip to section Q now: the end module goes straight after module 2. Come back for modules 3 to 8 when section S sends you here." if k == 2 else "")
    hide = NOHOOD + TOWER
    sm = lambda name: (name, 122 * k)
    S(f"Module {n}: back side on the rails", [
        "Back side onto the rails. 2 x M5 x 10 into the back rail (through the channel gaps) and 2 into the second rail (reach them from the front, through the bin bay)."],
      parts=[f"bin_side_back_{k}"], screws=[f"bin module {n} -> back rail", f"bin module {n} -> second rail (from the bay)"] if k in (0, 1, 7) else [("bin module 1 -> back rail", 122 * k), ("bin module 1 -> second rail (from the bay)", 122 * k)],
      hide=hide, az=150, el=40, focus=(cx, 40, 60), dist=430)
    S(f"Module {n}: tie bar and front side", [
        "Tie bar at the module's start: M3 x 12 through the back wall into its insert.",
        "Front side: hang it on the tie bar's other end (M3 x 12). Its other end is carried by the joint plate later."],
      parts=[f"tie_bar_{k+1}", f"bin_side_front_{k}"], screws=[f"bin {n}: tie bar (both walls)"] if k in (0, 1, 7) else [("bin 1: tie bar (both walls)", 122 * k)],
      hide=hide, az=-30, el=35, focus=focus, dist=560)
    if k >= 1:
        j = k
        S(f"Module {n}: joint plates with module {n - 1}", [
            f"Across the joint between module {n - 1} and module {n}, front and back, put a joint plate: 2 x M3 x 8 each, just under the floor line. They line the walls up and carry the front wall's end."],
          parts=[f"joint_plate_f{j}", f"joint_plate_b{j}"], screws=["joint plates at joint 1 (front + back)"] if j == 1 else [("joint plates at joint 1 (front + back)", 122 * (j - 1))],
          hide=hide, az=-30, el=35, focus=(x0, 0, 190), dist=380)
    S(f"Module {n}: door", [
        "Take the bin out first. Bring the door up from underneath: its barrels go up into the strip's notches (they're open underneath).",
        "Push the 2 mm x 100 mm stainless pin in from the module's open +X end (the next module is not on yet), through the first frame knuckle, both barrels and the other knuckles, until flush. The door should swing freely."],
      parts=[f"door_{k}"], hide=hide + [f"bin_side_front_{k}"], az=-20, el=45, focus=(cx, 0, 195), dist=360, warn="Door before the servo, and before the next module goes on.")
    S(f"Module {n}: servo into its bracket", [
        "Check that the print-only rib is out of the bracket's pocket (section A).",
        "Center the door servo (EMAX ES08MA II) first: a servo tester at 1500 µs. With the door closed, slide the servo into its bracket from the hopper side, horn side toward the hopper, lead first.",
        "2 x M2 x 8 screws through its tabs into the bracket (the screws in the servo's bag are the same size)."],
      parts=[f"servo_{k}", f"v_servo_tab_{k}"] if k in (0, 1, 7) else [f"servo_{k}"],
      screws=[f"bin {n}: servo tabs -> bracket (M2 self-tapping)"] if k in (0, 1, 7) else [("bin 1: servo tabs -> bracket (M2 self-tapping)", 122 * k)],
      hide=hide + [f"bin_side_back_{k}"], az=150, el=25, focus=(x0 + 93, 35, 175), dist=250)
    S(f"Module {n}: servo horn", [
        "Single-arm horn on the servo spline, pointing down and toward the FRONT (the same angle as the door's lever when the door is closed). Open its hole to 1.6 mm first."],
      parts=[f"horn_{k}"], hide=hide + [f"bin_side_back_{k}"], az=150, el=25, focus=(x0 + 93, 35, 175), dist=230)
    S(f"Module {n}: link to the door lever", [
        "Link bar onto the door's lever: M2 x 8 screw, snug but free to turn."],
      parts=[f"servo_link_{k}"], screws=[f"bin {n}: link -> door lever (M2 self-tapping)"] if k in (0, 1, 7) else [("bin 1: link -> door lever (M2 self-tapping)", 122 * k)],
      hide=hide + [f"bin_side_back_{k}"], az=150, el=25, focus=(x0 + 70, 35, 175), dist=260)
    S(f"Module {n}: link to the servo horn", [
        "M2 x 6 screw through the link into the horn (an M2 x 8 here runs 1 mm into the servo case; use a 6 or cut an 8 down). Snug, not tight.",
        "Test: open 60°, closed flat (the link touches at about 64°)."],
      screws=[f"bin {n}: link -> servo horn (M2 self-tapping)"] if k in (0, 1, 7) else [("bin 1: link -> servo horn (M2 self-tapping)", 122 * k)],
      hide=hide + [f"bin_side_back_{k}"], az=150, el=25, focus=(x0 + 85, 35, 172), dist=230)
    S(f"Module {n}: break-beam emitter (back)", [
        "Infrared break-beam sensor pair (Adafruit 2168), emitter half: into the back pocket at the bin mouth, lens toward the window. Lead through the slot beside the pocket."],
      parts=[f"beam_tx_{k}"], hide=hide, az=150, el=40, focus=(x0 + 67, 48, 180), dist=220)
    S(f"Module {n}: break-beam receiver (front)", [
        "Receiver half into the front pocket, lens toward the window, lead through its slot."],
      parts=[f"beam_rx_{k}"], hide=hide, az=-30, el=40, focus=(x0 + 67, -48, 180), dist=220)
    S(f"Module {n}: bin-level distance sensor", [
        "Time-of-flight distance sensor (Pololu VL53L1X carrier, #3415, header pins soldered on) into its pocket under the front strip."],
      parts=[f"tof_{k}"], hide=hide, az=-30, el=35, focus=(x0 + 45, -42, 185), dist=220)
    last = k == 7
    LATER = " The boards on module 2's back panel are not mounted yet: coil the plug end loosely inside module 2's window. It gets plugged in at the step 'Plug in modules 1 and 2'." if k <= 1 else ""
    S(f"Module {n}: servo wire", [
        "Down the back wall into the window, out into the back channel and along to module 2's back panel. Push the cable into the channel (28 mm tall) with a small flat screwdriver. " + cab(f"Door servo, bin {n}"),
        f"Goes to: PCA9685 servo board (HiLetgo), channel {n-1}, the 3-pin row marked {n-1}. Match the plug to the printed GND / V+ / PWM labels; the dark brown or black wire is GND." + LATER],
      wires=[f"Door servo, bin {n}"], hide=hide + [f"bin_side_front_{k}"], az=150, el=30, focus=(cx, 45, 130), dist=420)
    S(f"Module {n}: emitter wire", [
        "Emitter lead in through the lead slot, down the back wall into the window and the back channel to module 2's back panel. " + cab(f"Beam emitter, bin {n}"),
        "Goes to: the 3.3 V regulator (Pololu D24V5F3): red lead to its 3.3 V OUT pad, black lead to its GND OUT pad. All eight emitters share these two pads, so twist the red leads together and the black leads together, or use a small terminal block." + LATER],
      wires=[f"Beam emitter, bin {n}"], hide=hide + [f"bin_side_front_{k}"], az=150, el=30, focus=(cx, 45, 130), dist=420)
    S(f"Module {n}: receiver wire", [
        "Receiver lead along the front wall's inner face under the strip's gusset to the module start, across UNDER the tie bar (clear of both doors), then down the back wall into the window and the channel. " + cab(f"Beam receiver, bin {n}"),
        f"Goes to: MCP23017 I/O expander (CQRobot): the white signal lead to pin GPA{n-1}, the red lead to VCC (3.3 V), the black lead to GND, all on the same board." + LATER],
      wires=[f"Beam receiver, bin {n}"], hide=hide, az=-30, el=35, focus=(cx, 0, 150), dist=520)
    S(f"Module {n}: distance-sensor wire", [
        "The jumper set you prepared in section B (VIN, GND, SDA, SCL), the same route as the receiver wire, to module 2's back panel. " + cab(f"Bin-level sensor (VL53L1X), bin {n}"),
        f"Goes to: TCA9548A I2C switch #1 (AITRIP, address 0x71), channel {n-1}: blue SDA to SD{n-1}, yellow SCL to SC{n-1}, red VIN to the board's VIN pin and black GND to its GND pin (3.3 V)." + LATER],
      wires=[f"Bin-level sensor (VL53L1X), bin {n}"], hide=hide, az=-30, el=35, focus=(cx, 0, 150), dist=520)
    if k == 1:
        S("Back panel: PCA9685 servo board", [
            "The five boards go on module 2's back panel. First clip the header solder tails flush under every board (or use two layers of foam tape) so they sit flat.",
            "Servo driver board (PCA9685, HiLetgo, I2C address 0x40): on its 4 bosses with 4 x M2 x 8 screws."],
          parts=["hub_pca9685", "v_pca_pcb"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Back panel: MCP23017 I/O expander", [
            "I/O expander (MCP23017, CQRobot, address 0x27) on the pads: foam tape plus a zip tie through each slot pair. It reads the 8 break-beam receivers."],
          parts=["hub_mcp23017"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Back panel: two TCA9548A I2C switches", [
            "Two I2C multiplexers (TCA9548A, AITRIP): bridge pad A0 on the first (address 0x71), A1 on the second (0x72). Foam tape + zip tie each. They give each distance sensor its own channel."],
          parts=["hub_tca9548a_1", "hub_tca9548a_2"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Back panel: Pololu 3.3 V regulator", [
            "3.3 V step-down regulator (Pololu D24V5F3, #2842) on its pads, foam tape + zip tie. It powers the logic, sensors and beam emitters from the 6 V bus."],
          parts=["hub_reg_3v3"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Bin bus: 6 V, ground, SDA, SCL", [
            "Take the trunk you made in section B (red 6 V, black GND, blue SDA, yellow SCL, sleeve already on). Lay the sleeved part in the back wire channel from the bay-side wall of module 1 to the window of module 2; the bare ends stay outside the sleeve. " + cab("Bin bus"),
            "Bay end: join to the 6 V step-down output (6 V, GND) and to the Pi loom's SDA, SCL and GND jumpers (pins 3, 5, 9) at a small junction in the bay: solder + heat-shrink, or a small terminal block.",
            "Board end. One bus wire has to reach several boards, so splice short Dupont jumpers (20 cm, from your kit) onto each bus wire with solder + heat-shrink. This splice scheme is my recommendation, not from the CAD.",
            "6 V (red): to the Pololu regulator's VIN pad and to the PCA9685's V+ screw terminal. GND (black): to the regulator's GND (input side) and to the PCA9685's GND terminal.",
            "SDA (blue) and SCL (yellow): to the PCA9685, the MCP23017, TCA9548A #1 and TCA9548A #2 (the pins on their upstream side: SDA, SCL).",
            "3.3 V: short jumpers from the regulator's 3.3 V OUT and GND OUT pads to VCC and GND on the PCA9685 and the MCP23017, and to VIN and GND on both TCA9548A boards. The picture at the end of this step list ('Close module 2's back panel') shows every connection."],
          wires=["Bin bus", "I2C to the bay junction"], hide=hide + ["back_panel_1"], az=160, el=30, focus=(330, 50, 100), dist=800)
        S("Plug in modules 1 and 2", [
            "Bin 1 and bin 2 wires, from the coils in module 2's window. Door servos: PCA9685 channel 0 and channel 1.",
            "Beam receivers: MCP23017 GPA0 (bin 1) and GPA1 (bin 2), plus VCC and GND.",
            "Beam emitters: the regulator's 3.3 V OUT and GND OUT pads.",
            "Distance sensors: TCA9548A #1 channel 0 (SD0, SC0) and channel 1 (SD1, SC1), plus VIN and GND.",
            "Tug each wire once. From here on, every module's wires are plugged in at their own step."],
          img="wiring/4-bin-hub.png", tools=["small flat screwdriver"], need=["the coiled wires of modules 1 and 2"])
    if k == 1:
        S("Module 2: leave the back panel loose for now", [
            "Module 2's back panel carries the five boards and the window is where every later module's wires arrive. Leave the panel off until the last module's wires are plugged in; it is screwed on in the last section."],
          hide=hide, az=155, el=25, focus=(cx, 50, 120), dist=440)
    else:
      S(f"Module {n}: back panel", [
        "Back panel over the wire window: 4 x M3 x 8 screws."],
      parts=[f"back_panel_{k}"], screws=[f"bin {n}: back panel"] if k in (0, 1, 7) else [("bin 1: back panel", 122 * k)],
      hide=hide, az=155, el=25, focus=(cx, 50, 120), dist=440)
    S(f"Module {n}: bin", [
        "Slide the bin in from the front, between the two fingers under the front wall."],
      parts=[f"bin_{k}"], hide=hide, az=-35, el=35, focus=focus, dist=560)

# bin modules are appended later; the order of sections below follows the scan hood
for _k in range(8):
    module(_k)

# ====================================================================================================== end
sec("Q · End module, belts and fins", "This is the machine with the drive in the end module and 1220 mm (48 in) belts: the 3-bin build. The pictures show it after module 8; on the 3-bin machine it sits right after module 2. Building all 9 bins in one go? Do the first two steps here plus the end bin and its sensor (no end cap yet), then go to section S. Order matters: the belts are closed loops, so they are fed in from the open end BEFORE the drive pulleys, shaft and end cap go on. The belt path is not covered by any CAD check (only the shaft paths are): do a dry run with a spare piece of belt before you commit.")
S("End module: sides, tie bar, joint plates", [
    "Back side on the rail: 2 x M5 x 10. The last tie bar, then the front side. Joint plates to the last bin module: 2 x M3 x 8 each."],
  parts=["end_side_back", "end_side_front", "tie_bar_8", "joint_plate_f8", "joint_plate_b8"],
  screws=["end module -> back rail", "joint plates at joint 8 (front + back)"], hide=NOHOOD + TOWER, az=150, el=30, focus=(1400, 0, 150), dist=520)
S("End ramp", [
    "Push the end ramp up from underneath, under the back strip: 2 x M3 x 8 up through its flange into the inserts. (It only goes in from below.)"],
  parts=["end_ramp"], screws=["end ramp flange -> back strip"], hide=NOHOOD + TOWER, az=150, el=-20, focus=(1420, 40, 140), dist=380)
S("Track motor standoff", [
    "The second 39 mm (1.54 in) standoff onto the back wall: 4 x M3 x 10."],
  parts=["motor_standoff_track@A"], screws=[("track-motor standoff -> end wall", A_DX, A_DY)], hide=NOHOOD + TOWER, az=150, el=30, focus=(1428, 70, 220), dist=300)
S("Thread the belts in from the end", [
    "Feed each drilled belt loop (section A) in from the open end of the end module, along its guide groove, toward the start idlers, teeth on the inside of the loop. Leave the end of each loop lying out over the end module.",
    "The loops are still slack. No fins yet."],
  parts=["belts"], hide=NOHOOD + TOWER, az=-30, el=38, focus=(700, 0, 215), dist=1700, warn="Not checked in the CAD: dry-run with spare belt first.")
S("Drive pulleys inside the belt loops", [
    "Slide an M3 nut into the slot in each printed 30-tooth drive pulley's hub and start an M3 x 4 grub screw in it.",
    "Put one drive pulley inside each belt loop at the end, hubs facing the track, lined up with the shaft holes in the end walls."],
  parts=["drive_f@A", "drive_b@A"], hide=NOHOOD + TOWER, ghost=["belts"], az=150, el=30, focus=(1400, 0, 215), dist=360, need=["2 x M3 nut", "2 x M3 x 4 grub screw"])
S("Drive shaft: push it in from the back", [
    f"Take the drive shaft ({SHAFT['shaft_track']} mm). Push it in from the BACK through the back wall's bearing (625-2RS), both pulleys and into the front wall. Tighten both grub screws (M3 x 4)."],
  parts=["shaft_track@A"], hide=NOHOOD + TOWER, ghost=["drive_f@A", "drive_b@A"], az=150, el=30, focus=(1400, 0, 215), dist=360, tools=["2 mm hex key"], need=["drive shaft (cut in section A)"])
S("Coupler on the drive shaft", [
    "Slide the 5 mm to 5 mm coupler in through the round hole in the standoff's outer plate and onto the drive shaft's back end, about 14 mm (0.55 in) on; leave its set screws loose. Coupler before motor."],
  parts=["coupler_track@A"], hide=NOHOOD + TOWER, ghost=["motor_standoff_track@A"], az=150, el=30, focus=(1428, 75, 220), dist=300)
S("Track motor on the standoff", [
    "Second NEMA 17 stepper (StepperOnline 17HS19-2004S1) on the standoff, shaft into the coupler: 4 x M3 x 8. Then tighten both coupler set screws through the standoff's open top."],
  parts=["nema_track@A"], screws=[("track motor -> standoff", A_DX, A_DY)], hide=NOHOOD + TOWER, az=150, el=30, focus=(1428, 85, 220), dist=340)
S("Track motor cable", [
    "Plug the motor's own cable into the XH2.54 4-pin stepper extension and run it down the end module, along the back channel and through the bay to the Y driver on the motor board. " + cab("Track motor")],
  wires=["End-module motor"], hide=NOHOOD + TOWER, az=160, el=30, focus=(700, 60, 120), dist=1500)
S("End bin, its distance sensor and the end cap", [
    "The end bin (bin 9) only has a bin-level distance sensor, no door. Put the VL53L1X (header already soldered) into its pocket under the front strip and run its jumper set along the same route as the other bins to the second I2C switch on module 2's back panel (TCA9548A #2, address 0x72, channel 0): blue to SD0, yellow to SC0, red to VIN, black to GND. " + cab("Bin-level sensor (VL53L1X), bin 9"),
    "End bin in from the front. End cap on the end: 4 x M3 x 8 into the inserts in both walls' end faces."],
  parts=["bin_8", "tof_8", "end_cap@A"], screws=[("end cap", -TU_L)], wires=["Bin-level sensor (VL53L1X), bin 9"], hide=NOHOOD + TOWER, az=-60, el=30, focus=(1420, 0, 200), dist=420)
S("Fins on the belts", [
    "Put a fin on each belt at its drilled hole: M2 x 6 button-head screw from the tooth side into the fin (mirrored fins on the front belt). A silicone square in each fin face. 10 fins per belt.",
    "Turn the drive by hand to bring each hole to the top. Reach each fin through the open top and bins' front. Not checked in the CAD."],
  parts=FINS_A, hide=NOHOOD + TOWER, az=-35, el=35, focus=(1330, 0, 220), dist=520, tools=["1.5 mm hex key"], need=["M2 x 6 button-head screws, one per fin", "1.5 mm silicone sheet squares"])
S("Belts round the start idlers: tension", [
    "Lift each belt over its start idler pulley, then tension with the two M3 x 20 screws in the post faces: turn each equally until the belt doesn't flap.",
    "Fin gauge: both fins of a pair must drop into their notches together. If not, loosen one drive pulley's grub screw, turn it, and tighten."],
  hide=NOHOOD + TOWER, az=-35, el=35, focus=(160, 0, 220), dist=420, tools=["2.5 mm hex key"])
S("Close module 2's back panel (the board panel)", [
    "Every module's wires are now plugged into the boards. Check each connection against the board diagram, tug each wire once, then screw the hub panel on: 4 x M3 x 8 screws."],
  parts=["back_panel_1"], screws=["bin 2: back panel"], hide=NOHOOD + TOWER, img="wiring/4-bin-hub.png", az=155, el=25, focus=(535, 50, 120), dist=500)

# ====================================================================================================== pod
sec("R · Screen pod and power-up", "On the 3-bin machine this is the last section before the first run.")
S("Screen cradle with the display", [
    "Raspberry Pi 5 (with Active Cooler) on the back of the Touch Display 2 (7 in), display ribbon and power jumpers as in the display's box.",
    "Display into the cradle, the Pi's port edge up. 4 x M3 x 10 through the cradle's ears into the pod cover later."],
  parts=["screen_cradle", "screen_block"], hide=HOODS + TOWER + ["pod_cover", "pod_standoff", "conv5", "mount_wall_gap"], az=-40, el=20, focus=(190, -130, 250), dist=520)
S("GoPro standoff on the pod cover", [
    "While the cover is empty: 2 x M3 x 12 from inside the cover through the pad on its back wall into the standoff's inserts."],
  parts=["pod_cover", "pod_standoff"], screws=["GoPro standoff -> pod cover (from inside the pod)"], hide=HOODS + TOWER + ["screen_cradle", "screen_block", "conv5", "mount_wall_gap"], az=-50, el=25, focus=(200, -122, 197), dist=320)
S("5 V converter in the pod", [
    "The 24 V to 5 V USB-C converter you spliced in section B goes on its bosses in the pod cover: 2 x M3 x 8 screws. Then its USB-C plug into the Pi 5. " + cab("USB-C power (Pi)")],
  parts=["conv5"], hide=HOODS + TOWER + ["screen_cradle", "screen_block", "mount_wall_gap"], az=-50, el=25, focus=(190, -122, 230), dist=360)
S("Pod cover on the cradle", [
    "Pod cover on: 4 x M3 x 10 screws."],
  screws=["pod cover -> screen cradle ears"], hide=HOODS + TOWER + ["mount_wall_gap"], az=-50, el=20, focus=(190, -125, 250), dist=480)
S("Wall mount on the scan module", [
    "Wall mount flat on the scan module's front wall: 2 x M3 x 8 into its inserts. Pod onto it (M5 thumbscrew), tilt about 15° back."],
  parts=["mount_wall_gap"], screws=["screen wall mount"], hide=HOODS + TOWER, az=-50, el=20, focus=(190, -110, 250), dist=520)
S("24 V to the 5 V converter", [
    "22 AWG red + black from the PSU through the pass-through, the bay, the bay-cover slot and the pod's bottom notch to the converter's spliced leads. " + cab("24 V -> 5 V"),
    "Tie the pair alongside the sleeved loom with two zip ties; do not push it inside the sleeve."],
  wires=["24 V -> 5 V USB-C converter"], hide=TOWER, az=-40, el=25, focus=(190, -90, 120), dist=700, tools=["wire strippers", "zip ties"])
S("Pi loom: USB and I2C", [
    "Hang the sleeved loom (section B) from the pod's bottom notch into the bay-cover slot. USB-A end into the Pi's USB-A port, USB-C end into the motor board's USB-C port.",
    "I2C: Pi header pin 3 (SDA, blue), pin 5 (SCL, yellow), pin 9 (GND, black). Pin 1 is the corner pin with the square pad; the odd pins run along the row nearer the middle of the board. Pins 2 and 6 stay for the display's power jumpers.",
    "Other ends meet the bin-bus trunk at the bay junction."],
  wires=["USB to the motor board", "I2C to the bay junction"], hide=TOWER, az=-40, el=25, focus=(190, -90, 120), dist=700, img="wiring/3-pi5.png")
S("Camera ribbon", [
    "Camera ribbon (500 mm, 22-pin to 15-pin): Pi end into CAM/DISP 0, out of the pod's back, across the gap above the conveyor walls, up the hood's left side (never crease it) and into the camera. Lock both connector latches. " + cab("Camera ribbon")],
  hide=TOWER, az=-40, el=25, focus=(200, 0, 300), dist=800)
S("First homing and the fin check", [
    "First follow machine/README.md, step 3, 'Set up and test, one part at a time'. Power up with the lid off and check each sensor on its own.",
    "In machine/sorter/config.yaml, the 3-bin machine is `bins: in_use: 3` and `track: fin_pitch_mm: 122`, `belt_loop_mm: 1220`. These are the values it ships with.",
    "On the Pi, in machine/sorter, run `python3 sorter.py --home-only`. The belt finds a fin with the belt-home sensor, then makes one full lap and measures where all 10 fins really are, about 15 seconds. It does this at the start of every session, so a hole drilled 1 mm (0.04 in) off doesn't matter.",
    "The screen says 'Fins measured', the lap length and how far off the worst fin is. Up to 4 mm (0.16 in) is fine. If it stops instead, it says why: a missing fin, or a lap more than 6 mm (0.24 in) from the belt length in config.yaml.",
    "A fin must end up exactly on the scan station: check with the fin gauge. If it's off, change `home_to_station_mm` by that much and run it again."],
  hide=TOWER, az=-35, el=28, focus=(720, 0, 150), dist=2050, key="fincheck_a", tools=["fin gauge (printed)"], warn="Keep fingers and sleeves clear: the belt runs a whole lap by itself.")

# ====================================================================================================== take-up
sec("S · Going to 9 bins: take-up module and 3000 mm belts",
    "The 9-bin machine runs on 3000 mm (1500-tooth, 118.1 in) belts. They are longer than the track needs, so a short module after the end module lets the spare belt hang down in a loop, and the track motor moves there. It makes the machine 59 mm (2.3 in) longer. Built all 9 bins in one go? Skip the three steps that take the drive and old belts off and put modules 3 to 8 in. Do section R before the last step here, and the start-idler, fin-gauge and board-panel steps of section Q once the belts are on.")
T_ = dict(hide=NOHOOD + TOWER)
END_F = ["takeup_side_front", "takeup_block_front", "takeup_stub_f", "takeup_idler_f", "guide_wheel_front", "guide_bearing_f", "guide_bolt_f", "end_side_front", "rail_tu", "screw|take-up", "screw|joint plates at joint 8"]
WALL_KIT = lambda nm, c: [f"takeup_block_{nm}", f"takeup_stub_{c}", f"takeup_idler_{c}"]
S("Get the take-up parts together", [
    "Printed: 2 take-up walls (front and back), 2 take-up blocks, 2 guide wheels, 1 card stop, 2 more idler pulleys, 30 more fins (half of them mirrored) and the 120 mm belt drill jig. With the 20 fins from the old belts and the 4 spares that makes 54; you need 50.",
    "Bought: 2 plain GT2 loops, 10 mm wide, 3000 mm (1500T). 6 x 685ZZ and 2 x 625-2RS bearings. 2 x M3 x 35. 2 x M5 x 16 button head, 2 M5 nyloc nuts and 4 DIN 433 M5 washers (the small 9 mm ones). Everything else is in the kits you have.",
    "The drive pulleys, drive shaft, coupler, motor, standoff and end cap move over from the end module."],
  solo=["takeup_side_front", "takeup_side_back", "takeup_block_back", "takeup_block_front", "guide_wheel_back", "guide_wheel_front", "takeup_stop", "takeup_idler_b", "takeup_idler_f"], az=-55, el=28, dmul=1.0, key="takeup_parts")
S("Drill the 3000 mm belts, a hole every 120 mm", [
    "Use the 120 mm jig: it has two notches on one lip. The 122 mm jig has none. Drilling these belts with the wrong one ruins them.",
    "Press a straight run of belt into the jig, teeth down on the ridges, and tape it. Drill 2 mm holes through both guide holes with the pin vise, by hand. They are 60 teeth (120 mm / 4.72 in) apart, on the belt's center line.",
    "Slide the belt along until the jig's first hole sits over the last hole you drilled, drill the next, and go on round the loop: 25 holes per belt, two belts.",
    "After hole 25 the jig's far hole must land exactly on hole 1. If it doesn't, you skipped a tooth somewhere: find it before you drill the second belt. Trim burrs with the hobby knife."],
  solo=["belts@B"], az=-30, el=25, key="takeup_drill", tools=["belt drill jig, 120 mm (printed, two notches)", "2 mm drill bit in a pin vise", "hobby knife", "tape"], need=["2 x GT2 belt loop, 10 mm wide, 3000 mm (1500T)"])
S("Inserts in the take-up parts (12)", [
    "Back wall: 4 for the motor standoff (in the raised pad), 2 in the far end face for the end cap, 1 in the wall top. Front wall: 2 in the far end face, 1 in the wall top.",
    "Take-up blocks: 1 in the underside of each."],
  inserts=["track-motor standoff -> end wall", "end cap", "card stop -> take-up walls", "take-up tension (from below)"], solo=["takeup_side_back", "takeup_side_front", "takeup_block_back", "takeup_block_front"], az=145, el=28, dmul=0.95, key="takeup_inserts")
S("Guide wheels on the take-up walls", [
    "Press a 685ZZ bearing into each guide wheel.",
    "From the track side: M5 x 16 button head, washer, wheel (flange toward the wall), washer, wall, and the nyloc nut in the hex pocket on the outside.",
    "Tighten until the wheel has no play, then check it still spins freely. Use the small DIN 433 washers: ordinary M5 washers rub on the bearing's outer ring."],
  parts=["guide_wheel_back", "guide_bearing_b", "guide_bolt_b"], solo=["takeup_side_back"], az=-28, el=22, focus=(1482, 45, 200), dist=190, key="takeup_guide",
  tools=["3 mm hex key", "8 mm wrench or pliers", "bolt or vise to press the bearing"], warn="On the back wall do this before the motor standoff goes on: the standoff covers the nut.")
S("Take-up idlers, blocks and tension screws", [
    "Press one 23.2 mm stub into each take-up block, 4.3 mm (0.17 in) deep, until it bottoms. Press two 685ZZ bearings into each idler pulley.",
    "Put the block in its pocket on the outside of the wall, with the stub through the slot and the insert facing down. Slide the pulley onto the stub from the track side.",
    "M3 x 35 from below, through the boss under the block, into the block's insert. Only a few turns: leave the block near the top of its slot so the belts go on slack.",
    "Press a 625-2RS bearing into the outer face of each wall, in the round seat near the top."],
  parts=WALL_KIT("back", "b"), screws=[("take-up tension (from below)", 0, 0, (1,))], solo=["takeup_side_back"], az=155, el=12, focus=(1500, 55, 125), dist=230, key="takeup_idler",
  tools=["2.5 mm hex key", "vise"], need=["2 x 685ZZ bearing per pulley", "2 x 625-2RS bearing"])
OLD_DRIVE = ["end_cap@A", "nema_track@A", "coupler_track@A", "motor_standoff_track@A", "shaft_track@A", "drive_f@A", "drive_b@A"]
S("Take the drive out of the end module", [
    "Power off and unplugged. Unplug the track motor's cable.",
    "Loosen the two M3 x 20 screws at the start idlers. Then take off, in this order: end cap, motor, coupler, standoff, drive shaft (loosen both pulleys' grub screws and pull it out the back), drive pulleys.",
    "Keep all of it, it goes back on in the take-up module. The end module's bearing holes stay empty."],
  parts=OLD_DRIVE, ghost=["end_side_back", "end_side_front"], az=140, el=30, focus=(1440, 20, 205), dist=480, key="takeup_strip", gone=OLD_DRIVE + ["End-module motor", "end cap", "track-motor standoff -> end wall", "track motor -> standoff"],
  tools=["2.5 mm hex key", "2 mm hex key"], **T_)
S("Old belts out, fins off", [
    "Slide both 1220 mm (48 in) belts out of the open end of the end module. Unscrew their fins (one M2 x 6 each) and keep them for the new belts."],
  parts=["belts"] + FINS_A, az=-30, el=38, focus=(700, 0, 215), dist=1700, key="takeup_oldbelts", gone=["belts"] + FINS_A, tools=["1.5 mm hex key"], **T_)
S("Put bin modules 3 to 8 in", [
    "Unplug the end bin's distance sensor at module 2's back panel. Take off the joint plates between module 2 and the end module, undo its 2 x M5 x 10, and lift the end module off the rails.",
    "Build bin modules 3 to 8 (sections K to P), each one complete before the next.",
    "End module back on after module 8, with its joint plates: 2 x M5 x 10 into the rail, 2 x M3 x 8 per joint plate. Plug the end bin's sensor back in."],
  parts=["end_side_back", "end_side_front", "joint_plate_f8", "joint_plate_b8"] + [f"bin_side_{q}_{k}" for q in ("back", "front") for k in range(2, 8)], az=-30, el=32, focus=(1000, 0, 130), dist=1500, key="takeup_modules",
  tools=["4 mm hex key", "2.5 mm hex key"], **T_)
S("Take-up walls on the rails", [
    "The front rail stops at the scan module, so there is nothing under the front wall's foot out here. The 55 mm (2.2 in) piece of extrusion from section A goes under it: slide 2 T-nuts into its top slot and bolt it to the front wall's foot on the bench.",
    "Slide 2 T-nuts into the back rail. Stand both walls against the end module, the back one on the rail, the front one on its own piece.",
    "First line them up: one M3 x 8 per wall, from the pocket in its outside face, into the end module's lower end-cap insert.",
    "Then tighten the 2 x M5 x 10 in each foot."],
  parts=["rail_tu", "takeup_side_back", "takeup_side_front", "guide_wheel_back", "guide_wheel_front", "guide_bearing_b", "guide_bearing_f", "guide_bolt_b", "guide_bolt_f"] + WALL_KIT("back", "b") + WALL_KIT("front", "f"),
  screws=["take-up module -> rails", "take-up walls -> end module", "take-up tension (from below)"], az=140, el=28, focus=(1470, 0, 140), dist=560, key="takeup_walls", tools=["2.5 mm ball-end hex key", "4 mm hex key"], **T_)
S("Motor standoff on the take-up wall", [
    "Standoff onto the raised pad on the back wall: 4 x M3 x 10."],
  parts=["motor_standoff_track"], screws=["track-motor standoff -> end wall"], az=150, el=28, focus=(1495, 70, 215), dist=320, key="takeup_standoff", **T_)
S("Thread the 3000 mm belts", [
    "Feed each loop in from the open end, teeth on the inside, up the track to its start idler. Lift it over the start idler.",
    "At the take-up module, the bottom run goes over the TOP of the guide wheel (smooth back on the wheel), down, under the take-up idler and up again to where the drive pulley will sit. The top run comes straight back from there.",
    "The guide wheel only touches the outer 3 mm (0.12 in) of the belt, so the fins pass beside it. No fins on yet."],
  parts=["belts@B"], az=-20, el=14, focus=(1480, 0, 175), dist=380, key="takeup_belts", warn="Threading is not checked in the CAD. Don't kink the belt.", hide=NOHOOD + TOWER + END_F)
S("Drive pulleys and drive shaft", [
    "Hold a drive pulley inside each loop at the top, hubs facing the track. Push the drive shaft in from the BACK, through the standoff, the back bearing, both pulleys and into the front wall's bearing.",
    "Line each pulley up with its take-up idler and tighten both grub screws (M3 x 4)."],
  parts=["drive_f", "drive_b", "shaft_track"], ghost=["belts@B", "motor_standoff_track"], az=-20, el=22, focus=(1490, 0, 205), dist=330, key="takeup_drive", hide=NOHOOD + TOWER + END_F, tools=["2 mm hex key"], need=["2 x M3 x 4 grub screw"])
S("Coupler, then the track motor", [
    "Coupler in through the round hole in the standoff's outer plate, about 9 mm (0.35 in) onto the drive shaft, set screws loose.",
    "Motor on the standoff, its shaft into the coupler: 4 x M3 x 8. Then tighten both coupler set screws through the standoff's open top."],
  parts=["coupler_track", "nema_track"], screws=["track motor -> standoff"], ghost=["motor_standoff_track"], az=150, el=30, focus=(1500, 90, 220), dist=360, key="takeup_motor", tools=["2 mm hex key"], **T_)
S("Track motor cable", [
    "Down the take-up module and into the back channel, then the same way as before to the Y driver on the motor board. " + cab("Take-up motor")],
  parts=[], wires=["Track motor"], az=160, el=30, focus=(1380, 60, 120), dist=620, key="takeup_cable", gone=[], **T_)
S("End cap on the take-up module", [
    "End cap on the far end: 4 x M3 x 8 into the inserts in both walls' end faces."],
  parts=["end_cap"], screws=["end cap"], az=40, el=25, focus=(1500, 0, 195), dist=420, key="takeup_endcap", **T_)
S("Fins on the 3000 mm belts", [
    "25 fins per belt, 50 in all: M2 x 6 button head from the tooth side, through the belt, into the fin. Mirrored fins on the front belt. A silicone square in each fin's face.",
    "Turn the drive shaft by hand to bring each hole up to the open top run. The fins sit 120 mm (4.72 in) apart and don't line up with the bins. That's right: the sorter tracks every card in mm.",
    "Turn the belts one full lap by hand. No fin may touch the guide wheel, the walls or the end cap."],
  parts=FINS_B, az=-20, el=20, focus=(1440, 0, 190), dist=520, key="takeup_fins", tools=["1.5 mm hex key"], need=["50 x M2 x 6 button-head screw", "1.5 mm silicone sheet squares"], hide=NOHOOD + TOWER + END_F)
S("Tension the belts", [
    "Tighten the two M3 x 35 screws under the take-up blocks, a turn at a time on each side, until the belts twang when you pluck them. Tightening pulls the idler down. It has 10 mm (0.4 in) of travel either way.",
    "Both blocks must sit at the same height, or one belt runs tighter than the other. Fine-tune with the two M3 x 20 screws at the start idlers."],
  parts=[], screws=[("take-up tension (from below)", 0, 0, (1,))], solo=["takeup_side_back", "takeup_block_back", "takeup_idler_b", "belts@B"], az=140, el=-8, focus=(1500, 45, 112), dist=190, key="takeup_tension", tools=["2.5 mm hex key"])
S("Square the fins, then the card stop", [
    "Fin gauge on the side rails at the scan station: both fins of a pair must drop into its notches together. If not, loosen one drive pulley's grub screw, turn that pulley, and tighten.",
    "Card stop across the tops of the take-up walls: 2 x M3 x 10. A card that overshoots the end ramp hits it and drops into the end bin."],
  parts=["takeup_stop"], screws=["card stop -> take-up walls"], az=-40, el=35, focus=(1475, 0, 225), dist=380, key="takeup_stop", tools=["fin gauge (printed)", "2 mm hex key"], **T_)
S("Tell the sorter about the new belts, then the fin check", [
    "In machine/sorter/config.yaml set `bins: in_use: 9`, and under `track:` set `fin_pitch_mm: 120` and `belt_loop_mm: 3000`.",
    "On the Pi, in machine/sorter, run `python3 sorter.py --home-only`. The belt homes, then runs one full lap past the belt-home sensor to measure all 25 fins, about 30 seconds. It does this at the start of every session.",
    "It says 'Fins measured', the lap length (3000 mm give or take 6 mm / 0.24 in) and how far off the worst fin is. More than 4 mm (0.16 in) gives a warning: check that fin isn't loose.",
    "Check with the fin gauge that a fin stops exactly on the scan station. If it's off, change `home_to_station_mm` by that much and run it again.",
    "Then test the new doors and level sensors on the touchscreen: Tools, Test doors, and Bin levels."],
  hide=TOWER, az=-35, el=28, focus=(720, 0, 150), dist=2050, key="fincheck_b", tools=["fin gauge (printed)"], warn="Keep fingers and sleeves clear: the belt runs a whole lap by itself.")
S("Done: the whole machine", [
    "All 9 bins, with the take-up module on the end. Start with 5 cards (`python3 sorter.py --limit 1`), then a short stack, before you trust it with a full hopper."],
  hide=TOWER, az=-35, el=28, focus=(720, 0, 150), dist=2050)
