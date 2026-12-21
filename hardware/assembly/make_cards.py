"""Makes assembly/cards/<key>.png: close, dimensioned pictures for the cutting steps and a wiring strip under the module wire renders.
usage: python3 make_cards.py [step keys...] (default: all). Cards are named by step key, looked up by title. build_guide2.py prefers a card over a render."""
import math, os, re, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import steps2
from steps2 import STEPS, SHAFT, BUS_SLEEVE, _RUNS

OUT = os.path.join(HERE, "cards"); os.makedirs(OUT, exist_ok=True)
FD = "/usr/share/fonts/truetype/dejavu/"
def F(sz, b=False): return ImageFont.truetype(FD + ("DejaVuSans-Bold.ttf" if b else "DejaVuSans.ttf"), sz)
INK, MUT, PAPER = "#14212b", "#55646e", "#ffffff"
COL = {"red": "#e11d48", "black": "#111827", "blue": "#2563eb", "yellow": "#eab308", "white": "#94a3b8", "pink": "#ec4899", "orange": "#f97316", "green": "#0d9488"}
PIECE = ["#f59e0b", "#38bdf8", "#34d399", "#a78bfa", "#fb7185", "#fbbf24"]
W = 1800

def mm_in(v): return f"{v:g} mm ({v / 25.4:.2f} in)"

def canvas(h, title, sub=""):
    im = Image.new("RGB", (W, h), PAPER); d = ImageDraw.Draw(im)
    d.text((40, 28), title, font=F(34, True), fill=INK)
    if sub: d.text((40, 76), sub, font=F(20), fill=MUT)
    return im, d

def bar(d, x, y, h, stock, pieces, label, scale, kerf=2.0):
    """stock bar with cut pieces; pieces = [(name, length)]; the rest is shown as an offcut"""
    d.text((x, y - 30), label, font=F(21, True), fill=INK)
    d.rectangle([x, y, x + stock * scale, y + h], fill="#e5e7eb", outline=INK, width=2)
    pos = 0.0
    for i, (nm, ln) in enumerate(pieces):
        x0 = x + pos * scale; x1 = x + (pos + ln) * scale
        d.rectangle([x0, y, x1, y + h], fill=PIECE[i % len(PIECE)], outline=INK, width=2)
        big = (x1 - x0) > 150
        txt = f"{ln:g} mm"
        d.text(((x0 + x1) / 2, y + h / 2 - (12 if big else 0)), txt, font=F(22 if big else 16, True), fill=INK, anchor="mm")
        if big: d.text(((x0 + x1) / 2, y + h / 2 + 14), f"{ln / 25.4:.2f} in", font=F(17), fill=INK, anchor="mm")
        d.text((x0 + 4, y + h + 8), nm, font=F(17), fill=INK)
        pos += ln
        d.line([x1 + kerf * scale / 2, y - 8, x1 + kerf * scale / 2, y + h + 8], fill="#dc2626", width=3)   # saw cut
        pos += kerf
    left = stock - pos + kerf
    if left > 4:
        x0 = x + (pos - kerf) * scale
        d.text(((x0 + x + stock * scale) / 2, y + h / 2), f"offcut {left:.0f} mm" if left > 60 else "offcut", font=F(17), fill=MUT, anchor="mm")

def footer(d, y, lines):
    for i, t in enumerate(lines): d.text((40, y + i * 30), t, font=F(21), fill=INK if i == 0 else MUT)

def card_rails():
    im, d = canvas(780, "Cut the rails: 4 sticks of 2020 extrusion, 1000 mm (39.4 in) each", "red mark = saw cut. Cut square, then deburr.")
    sc = 1720 / 1000
    bar(d, 40, 150, 70, 1000, [("back rail, part 1: the whole stick", 1000)], "Stick A", sc)
    bar(d, 40, 290, 70, 1000, [("back rail, part 2", 522), ("take-up foot", 55)], "Stick B", sc)
    bar(d, 40, 430, 70, 1000, [("second back rail", 976)], "Stick C", sc)
    bar(d, 40, 570, 70, 1000, [("front rail", 355)], "Stick D", sc)
    footer(d, 700, ["Stick A + the 522 mm (20.6 in) piece from B, end to end with 2 joining plates (SeekLiny) = back rail 1522 mm (59.9 in).",
                    "The 55 mm (2.2 in) piece goes under the front foot of the 9-bin take-up module."])
    return im

