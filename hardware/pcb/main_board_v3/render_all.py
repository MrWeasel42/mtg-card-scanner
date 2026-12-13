#!/usr/bin/env python3
"""usage: render_all.py board.kicad_pcb out_dir  -> top, bottom, In1, In2 PNGs + a 2x2 sheet"""
import subprocess, sys, os
from PIL import Image, ImageDraw, ImageFont
brd, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
views = [("top", "F.Cu,F.Silkscreen,Edge.Cuts", False, "TOP (F.Cu + silkscreen)"),
         ("bottom", "B.Cu,B.Silkscreen,Edge.Cuts", True, "BOTTOM (B.Cu + silkscreen, mirrored)"),
         ("inner1_gnd", "In1.Cu,Edge.Cuts", False, "INNER 1 (ground plane)"),
         ("inner2_signals", "In2.Cu,Edge.Cuts", False, "INNER 2 (signals)")]
ims = []
for name, layers, mirror, title in views:
    svg = f"/tmp/_{name}.svg"
    cmd = ["kicad-cli", "pcb", "export", "svg", "--page-size-mode", "2", "--exclude-drawing-sheet", "-l", layers, "-o", svg, brd]
    if mirror: cmd.insert(4, "--mirror")
    subprocess.run(cmd, capture_output=True)
    png = os.path.join(out, f"{name}.png")
    subprocess.run(["rsvg-convert", "-w", "1500", "-b", "white", svg, "-o", png], check=True)
    ims.append((title, Image.open(png).convert("RGB")))
w = max(i.width for _, i in ims); h = max(i.height for _, i in ims)
sheet = Image.new("RGB", (w * 2 + 30, (h + 60) * 2 + 10), "white")
d = ImageDraw.Draw(sheet)
try: font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)
except Exception: font = None
for k, (t, im) in enumerate(ims):
    x = (k % 2) * (w + 30); y = (k // 2) * (h + 70)
    d.text((x + 10, y + 8), t, fill="black", font=font)
    sheet.paste(im, (x, y + 55))
sheet.save(os.path.join(out, "all_layers.png"))
print("ok", [n for n, *_ in views])
