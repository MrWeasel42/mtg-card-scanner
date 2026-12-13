#!/usr/bin/env python3
"""Give every GND copper island (F.Cu and B.Cu) a via so no GND pad is stranded. usage: fix_islands.py in.kicad_pcb out.kicad_pcb"""
import sys, pcbnew
from pcbnew import FromMM as mm, VECTOR2I
inp, out = sys.argv[1], sys.argv[2]
b = pcbnew.LoadBoard(inp)
GND = b.FindNet("GND")
def fill(): pcbnew.ZONE_FILLER(b).Fill(b.Zones())
def has_hole_conn(ps, i):
    for t in b.GetTracks():
        if t.Type() == pcbnew.PCB_VIA_T and t.GetNetname() == "GND" and ps.Contains(t.GetPosition(), i): return True
    for f in b.GetFootprints():
        for p in f.Pads():
            if p.GetNetname() == "GND" and p.HasHole() and ps.Contains(p.GetPosition(), i): return True
    return False
import math
mmv = pcbnew.ToMM
segs, vias_o, pads_o = [], [], []
def collect():
    segs.clear(); vias_o.clear(); pads_o.clear()
    for t in b.GetTracks():
        if t.GetNetname() == "GND": continue
        if t.Type() == pcbnew.PCB_VIA_T:
            vias_o.append((mmv(t.GetPosition().x), mmv(t.GetPosition().y), mmv(t.GetWidth()) / 2))
        else:
            segs.append((mmv(t.GetStart().x), mmv(t.GetStart().y), mmv(t.GetEnd().x), mmv(t.GetEnd().y), mmv(t.GetWidth()) / 2))
    for f in b.GetFootprints():
        for p in f.Pads():
            if p.GetNetname() == "GND" and not p.HasHole(): continue
            bb = p.GetBoundingBox()
            pads_o.append((mmv(bb.GetLeft()), mmv(bb.GetTop()), mmv(bb.GetRight()), mmv(bb.GetBottom()), p.HasHole() and p.GetNetname() != "GND" or not p.HasHole() or p.GetNetname() != "GND"))
def ok_spot(x, y, r=0.3, clr=0.2):
    for (x1, y1, x2, y2, hw) in segs:
        dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
        t = 0 if L == 0 else max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / L))
        if math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) < r + hw + clr: return False
    for (vx, vy, vr) in vias_o:
        if math.hypot(x - vx, y - vy) < r + vr + clr: return False
    for (l, t_, rr, bt, _) in pads_o:
        if l - r - clr < x < rr + r + clr and t_ - r - clr < y < bt + r + clr: return False
    return True
collect()
added = failed = 0
for rnd in range(3):
    fill(); changed = False
    for layer in (pcbnew.F_Cu, pcbnew.B_Cu):
        for z in b.Zones():
            if z.GetFirstLayer() != layer or z.GetNetname() != "GND": continue
            ps = z.GetFilledPolysList(layer)
            for i in range(ps.OutlineCount()):
                if has_hole_conn(ps, i): continue
                bb = ps.Outline(i).BBox(); done = False
                import math
                cx, cy = (bb.GetLeft() + bb.GetRight()) // 2, (bb.GetTop() + bb.GetBottom()) // 2
                pts = [(x, y) for x in range(bb.GetLeft(), bb.GetRight(), mm(0.1)) for y in range(bb.GetTop(), bb.GetBottom(), mm(0.1))]
                pts.sort(key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2)
                for (x, y) in pts:
                    ok = ok_spot(mmv(x), mmv(y)) and ps.Contains(VECTOR2I(x, y), i) and all(ps.Contains(VECTOR2I(x + int(mm(0.3) * math.cos(a * 0.7854)), y + int(mm(0.3) * math.sin(a * 0.7854))), i) for a in range(8))
                    if ok:
                        v = pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(x, y)); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(GND); b.Add(v); vias_o.append((mmv(x), mmv(y), 0.3)) if False else None
                        added += 1; changed = True; done = True; break
                if not done and rnd == 2: failed += 1
    if not changed: break
fill()
for t in list(b.GetTracks()):
    if t.Type() == pcbnew.PCB_VIA_T:
        for f in b.GetFootprints():
            for p in f.Pads():
                if p.HasHole() and p.GetNetname() != "" or p.HasHole():
                    dd = math.hypot(mmv(t.GetPosition().x) - mmv(p.GetPosition().x), mmv(t.GetPosition().y) - mmv(p.GetPosition().y))
                    if dd > 0.001 and dd < mmv(p.GetDrillSize().x) / 2 + 0.15 + 0.35: b.Remove(t); break
            else: continue
            break
# dedupe co-located vias
seen = {}
for t in list(b.GetTracks()):
    if t.Type() == pcbnew.PCB_VIA_T:
        k = (t.GetPosition().x, t.GetPosition().y)
        if k in seen: b.Remove(t)
        else: seen[k] = t
pcbnew.SaveBoard(out, b)
print("island vias added", added, "islands with no room", failed)