def card_shafts():
    im, d = canvas(470, "Cut the 5 mm steel rods (2 rods, 300 mm / 11.8 in each)", "A saw cut eats about 2 mm. Chamfer every end afterwards (next step).")
    sc = 1720 / 300
    bar(d, 40, 160, 80, 300, [("feed shaft", SHAFT["shaft_feed"]), ("exit shaft", SHAFT["shaft_exit"])], "Rod 1", sc)
    bar(d, 40, 300, 80, 300, [("drive shaft", SHAFT["shaft_track"]), ("pressure axle", SHAFT["shaft_pressure"]),
                              *[("stub", SHAFT["idler_stub_b"])] * 4], "Rod 2", sc)
    footer(d, 410, [f"Feed {mm_in(SHAFT['shaft_feed'])} · exit {mm_in(SHAFT['shaft_exit'])} · drive {mm_in(SHAFT['shaft_track'])} · axle {mm_in(SHAFT['shaft_pressure'])} · 4 stubs {mm_in(SHAFT['idler_stub_b'])}"])
    return im

def card_deburr():
    im, d = canvas(520, "Chamfer the rod ends and test the fit", "Do this on every rod end, both ends of all eight pieces.")
    y = 200; x0, x1 = 120, 1400
    d.polygon([(x0, y + 12), (x0 + 28, y), (x1 - 28, y), (x1, y + 12), (x1, y + 88), (x1 - 28, y + 100), (x0 + 28, y + 100), (x0, y + 88)], fill="#cbd5e1", outline=INK)
    d.polygon([(x1, y + 12), (x1 - 28, y), (x1 - 28, y + 100), (x1, y + 88)], fill="#94a3b8", outline=INK)
    d.text((x1 + 30, y + 50), "end", font=F(20), fill=MUT, anchor="lm")
    d.line([(x1 - 28, y - 44), (x1 - 28, y - 4)], fill="#dc2626", width=3); d.text((x1 - 330, y - 62), "chamfer: about 0.5 mm (0.02 in) at 45°", font=F(21, True), fill="#dc2626", anchor="mm")
    d.rectangle([700, y + 30, 760, y + 70], fill="#fde68a", outline=INK); d.text((730, y + 130), "optional flat", font=F(19), fill=INK, anchor="mm")
    d.text((730, y + 156), "2 mm wide, 8 mm long (grub screw seat)", font=F(18), fill=MUT, anchor="mm")
    d.ellipse([1500, 140, 1700, 340], outline=INK, width=6); d.ellipse([1560, 200, 1640, 280], fill="#cbd5e1", outline=INK, width=3)
    d.text((1600, 372), "625-2RS bearing", font=F(19, True), fill=INK, anchor="mm"); d.text((1600, 398), "the rod must slide in by hand", font=F(17), fill=MUT, anchor="mm")
    footer(d, 450, ["Use the flat file (or a grinder wheel for a second), then wipe off the burr."])
    return im

def card_belts(pitch=122, teeth=61, loop=1220, holes=10):
    im, d = canvas(520, f"Drill the {loop} mm belts: a 2 mm hole every {pitch} mm ({teeth} teeth)", f"{loop} mm ({loop / 25.4:.1f} in) loops, {holes} holes each, two belts. Drill by hand with the pin vise. First {min(holes, 10)} holes shown.")
    x, y, L = 60, 200, 1680; sc = L / 1220
    d.rectangle([x, y, x + L, y + 70], fill="#1f2937", outline=INK)
    for k in range(10):
        hx = x + (61 + pitch * k) * sc
        d.ellipse([hx - 9, y + 26, hx + 9, y + 44], fill="#f8fafc", outline="#dc2626", width=3)
    a, b = x + 61 * sc, x + (61 + pitch) * sc
    d.line([a, y - 22, b, y - 22], fill=INK, width=3)
    for q in (a, b): d.line([q, y - 32, q, y - 12], fill=INK, width=3)
    d.text(((a + b) / 2, y - 46), f"{pitch} mm ({pitch / 25.4:.2f} in)", font=F(20, True), fill=INK, anchor="mm")
    # the jig over two holes: slide it until its first hole sits on the last drilled one
    j0, j1 = x + (61 + pitch * 2 - 25) * sc, x + (61 + pitch * 3 + 25) * sc
    d.rounded_rectangle([j0, y - 8, j1, y + 78], radius=8, outline="#e8660b", width=6)
    if pitch == 120:
        for q in (0.44, 0.56): d.rectangle([j0 + (j1 - j0) * q - 9, y - 10, j0 + (j1 - j0) * q + 9, y + 6], fill=PAPER, outline="#e8660b", width=3)
    d.text(((j0 + j1) / 2, y + 100), f"{pitch} mm jig ({'two notches on one lip' if pitch == 120 else 'no notches'})", font=F(20, True), fill="#b45309", anchor="mm")
    d.text((x, y + 140), "Jig's first hole over the last hole you drilled, drill the next one, slide on.", font=F(22, True), fill=INK)
    d.text((x, y + 178), f"After hole {holes} the jig's far hole lands exactly on hole 1. If it doesn't, a tooth was skipped somewhere.", font=F(21), fill=INK)
    d.text((x, y + 214), "Belt teeth down in the jig's ridges. Holes sit on the belt's center line.", font=F(19), fill=MUT)
    return im

