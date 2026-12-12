"""Makes assembly/cards/NNN.png: close, dimensioned pictures for the cutting steps and a wiring strip under the module wire renders.
Run after steps2.py changes (cards are keyed by step index, looked up by title). build_guide2.py prefers a card over a render."""
import os, re, sys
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
    im, d = canvas(760, "Cut the rails: 4 sticks of 2020 extrusion, 1000 mm (39.4 in) each", "red mark = saw cut. Cut square, then deburr.")
    sc = 1720 / 1000
    bar(d, 40, 150, 70, 1000, [("back rail, part 1: the whole stick", 1000)], "Stick A", sc)
    bar(d, 40, 290, 70, 1000, [("back rail, part 2", 462)], "Stick B", sc)
    bar(d, 40, 430, 70, 1000, [("second back rail", 976)], "Stick C", sc)
    bar(d, 40, 570, 70, 1000, [("front rail", 355)], "Stick D", sc)
    footer(d, 700, ["Stick A + the 462 mm piece from B, end to end with 2 joining plates (SeekLiny) = back rail 1462 mm (57.6 in)."])
    return im

def card_shafts():
    im, d = canvas(470, "Cut the 5 mm steel rods (2 rods, 300 mm / 11.8 in each)", "A saw cut eats about 2 mm. Chamfer every end afterwards (next step).")
    sc = 1720 / 300
    bar(d, 40, 160, 80, 300, [("feed shaft", SHAFT["shaft_feed"]), ("exit shaft", SHAFT["shaft_exit"])], "Rod 1", sc)
    bar(d, 40, 300, 80, 300, [("drive shaft", SHAFT["shaft_track"]), ("pressure axle", SHAFT["shaft_pressure"]),
                              ("stub", SHAFT["idler_stub_b"]), ("stub", SHAFT["idler_stub_b"])], "Rod 2", sc)
    footer(d, 410, [f"Feed {mm_in(SHAFT['shaft_feed'])} · exit {mm_in(SHAFT['shaft_exit'])} · drive {mm_in(SHAFT['shaft_track'])} · axle {mm_in(SHAFT['shaft_pressure'])} · 2 stubs {mm_in(SHAFT['idler_stub_b'])}"])
    return im

def card_deburr():
    im, d = canvas(520, "Chamfer the rod ends and test the fit", "Do this on every rod end, both ends of all six pieces.")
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

def card_belts():
    im, d = canvas(420, "Drill the 10 mm GT2 track belts: a 2 mm hole every 122 mm (61 teeth)", "Lay the loop out flat. Mark with the jig, drill by hand with the pin vise.")
    x, y, L = 60, 190, 1680; sc = L / 1220
    d.rectangle([x, y, x + L, y + 70], fill="#1f2937", outline=INK)
    for k in range(10):
        hx = x + (61 + 122 * k) * sc
        if hx > x + L - 5: break
        d.ellipse([hx - 9, y + 26, hx + 9, y + 44], fill="#f8fafc", outline="#dc2626", width=3)
    d.line([x + 61 * sc, y - 28, x + 183 * sc, y - 28], fill=INK, width=3); d.text((x + 122 * sc, y - 52), "122 mm (4.8 in)", font=F(20, True), fill=INK, anchor="mm")
    d.text((x, y + 90), "3-bin build: 1220 mm (48 in) loops, 10 holes each.   9-bin build: 2684 mm (105.7 in) loops, 22 holes each.   Two belts.", font=F(20), fill=INK)
    d.text((x, y + 122), "Measure the first hole from where you start; the loop is endless, so keep the spacing exact all the way round.", font=F(19), fill=MUT)
    return im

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
             "Drill the GT2 track belts": card_belts, "Cut the braided sleeves": card_sleeves, "Bin-bus trunk and its sleeve": card_bus}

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

def compose(i, kind, n, label):
    src = os.path.join(HERE, "img2", f"{i:03d}.jpg")
    if not os.path.exists(src): return
    r = Image.open(src).convert("RGB")
    s = strip(r.width, kind, n, label)
    out = Image.new("RGB", (r.width, r.height + s.height), "white"); out.paste(r, (0, 0)); out.paste(s, (0, r.height))
    out.save(os.path.join(OUT, f"{i:03d}.png"))

for f in os.listdir(OUT): os.remove(os.path.join(OUT, f))
for i, st in enumerate(STEPS):
    t = st["title"]
    if t in CUT_CARDS:
        CUT_CARDS[t]().save(os.path.join(OUT, f"{i:03d}.png")); continue
    m = re.match(r"Module (\d+): (servo wire|emitter wire|receiver wire|distance-sensor wire)$", t)
    if m:
        kind = {"servo wire": "servo", "emitter wire": "emitter", "receiver wire": "receiver", "distance-sensor wire": "tof"}[m.group(2)]
        compose(i, kind, int(m.group(1)), int(m.group(1)))
    elif t.startswith("End bin, its distance sensor"):
        compose(i, "tof", 9, 9)
print("cards:", len(os.listdir(OUT)))
