#!/usr/bin/env python3
"""autofix.py run_dir : read drc.txt, try fix_routes for each pad-pad unconnected pair; writes r_fix.kicad_pcb"""
import re, sys, subprocess, shutil, os
d = sys.argv[1]; os.chdir(d)
txt = open("drc.txt").read()
pairs = []
for blk in txt.split("[unconnected_items]")[1:]:
    items = re.findall(r"@\(.*?\): (?:Pad|PTH pad) (\S+) \[(.*?)\] of (\S+)", blk.split("[")[0] if False else blk[:600])
    if len(items) >= 2:
        a, b = items[0], items[1]
        if a[1] != "GND": pairs.append((f"{a[2]}.{a[0]}", f"{b[2]}.{b[0]}", a[1]))
cur = "r2.kicad_pcb"; n = 0
for a, b, net in pairs:
    nxt = f"fx{n}.kicad_pcb"
    r = subprocess.run(["python3", "../../tools/fix_routes.py", cur, nxt, f"{a},{b}"], capture_output=True, text=True, env=dict(os.environ, W=("0.3" if net[2:4] in ("OA","OB") else "0.15"))).stdout.strip().splitlines()
    last = r[-1] if r else ""
    print(net, a, b, "->", last[:60])
    if last.startswith("routed"): cur = nxt; n += 1
shutil.copy(cur, "r_fix.kicad_pcb"); shutil.copy("b.kicad_pro", "r_fix.kicad_pro")