def card_belts_120(): return card_belts(120, 60, 3000, 25)

def card_sleeves():
    im, d = canvas(440, "Cut the braided sleeves (1/4 in, Alex Tech)", "Seal each cut end with a lighter so the braid does not fray.")
    sc = 1700 / BUS_SLEEVE
    bar(d, 60, 150, 70, BUS_SLEEVE, [("bin-bus sleeve", BUS_SLEEVE)], "Bin-bus sleeve", sc, kerf=0)
    bar(d, 60, 290, 70, BUS_SLEEVE, [("Pi loom sleeve", 200)], "Pi loom sleeve (same scale)", sc, kerf=0)
    d.text((60, 400), f"Bin bus: {mm_in(BUS_SLEEVE)}.   Pi loom: {mm_in(200)}.", font=F(21, True), fill=INK)
    return im

def card_bus():
    need = _RUNS["Bin bus (6 V, GND, SDA, SCL)"]["need"]
    im, d = canvas(520, f"Bin-bus trunk: 4 wires of {mm_in(need)}, sleeve {mm_in(BUS_SLEEVE)}", "Slide the sleeve on BEFORE soldering or crimping anything on the far end.")
    x, L = 60, 1700; sc = L / need
    names = [("red", "6 V (red)"), ("black", "GND (black)"), ("blue", "SDA (blue)"), ("yellow", "SCL (yellow)")]
    for i, (c, nm) in enumerate(names):
        y = 170 + i * 34
        d.line([x, y, x + L, y], fill=COL[c], width=12)
        d.text((x + L + 8, y), "", font=F(16))
        d.text((x + 6, y - 28), nm if i == 0 else "", font=F(16), fill=INK)
    s0 = x + 120 * sc; s1 = s0 + BUS_SLEEVE * sc
    d.rounded_rectangle([s0, 150, s1, 320], radius=14, outline=INK, width=4, fill=None)
    d.text(((s0 + s1) / 2, 345), f"braided sleeve {BUS_SLEEVE} mm, starts 120 mm (4.7 in) from the bay end", font=F(21, True), fill=INK, anchor="mm")
    d.text((x, 395), "bay end (to the 6 V step-down and the Pi loom jumpers)", font=F(19), fill=MUT)
    d.text((x + L, 395), "board end (module 2's back panel)", font=F(19), fill=MUT, anchor="ra")
    d.text((x, 440), "Strip 5 mm (0.2 in) from each end and tin it. Twist SDA with GND and SCL with GND, about one twist every 2 cm (0.8 in).", font=F(20), fill=INK)
    return im

CUT_CARDS = {"Cut the three aluminum rails": card_rails, "Cut the steel shafts": card_shafts, "Deburr the shaft ends": card_deburr,
             "Drill the GT2 track belts": card_belts, "Drill the 3000 mm belts, a hole every 120 mm": card_belts_120, "Cut the braided sleeves": card_sleeves, "Bin-bus trunk and its sleeve": card_bus}

