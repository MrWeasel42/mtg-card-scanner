"""One action = one picture.  Each step: what goes on (parts / screws / inserts / wires) + plain-language text.
Used by render_guide2.py (pictures) and build_guide2.py (page).  Part numbers are the ones on the parts list."""
STEPS = []
SECS = []

def sec(title, intro=""):
    SECS.append(dict(title=title, intro=intro))

def S(title, text, parts=(), screws=(), inserts=(), wires=(), nuts=(), hide=None, ghost=(), solo=None, frame=None,
      az=-35, el=35, dmul=1.0, focus=None, dist=None, warn=None, tool=None, id=None, clip=None):
    STEPS.append(dict(sec=len(SECS) - 1, title=title, text=list(text), parts=list(parts), screws=list(screws), inserts=list(inserts),
                      wires=list(wires), nuts=list(nuts), hide=hide, ghost=list(ghost), solo=solo, frame=frame, az=az, el=el, dmul=dmul,
                      focus=focus, dist=dist, warn=warn, tool=tool, clip=clip))

# part-name groups hidden from pictures until they are fitted (they hide the work)
HOODS = ["hood", "hood_lid", "led_channel_f", "led_channel_b", "sheen_cap", "camera", "camera_plate", "v_cam_pcb"]
POD = ["screen_cradle", "screen_block", "pod_cover", "pod_standoff", "conv5", "mount_wall_gap"]
TOWER = ["raw_tower", "gate_plate"]
NOHOOD = HOODS + POD
RAILS = ["rail_-62", "rail_62", "rail2"]

def shifted(name, dx):
    return (name, dx)

# ====================================================================================================== 0
sec("0 · Before you start: heat-set inserts",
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
    "Total: 74 inserts for the 3-bin machine, 134 for the full 9-bin machine."],
  inserts=["sheen cap", "GoPro standoff -> pod cover (from inside the pod)"], solo=["hood", "pod_standoff", "camera_plate", "screen_cradle"], az=-35, el=30, dmul=1.6)

# ====================================================================================================== 1
sec("1 · Frame", "The rails are 2020 aluminum extrusion (Coavoo 2020, 1000 mm lengths). Everything bolts to them with M5 x 10 screws into T-nuts.")
S("Cut and lay out the three rails", [
    "Measure with the tape measure and mark each cut line with the marker, all the way round the profile. Use a hacksaw (or a miter saw with a metal blade) to cut the 2020 aluminum extrusion into: back rail 1462 mm (57.6 in), second back rail 976 mm (38.4 in), front rail 355 mm (14 in). One 1000 mm stick is not enough for the back rail: butt two sticks together with 2020 joining plates (SeekLiny).",
    "Cut straight and slowly; keep the saw square to the profile. Deburr both ends of every cut with a file and wipe the chips out of the slots.",
    "Lay them parallel on the bench, slots up, 124 mm (4.9 in) apart center to center at the back and front (the feet's spacing). The pictured rails are the full 9-bin length; a 3-bin build can use shorter cuts for now."],
  parts=RAILS, hide=NOHOOD + TOWER, az=-30, el=40, focus=(680, 0, 10), dist=1900)
S("Drop in the M5 T-nuts", [
    "Slide 2 T-nuts (2020 T-nut from the M5 kit) into the top slot for every foot you'll bolt down. The brass markers show where they go for the feeder base.",
    "Feet are counterbored, so the screw is always M5 x 10."],
  parts=[], nuts=["feeder base -> rails"], hide=NOHOOD + TOWER, az=-30, el=45, focus=(75, 0, 20), dist=520)

# ====================================================================================================== 2
sec("2 · Feeder base", "The base holds the hopper, the feed roller, the electronics bay and two sensors. The order matters here: the hall sensors go in before the tray.")
S("Set the feeder base on the rails", [
    "Set the feeder base on the front rail (355 mm) and the back rail. Leave it loose; you bolt it down later, once the scan module is against it."],
  parts=["feeder_base"], hide=NOHOOD + TOWER, az=-35, el=30, focus=(75, 0, 130), dist=560)
