#!/usr/bin/env python3
"""For every GND SMD pad the DRC reports unconnected, add a via + short stub. usage: stub_gnd.py in out drc.txt"""
import sys, re, math, pcbnew
from pcbnew import FromMM as mm, VECTOR2I
inp, out, drc = sys.argv[1:4]
b = pcbnew.LoadBoard(inp); mmv = pcbnew.ToMM
GND = b.FindNet("GND")
want = set(re.findall(r"Pad (\S+) \[GND\] of (\S+) on", open(drc).read()))
segs, vias_o, pads_o = [], [], []
for t in b.GetTracks():
    if t.Type() == pcbnew.PCB_VIA_T:
        vias_o.append((mmv(t.GetPosition().x), mmv(t.GetPosition().y), mmv(t.GetWidth()) / 2, t.GetNetname()))
    else:
        segs.append((mmv(t.GetStart().x), mmv(t.GetStart().y), mmv(t.GetEnd().x), mmv(t.GetEnd().y), mmv(t.GetWidth()) / 2, t.GetNetname(), t.GetLayer()))
for f in b.GetFootprints():
    for p in f.Pads():
        bb = p.GetBoundingBox()
        pads_o.append((mmv(bb.GetLeft()), mmv(bb.GetTop()), mmv(bb.GetRight()), mmv(bb.GetBottom()), p.GetNetname(), f.GetReference(), p.GetNumber()))
def dist_seg(x, y, s):
    x1, y1, x2, y2 = s[:4]; dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / L)); return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
def free(x, y, r, clr=0.2, ignore=None, layer=None):
    for s in segs:
        if s[5] == "GND": continue
        if layer is not None and s[6] != layer: continue
        if dist_seg(x, y, s) < r + s[4] + clr: return False
    for (vx, vy, vr, vn) in vias_o:
        if vn != "GND" and math.hypot(x - vx, y - vy) < r + vr + clr: return False
    for (l, t_, rr, bt, nn, ref, num) in pads_o:
        if nn == "GND" or (ref, num) == ignore: continue
        if l - r - clr < x < rr + r + clr and t_ - r - clr < y < bt + r + clr: return False
    return True
done = 0; bad = []
for f in b.GetFootprints():
    for p in f.Pads():
        if (p.GetNumber(), f.GetReference()) not in want: continue
        px, py = mmv(p.GetPosition().x), mmv(p.GetPosition().y); placed = False
        for d in [x * 0.25 for x in range(4, 22)]:
            for a in range(0, 360, 15):
                x, y = px + d * math.cos(math.radians(a)), py + d * math.sin(math.radians(a))
                if not free(x, y, 0.25, 0.15): continue
                # stub clear along the way on F.Cu
                if all(free(px + (x - px) * k / 8, py + (y - py) * k / 8, 0.1, 0.15, (f.GetReference(), p.GetNumber()), pcbnew.F_Cu) for k in range(1, 8)):
                    v = pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(mm(x), mm(y))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(GND); b.Add(v)
                    tr = pcbnew.PCB_TRACK(b); tr.SetStart(p.GetPosition()); tr.SetEnd(VECTOR2I(mm(x), mm(y))); tr.SetWidth(mm(0.2)); tr.SetLayer(pcbnew.F_Cu); tr.SetNet(GND); b.Add(tr)
                    placed = True; break
            if placed: break
        done += placed
        if not placed: bad.append((f.GetReference(), p.GetNumber()))
pcbnew.ZONE_FILLER(b).Fill(b.Zones())
pcbnew.SaveBoard(out, b)
print("stubs added", done, "failed", bad)