# ------------------------------------------------------------------ wiring strips under the module wire renders
def strip(width, kind, n, bin_label):
    """a 3-box strip: the sensor/servo on the left, its wires, the board and pin on the right"""
    H = 330; im = Image.new("RGB", (width, H), "#f8fafc"); d = ImageDraw.Draw(im)
    ch = n - 1
    nine = (bin_label == 9)
    spec = {
      "servo": ("Door servo, bin %d" % n, "EMAX ES08MA II", ["orange", "red", "black"], ["signal / PWM", "V+ (6 V)", "GND"],
                "PCA9685 servo board (HiLetgo)", f"channel {ch}, 3-pin row {ch}", "#fef3c7", "#dbeafe"),
      "emitter": ("Beam emitter, bin %d" % n, "Adafruit 2168, emitter half", ["red", "black"], ["3.3 V", "GND"],
                  "3.3 V regulator (Pololu D24V5F3)", "3.3 V OUT and GND OUT pads (shared)", "#fce7f3", "#ffedd5"),
      "receiver": ("Beam receiver, bin %d" % n, "Adafruit 2168, receiver half", ["white", "red", "black"], ["signal", "3.3 V", "GND"],
                   "MCP23017 I/O expander (CQRobot)", f"signal to GPA{ch}; red to VCC; black to GND", "#ede9fe", "#d1fae5"),
      "tof": ("Bin-level sensor, bin %d" % n, "Pololu VL53L1X", ["blue", "yellow", "red", "black"], ["SDA", "SCL", "VIN", "GND"],
              ("TCA9548A I2C switch #2 (AITRIP, 0x72)" if nine else "TCA9548A I2C switch #1 (AITRIP, 0x71)"),
              (f"channel 0: SD0, SC0, VIN, GND" if nine else f"channel {ch}: SD{ch}, SC{ch}, VIN, GND"), "#dbeafe", "#f3e8ff"),
    }[kind]
    dev, dsub, wires, wl, board, pin, c1, c2 = spec
    d.rectangle([20, 40, 330, H - 40], fill=c1, outline=INK, width=2)
    d.text((175, 100), dev, font=F(20, True), fill=INK, anchor="mm"); d.text((175, 135), dsub, font=F(16), fill=MUT, anchor="mm")
    bx = width - 480
    d.rectangle([bx, 40, width - 20, H - 40], fill=c2, outline=INK, width=2)
    d.text((bx + 230, 100), board, font=F(20, True), fill=INK, anchor="mm")
    d.text((bx + 230, 150), pin, font=F(17), fill=INK, anchor="mm")
    for i, (c, lbl) in enumerate(zip(wires, wl)):
        y = 90 + i * 40
        d.line([330, y, bx, y], fill="#ffffff", width=14); d.line([330, y, bx, y], fill=COL[c], width=8)
        d.text(((330 + bx) / 2, y - 18), lbl, font=F(15), fill=MUT, anchor="mm")
    d.text((width / 2, H - 22), "Wiring for this step (what plugs into which board)", font=F(15), fill=MUT, anchor="mm")
    return im

def route_strip(width):
    """side view of the take-up module, seen from the front: which way the 3000 mm belt goes round the three wheels"""
    H = 620; im = Image.new("RGB", (width, H), "#f8fafc"); d = ImageDraw.Draw(im)
    sc = 3.0; X = lambda x: 560 + (x - 1500.5) * sc; Z = lambda z: 90 + (245 - z) * sc          # CAD mm -> pixels
    xd, zd, zt, xg, zg = 1500.5, 222.0, 116.78, 1478.5, 200.0
    r = 9.9; pts = []
    def arc(cx, cz, rr, a0, a1): pts.extend((X(cx + rr * math.cos(math.radians(a0 + (a1 - a0) * k / 24))), Z(cz + rr * math.sin(math.radians(a0 + (a1 - a0) * k / 24)))) for k in range(25))
    pts.append((20, Z(zd - r))); arc(xg, zg, 12, 90, 0); arc(xd, zt, r, 180, 360); arc(xd, zd, r, 0, 90); pts.append((20, Z(zd + r)))
    for cx, cz, rr, c in ((xd, zd, 8.6, "#f59e0b"), (xd, zt, 8.6, "#38bdf8"), (xg, zg, 10.8, "#34d399")):
        d.ellipse([X(cx - rr), Z(cz + rr), X(cx + rr), Z(cz - rr)], fill=c, outline=INK, width=2)
    d.line(pts, fill="#1f2937", width=9, joint="curve")
    def arrow(x, y, dx, dy):
        d.polygon([(x + 16 * dx, y + 16 * dy), (x - 8 * dx + 12 * dy, y - 8 * dy + 12 * dx), (x - 8 * dx - 12 * dy, y - 8 * dy - 12 * dx)], fill="#dc2626")
    arrow(230, Z(zd - r), 1, 0); arrow(X(xd - r), Z(155), 0, 1); arrow(X(xd + r), Z(170), 0, -1); arrow(230, Z(zd + r), -1, 0)
    tx = 660
    for zz, t, u in ((zd, "Drive pulley (goes in at the next step)", "teeth on the inside, against the pulley"), (zt, "Take-up idler", "belt goes under it; tightening the screw pulls it down")):
        d.line([X(xd + r) + 10, Z(zz), tx - 12, Z(zz)], fill=MUT, width=2)
        d.text((tx, Z(zz) - 26), t, font=F(22, True), fill=INK); d.text((tx, Z(zz) + 4), u, font=F(18), fill=MUT)
    d.line([X(xg) - 40, Z(zg) + 4, 330, 330], fill=MUT, width=2)
    d.text((40, 336), "Guide wheel: belt goes OVER it,", font=F(22, True), fill=INK); d.text((40, 366), "smooth back on the wheel, then straight down", font=F(18), fill=MUT)
    d.text((30, Z(zd + r) - 34), "top run, from the drive back to the start", font=F(18), fill=INK); d.text((30, Z(zd - r) + 12), "bottom run, from the start idlers", font=F(18), fill=INK)
    d.text((width / 2, 24), "Belt path, seen from the front (red = direction of travel)", font=F(20, True), fill=INK, anchor="mm")
    return im