S("Bolt the feeder base down", [
    "4 x M5 x 10 socket cap screws (M5 kit) through the counterbored feet into the T-nuts.",
    "Use a 4 mm hex key. Snug, not crushing."],
  screws=["feeder base -> rails"], hide=NOHOOD + TOWER, az=-35, el=40, focus=(75, 0, 40), dist=420)
S("Hall sensor 1 (tower ID, front)", [
    "Take a hall effect sensor (A3144). Bend its legs down 90° right at the body.",
    "Lettered face up, legs down the 3 mm hole, body flat in its 6.2 mm (0.24 in) pocket under the front of the hopper. A drop of CA glue under it."],
  parts=["hall_leads"], ghost=["feeder_base"], hide=NOHOOD + TOWER, az=-55, el=55, focus=(9, 0, 190), dist=230, warn="Do this before the electronics tray goes in.")
S("Hall sensors: jumper wires and heat-shrink", [
    "On each hall sensor leg underneath, push a 30 cm (12 in) female-female jumper wire. Slide heat-shrink over each joint and shrink it.",
    "Front pocket = sensor 1 (goes to Z-STOP on the motor board), back pocket = sensor 2 (E0-STOP)."],
  wires=["Tower-ID hall sensor 1", "Tower-ID hall sensor 2"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-35, el=-15, focus=(40, 0, 130), dist=320)
S("Feed shaft: bearings in", [
    "Press two 685ZZ bearings into the inner ribs and one 625-2RS bearing into the back wall.",
    "Feed shaft = 5 mm steel rod (5 mm x 300 mm rods), cut to length."],
  parts=["shaft_feed"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-40, el=35, focus=(95, 0, 195), dist=330)
S("Feed roller and O-rings", [
    "Slide the feed roller onto the feed shaft, grub screw on the flat of the shaft (M3 x 4 grub screw).",
    "Stretch 3 nitrile O-rings (23 x 16 x 3.5 mm) into the grooves of the feed roller."],
  parts=["feed_roller"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-40, el=30, focus=(95, 0, 195), dist=300)
S("Exit shaft and exit roller", [
    "Press 625-2RS bearings into the wall slots, push the exit shaft (5 mm rod) through them, then the exit roller with 2 O-rings (23 x 16 x 3.5 mm).",
    "Grub screw (M3 x 4) on the flat."],
  parts=["shaft_exit", "exit_roller"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-40, el=30, focus=(125, 0, 195), dist=300)
S("20-tooth pulleys and the 122 mm belt loop", [
    "Slide a 20-tooth GT2 pulley (5 mm bore) onto the front end of the feed shaft and the exit shaft.",
    "Slip the GT2 belt loop (6 mm wide, 122 mm long) over both pulleys; push the exit bearings back to tension it.",
    "Tighten both pulley grub screws (M3 x 4) now."],
  parts=["loop_pulleys_122"], hide=NOHOOD + TOWER, ghost=["feeder_base"], az=-60, el=25, focus=(110, -62, 195), dist=260,
  warn="Tighten both grub screws now. Later you can only reach them through the bay window with a long ball-end key.")
S("Feed-motor standoff", [
    "Hold the standoff against the back wall and fasten it with 4 x M3 x 10 screws into the heat-set inserts. The upper two go into the tab above the hopper floor."],
  parts=["motor_standoff_feed"], screws=["feed-motor standoff -> base"], hide=NOHOOD + TOWER, az=150, el=30, focus=(95, 90, 160), dist=330)
S("Feed motor on the standoff", [
    "Place the NEMA 17 stepper motor (StepperOnline 17HS19-2004S1) on the standoff, shaft pointing into the base.",
    "4 x M3 x 8 screws into the motor's threaded holes. The heads sit inside the standoff: use an L-shaped hex key through its open top or bottom."],
  parts=["nema_feed"], screws=["feed motor -> standoff"], hide=NOHOOD + TOWER, az=150, el=25, focus=(95, 90, 190), dist=330)
S("Shaft coupler", [
    "Slide the 5 mm to 5 mm flexible coupler over the motor shaft and the feed shaft end. Tighten both set screws through the open top of the standoff."],
  parts=["coupler_feed"], hide=NOHOOD + TOWER, ghost=["motor_standoff_feed"], az=130, el=25, focus=(95, 62, 192), dist=230)
S("Start idler slider (back post)", [
    "Drop an idler slider into the pocket in the back post top, heat-set insert toward the hopper."],
  parts=["idler_slider_back"], hide=NOHOOD + TOWER, az=-40, el=45, focus=(133, 35, 235), dist=180)
S("Start idler pulley (back post)", [
    "Put two 685ZZ bearings into the idler pulley. Hold the pulley between the posts.",
    "Push a 23 mm piece of 5 mm rod in from outside the post: through the outer slot, the slider (press fit; a vise or a few light taps), the inner slot and the pulley."],
  parts=["idler_b", "idler_stub_b"], hide=NOHOOD + TOWER, az=-40, el=40, focus=(133, 30, 225), dist=230)
S("Tension screw (back post)", [
    "M3 x 20 screw from the post's hopper-side face (X 115) into the slider's insert. Snug for now; you tension the belt with it later."],
  parts=[], screws=["start idler tension (back)"], hide=NOHOOD + TOWER, az=-40, el=30, focus=(125, 30, 230), dist=210)
S("Start idler (front post): slider, pulley, rod, screw", [
    "Same thing on the front post: idler slider into the pocket, 685ZZ bearings in the pulley, 23 mm rod pushed in from outside, then the M3 x 20 tension screw."],
  parts=["idler_slider_front", "idler_f", "idler_stub_f"], screws=["start idler tension (front)"], hide=NOHOOD + TOWER, az=-40, el=30, focus=(133, -30, 225), dist=260)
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
sec("3 · Wiring the bay", "The Mean Well power supply goes in on the next page of work; the 24 V wires that start there are drawn here so you can see where they will go. Every cable and its length is in WIRING.md. Wire colors: cyan = the cable you're adding now, brown = already on.")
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
sec("4 · Scan module", "This is the middle section with the camera hood. The power supply goes in before the module goes next to the feeder base.")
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
    "Slide the Mean Well LRS-100-24 power supply in from the feeder end, over the cradles, terminals toward the feeder, vented cover facing the back of the machine.",
    "A zip tie round the supply and each cradle's base."],
  parts=["psu", "psu_body"], hide=NOHOOD + TOWER + ["scan_side_front"], az=-30, el=25, focus=(245, 0, 85), dist=520, warn="Do this before the scan module goes next to the feeder base.")
S("Mains inlet into its plate", [
    "Snap the IEC mains inlet with switch and fuse (3Dman, B07RQV2NPN) into the inlet plate. The plate is thinned to 2.5 mm round the cutout for its clips."],
  parts=["inlet_plate", "iec_inlet"], hide=NOHOOD + TOWER, az=170, el=22, focus=(235, 60, 100), dist=430)
S("Inlet plate on the back wall", [
    "4 x M3 x 8 screws through the plate into the back wall's inserts."],
  screws=["inlet plate"], hide=NOHOOD + TOWER, az=170, el=22, focus=(235, 60, 100), dist=430)
S("Mains wiring: inlet to power supply", [
    "Use the inlet's own pre-wired 18 AWG leads. Ferrules on the ends (crimper kit), live (L) and neutral (N) and earth to the matching terminals on the Mean Well.",
    "Earth to the power supply's earth screw."],
  wires=["Mains (IEC inlet"], hide=NOHOOD + TOWER + ["scan_side_front"], az=-30, el=35, focus=(250, 30, 100), dist=420, warn="Check twice: L, N, earth. Unplugged while you wire.")
S("24 V to the motor board and the 6 V step-down", [
    "22 AWG silicone wire, red + black, from the PSU +V / -V terminals, through the pass-through into the bay: one pair to the motor board's VIN terminal, one pair to the 6 V step-down's input.",
    "Cut to length (about 1 m / 39 in each)."],
  wires=["24 V -> SKR Pico", "24 V -> 6 V step-down"], hide=NOHOOD + TOWER + ["scan_side_front", "bay_cover"], az=-35, el=35, focus=(150, 0, 80), dist=520)
S("Belt-home sensor", [
    "Reflective IR sensor module (TCRT5000) under the scan module's back strip: M3 x 6 screw into its insert (or M3 x 8 with a washer).",
    "It looks up at the belt fins as they pass about 3 mm (0.12 in) above it."],
  parts=["home_tcrt", "v_home_pcb"], screws=["belt-home sensor board"], hide=NOHOOD + TOWER, az=170, el=-15, focus=(235, 50, 190), dist=240)
S("Scan floor", [
    "The scan floor lies on the ledges along both strips. No screws.",
    "Tie bar 0 goes at the start of bin module 1."],
  parts=["scan_floor", "tie_bar_0"], hide=NOHOOD + TOWER, az=-30, el=50, focus=(290, 0, 200), dist=520)
S("Bolt the scan module down (front)", [
    "Stand the module against the feeder base. 2 x M5 x 10 screws at the front feet into the T-nuts."],
  screws=["scan module -> rails (front)"], hide=NOHOOD + TOWER, az=-35, el=40, focus=(250, -55, 30), dist=380)
S("Bolt the scan module down (back)", [
    "2 x M5 x 10 at the back feet, through the gaps in the wire channel."],
  screws=["scan module -> rails (back)"], hide=NOHOOD + TOWER, az=160, el=40, focus=(250, 55, 30), dist=380)
S("Belt-home sensor wire", [
    "50 cm (20 in) female-female jumper wires from the belt-home sensor (TCRT5000) out of the hole in the back wall, down the back channel to Y-STOP on the motor board."],
  wires=["Belt-home sensor"], hide=NOHOOD + TOWER + ["scan_side_front"], az=160, el=30, focus=(190, 60, 70), dist=520)

# ====================================================================================================== hood
sec("5 · Hood, lid and camera")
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
    sec(f"{5 + n} · Bin module {n}", "Each module is built complete before the next one goes on: back side, tie bar, front side, door, servo, link, sensors, wires, back panel, joint plates, bin." if k == 0 else "")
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
    S(f"Module {n}: door", [
        "Take the bin out first. Bring the door up from underneath: its barrels go up into the strip's notches (they're open underneath).",
        "Push the 2 mm x 100 mm stainless pin in from the module's open end, through the first frame knuckle, both barrels and the other knuckles, until flush. The door should swing freely."],
      parts=[f"door_{k}"], hide=hide + [f"bin_side_front_{k}"], az=-20, el=45, focus=(cx, 0, 195), dist=360, warn="Door before the servo, and before the next module goes on.")
    S(f"Module {n}: servo into its bracket", [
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
    S(f"Module {n}: servo wire", [
        "Servo's own 25 cm (10 in) lead, plus a servo extension cable (ACEIRMC)" + (" for the longer runs" if k > 1 else "") + ", down the back wall into the window, out into the back channel and along to the hub on module 2."],
      wires=[f"Door servo, bin {n}"], hide=hide + [f"bin_side_front_{k}"], az=150, el=30, focus=(cx, 45, 130), dist=420)
    S(f"Module {n}: emitter wire", [
        "Emitter leads (plus a servo extension where needed) in through the lead slot, down the back wall into the window and the back channel to the hub."],
      wires=[f"Beam emitter, bin {n}"], hide=hide + [f"bin_side_front_{k}"], az=150, el=30, focus=(cx, 45, 130), dist=420)
    S(f"Module {n}: receiver wire", [
        "Receiver leads along the front wall's inner face under the strip's gusset to the module start, across UNDER the tie bar (clear of both doors), then down the back wall into the window and the channel."],
      wires=[f"Beam receiver, bin {n}"], hide=hide, az=-30, el=35, focus=(cx, 0, 150), dist=520)
    S(f"Module {n}: distance-sensor wire", [
        "Four Dupont jumper wires (VIN, GND, SDA, SCL) chained from 50 cm lengths, the same route as the receiver wire, to the I2C multiplexer (TCA9548A) on the hub."],
      wires=[f"Bin-level sensor (VL53L1X), bin {n}"], hide=hide, az=-30, el=35, focus=(cx, 0, 150), dist=520)
    if k == 1:
        S("Hub: servo driver board", [
            "Hub boards go on module 2's back panel. First clip the header solder tails flush under every hub board (or use two layers of foam tape) so they sit flat.",
            "Servo driver board (PCA9685, HiLetgo, I2C address 0x40): on its 4 bosses with 4 x M2 x 8 screws."],
          parts=["hub_pca9685", "v_pca_pcb"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Hub: I/O expander", [
            "I/O expander (MCP23017, CQRobot, address 0x27) on the pads: foam tape plus a zip tie through each slot pair. It reads the 8 break-beam receivers."],
          parts=["hub_mcp23017"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Hub: two I2C multiplexers", [
            "Two I2C multiplexers (TCA9548A, AITRIP): bridge pad A0 on the first (address 0x71), A1 on the second (0x72). Foam tape + zip tie each. They give each distance sensor its own channel."],
          parts=["hub_tca9548a_1", "hub_tca9548a_2"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Hub: 3.3 V regulator", [
            "3.3 V step-down regulator (Pololu D24V5F3, #2842) on its pads, foam tape + zip tie. It powers the logic, sensors and beam emitters from the 6 V bus."],
          parts=["hub_reg_3v3"], hide=hide + ["back_panel_1"], az=175, el=10, focus=(535, 45, 95), dist=330)
        S("Bin bus: 6 V, ground, SDA, SCL", [
            "Four 22 AWG wires (red 6 V, black GND, blue SDA, yellow SCL) from the 6 V step-down and the bay junction, along the back channel, up into the hub window. Twist SDA with GND and SCL with GND.",
            "Pi side: on the Pi's 40-pin header, pin 1 is the corner pin with the square solder pad and the odd pins (1, 3, 5, 7, 9) run along the row nearer the middle of the board. Use three female-female jumper wires 40 cm (16 in) long: pin 3 (SDA, blue), pin 5 (SCL, yellow), pin 9 (GND, black). Count along the odd-pin row: pin 1, pin 3, pin 5 ... pin 9. Leave pins 2 and 6 for the display's power jumpers. Route them out of the pod's back notch, through the slot in the bay cover and into the bay junction.",
            "From the bay junction the loom continues with the 6 V and GND wires along the back wire channel (the channel on the machine's back, at the foot of every bin module) to the hub window on module 2."],
          wires=["Bin bus", "I2C to the bay junction"], hide=hide + ["back_panel_1"], az=160, el=30, focus=(330, 50, 100), dist=800)
    S(f"Module {n}: back panel", [
        "Back panel over the wire window: 4 x M3 x 8 screws." + (" (Module 2: wire the hub first, then fit the hub panel.)" if k == 1 else "")],
      parts=[f"back_panel_{k}"], screws=[f"bin {n}: back panel"] if k in (0, 1, 7) else [("bin 1: back panel", 122 * k)],
      hide=hide, az=155, el=25, focus=(cx, 50, 120), dist=440)
    if k < 7:
        j = k + 1
        S(f"Module {n}: joint plates (front and back)", [
            "Once the next module's walls sit on the rails, put the 2 joint plates across the joint, front and back: 2 x M3 x 8 each, just under the floor line.",
            "They line the walls up and carry the front wall's end. (They are drawn on the next module's page in the final order.)"],
          parts=[f"joint_plate_f{j}", f"joint_plate_b{j}"], screws=["joint plates at joint 1 (front + back)"] if j == 1 else [("joint plates at joint 1 (front + back)", 122 * (j - 1))],
          hide=hide, az=-30, el=35, focus=(x0 + 122, 0, 190), dist=380)
    S(f"Module {n}: bin", [
        "Slide the bin in from the front, between the two fingers under the front wall."],
      parts=[f"bin_{k}"], hide=hide, az=-35, el=35, focus=focus, dist=560)

# bin modules are appended later; the order of sections below follows the scan hood
for _k in range(8):
    module(_k)

# ====================================================================================================== end
sec("14 · End module")
S("End module: sides, tie bar, joint plates", [
    "Back side on the rail: 2 x M5 x 10. Tie bar 8, then the front side. Joint plates to bin module 8: 2 x M3 x 8 each."],
  parts=["end_side_back", "end_side_front", "tie_bar_8", "joint_plate_f8", "joint_plate_b8"],
  screws=["end module -> back rail", "joint plates at joint 8 (front + back)"], hide=NOHOOD + TOWER, az=150, el=30, focus=(1400, 0, 150), dist=520)
S("Drive shaft and pulleys", [
    "Push the drive shaft (5 mm rod) through the end walls (625-2RS bearing in the back wall). Slide the two GT2 drive pulleys on, hubs facing the track. Tighten the grub screws (M3 x 4) with an M3 nut."],
  parts=["shaft_track", "drive_f", "drive_b"], hide=NOHOOD + TOWER, az=150, el=30, focus=(1400, 0, 215), dist=360)
S("Track motor standoff", [
    "Standoff onto the back wall: 4 x M3 x 10."],
  parts=["motor_standoff_track"], screws=["track-motor standoff -> end wall"], hide=NOHOOD + TOWER, az=150, el=30, focus=(1428, 70, 220), dist=300)
S("Track motor and coupler", [
    "Second NEMA 17 stepper (StepperOnline 17HS19-2004S1) on the standoff: 4 x M3 x 8. Then the 5 mm to 5 mm coupler."],
  parts=["nema_track", "coupler_track"], screws=["track motor -> standoff"], hide=NOHOOD + TOWER, az=150, el=30, focus=(1428, 85, 220), dist=340)
S("Track motor cable", [
    "The motor's own 1 m (39 in) cable plus a 2 m XH2.54 4-pin stepper extension (FYSETC, 2 m), down the end module, along the back channel and through the bay to the Y driver on the motor board."],
  wires=["Track motor"], hide=NOHOOD + TOWER, az=160, el=30, focus=(700, 60, 120), dist=1500)
S("End ramp and end cap", [
    "End ramp under the back strip: 2 x M3 x 8 up through its flange into the inserts.",
    "End cap on the end: 4 x M3 x 8 into the inserts in both walls' end faces. End bin."],
  parts=["end_ramp", "end_cap", "bin_8"], screws=["end ramp flange -> back strip", "end cap"], hide=NOHOOD + TOWER, az=-60, el=30, focus=(1420, 0, 200), dist=420)

# ====================================================================================================== belts
sec("15 · Belts and fins")
S("Drill the belts", [
    "Mark the belt center line and drill a 2 mm hole every 61 teeth (122 mm) with the drill jig: 10 holes per belt for the 3-bin build (1220 mm loops), 22 per belt for 9 bins (2684 mm loops)."],
  parts=["belts"], hide=NOHOOD + TOWER, az=-30, el=38, focus=(700, 0, 215), dist=1700)
S("Fins on the belts", [
    "Fin onto the belt, M2 x 6 button-head screw from the tooth side into each fin (mirrored fins on the front belt). A silicone square in each fin face."],
  parts=[], hide=NOHOOD + TOWER, az=-35, el=35, focus=(160, 0, 220), dist=420)
S("Belts round the idlers and drive pulleys", [
    "GT2 10 mm belts round the start idlers and drive pulleys. Tension with the two M3 x 20 screws in the post faces.",
    "Fin gauge: both fins of a pair must drop into their notches together. If not, loosen one drive pulley's grub screw, turn it, and tighten."],
  hide=NOHOOD + TOWER, az=-35, el=35, focus=(160, 0, 220), dist=420)

# ====================================================================================================== pod
sec("16 · Screen pod and power-up")
S("Screen cradle with the display", [
    "Raspberry Pi 5 (with Active Cooler) on the back of the Touch Display 2 (7 in), display ribbon and power jumpers as in the display's box.",
    "Display into the cradle, the Pi's port edge up. 4 x M3 x 10 through the cradle's ears into the pod cover later."],
  parts=["screen_cradle", "screen_block"], hide=HOODS + TOWER + ["pod_cover", "pod_standoff", "conv5", "mount_wall_gap"], az=-40, el=20, focus=(190, -130, 250), dist=520)
S("GoPro standoff on the pod cover", [
    "While the cover is empty: 2 x M3 x 12 from inside the cover through the pad on its back wall into the standoff's inserts."],
  parts=["pod_cover", "pod_standoff"], screws=["GoPro standoff -> pod cover (from inside the pod)"], hide=HOODS + TOWER + ["screen_cradle", "screen_block", "conv5", "mount_wall_gap"], az=-50, el=25, focus=(200, -122, 197), dist=320)
S("5 V converter in the pod", [
    "24 V to 5 V USB-C step-down converter on its bosses in the pod cover: 2 x M3 x 8 screws. Then the USB-C plug into the Pi 5."],
  parts=["conv5"], hide=HOODS + TOWER + ["screen_cradle", "screen_block", "mount_wall_gap"], az=-50, el=25, focus=(190, -122, 230), dist=360)
S("Pod cover on the cradle", [
    "Pod cover on: 4 x M3 x 10 screws."],
  screws=["pod cover -> screen cradle ears"], hide=HOODS + TOWER + ["mount_wall_gap"], az=-50, el=20, focus=(190, -125, 250), dist=480)
S("Wall mount on the scan module", [
    "Wall mount flat on the scan module's front wall: 2 x M3 x 8 into its inserts. Pod onto it (M5 thumbscrew), tilt about 15° back."],
  parts=["mount_wall_gap"], screws=["screen wall mount"], hide=HOODS + TOWER, az=-50, el=20, focus=(190, -110, 250), dist=520)
S("USB to the motor board and the camera ribbon", [
    "USB-A to USB-C data cable, 50 cm (20 in), from the Pi's USB-A port to the motor board, with the I2C wires in the black braided sleeve through the bay-cover slot.",
    "Camera ribbon (500 mm, 22-pin to 15-pin): out of the pod's back, across the gap above the conveyor walls, up the hood's left side (never crease it) and into the camera."],
  wires=["USB to the motor board", "I2C to the bay junction", "24 V -> 5 V USB-C converter"], hide=TOWER, az=-40, el=25, focus=(190, -90, 120), dist=700)
S("Done: the whole machine", [
    "Before the first run follow machine/README.md, step 3, 'Set up and test, one part at a time'. Power up with the lid off and check each sensor on its own.",
    "Going from 3 bins to 9: unplug the end module's cables, take its joint plates off, bolt modules 3-8 on in order (each complete), then the end module back on."],
  hide=TOWER, az=-35, el=28, focus=(700, 0, 150), dist=2000)