def config_strip(width, bins, pitch, loop, lap):
    H = 330; im = Image.new("RGB", (width, H), "#f8fafc"); d = ImageDraw.Draw(im)
    mono = lambda sz: ImageFont.truetype(FD + "DejaVuSansMono.ttf", sz)
    d.text((30, 18), "machine/sorter/config.yaml", font=F(20, True), fill=INK); d.text((610, 18), "On the Pi, in machine/sorter", font=F(20, True), fill=INK)
    d.rectangle([30, 54, 570, H - 30], fill="#0f172a"); d.rectangle([610, 54, width - 30, H - 30], fill="#0f172a")
    for k, (t, c) in enumerate((("bins:", "#94a3b8"), (f"  in_use: {bins}", "#fbbf24"), ("track:", "#94a3b8"), (f"  fin_pitch_mm: {pitch}", "#fbbf24"), (f"  belt_loop_mm: {loop}", "#fbbf24"))):
        d.text((50, 72 + k * 42), t, font=mono(26), fill=c)
    for k, (t, c) in enumerate((("$ python3 sorter.py --home-only", "#fbbf24"), ("  belt homes, then one full lap", "#94a3b8"), (f"  (about {lap} seconds)", "#94a3b8"), ("Fins measured: lap ... mm,", "#86efac"), ("furthest off ... mm.", "#86efac"))):
        d.text((630, 72 + k * 42), t, font=mono(24), fill=c)
    return im

def compose(key, strip_im):
    src = os.path.join(HERE, "img2", f"{key}.jpg")
    if not os.path.exists(src): return
    r = Image.open(src).convert("RGB"); s = strip_im(r.width)
    out = Image.new("RGB", (r.width, r.height + s.height), "white"); out.paste(r, (0, 0)); out.paste(s, (0, r.height))
    out.save(os.path.join(OUT, f"{key}.png"))

STRIPS = {"takeup_belts": route_strip, "fincheck_a": lambda w: config_strip(w, 3, 122, 1220, 15), "fincheck_b": lambda w: config_strip(w, 9, 120, 3000, 30)}
want = set(sys.argv[1:]) or {st["key"] for st in STEPS}
for f in os.listdir(OUT):                                   # cards of steps that no longer exist
    if f[:-4] not in {st["key"] for st in STEPS}: os.remove(os.path.join(OUT, f))
for st in STEPS:
    t, key = st["title"], st["key"]
    if key not in want: continue
    if t in CUT_CARDS:
        CUT_CARDS[t]().save(os.path.join(OUT, f"{key}.png")); continue
    m = re.match(r"Module (\d+): (servo wire|emitter wire|receiver wire|distance-sensor wire)$", t)
    if m:
        kind = {"servo wire": "servo", "emitter wire": "emitter", "receiver wire": "receiver", "distance-sensor wire": "tof"}[m.group(2)]
        n = int(m.group(1)); compose(key, lambda w: strip(w, kind, n, n))
    elif t.startswith("End bin, its distance sensor"): compose(key, lambda w: strip(w, "tof", 9, 9))
    elif key in STRIPS: compose(key, STRIPS[key])
print("cards:", len(os.listdir(OUT)))
