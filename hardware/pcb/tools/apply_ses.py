"""Apply a Freerouting .ses (Specctra session) result to a KiCad 7 board.
KiCad 7's Python ImportSpecctraSES needs the GUI, so this reads wires and vias directly.
Units in the SES: 10 units per micron  ->  value / 10000 = mm.  Y axis is flipped."""
import re, sys, pcbnew
from pcbnew import FromMM as mm, VECTOR2I
src, ses, dst = sys.argv[1:4]
b = pcbnew.LoadBoard(src)
txt = open(ses).read()
net_blocks = re.split(r"\n\s+\(net ", txt[txt.index("(network_out"):])[1:]
layers = {"F.Cu": pcbnew.F_Cu, "B.Cu": pcbnew.B_Cu, "In1.Cu": pcbnew.In1_Cu, "In2.Cu": pcbnew.In2_Cu}
nw = nv = 0
def P(x, y): return VECTOR2I(mm(float(x) / 10000), mm(-float(y) / 10000))
for blk in net_blocks:
    name = blk.split("\n", 1)[0].strip().strip('"')
    ni = b.FindNet(name)
    for m in re.finditer(r"\(path (\S+) (\d+)\s+([-\d\s]+?)\s*\)", blk):
        lay, w, pts = m.group(1), int(m.group(2)), m.group(3).split()
        pts = [(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)]
        for a, c in zip(pts, pts[1:]):
            t = pcbnew.PCB_TRACK(b)
            t.SetStart(P(*a)); t.SetEnd(P(*c))
            t.SetLayer(layers[lay]); t.SetWidth(mm(w / 10000))
            t.SetNet(ni); b.Add(t); nw += 1
    for m in re.finditer(r'\(via "Via\[0-\d\]_(\d+):(\d+)_um" ([-\d]+) ([-\d]+)', blk):
        v = pcbnew.PCB_VIA(b)
        v.SetPosition(P(m.group(3), m.group(4)))
        v.SetViaType(pcbnew.VIATYPE_THROUGH)
        v.SetWidth(mm(int(m.group(1)) / 1000)); v.SetDrill(mm(int(m.group(2)) / 1000))
        v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu)
        v.SetNet(ni); b.Add(v); nv += 1
# drop router-made GND vias that land on top of a through-hole pad (pours already tie those pads together)
import math as _m
for t in list(b.GetTracks()):
    if t.GetClass() == "PCB_VIA" and t.GetNetname() == "GND":
        for f in b.GetFootprints():
            for p in f.Pads():
                if p.GetDrillSize().x > 0 and _m.hypot(p.GetPosition().x - t.GetPosition().x, p.GetPosition().y - t.GetPosition().y) < p.GetDrillSize().x / 2 + t.GetDrill() / 2 + mm(0.35):
                    b.Remove(t); break
            else:
                continue
            break
# GND stitching vias: tie top and bottom pours together where clear of everything else
import math
def segdist(p, a, c):
    ax, ay, cx, cy = a.x, a.y, c.x, c.y
    dx, dy = cx - ax, cy - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L))
    return math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy))
items = []
for t in b.GetTracks():
    if t.GetNetname() == "GND": continue
    if t.GetClass() == "PCB_VIA":
        items.append(("v", t.GetPosition(), t.GetWidth() / 2))
    else:
        items.append(("t", t.GetStart(), t.GetEnd(), t.GetWidth() / 2))
pads = []
for f in b.GetFootprints():
    for p in f.Pads():
        bb = p.GetBoundingBox()
        pads.append((bb.GetX(), bb.GetY(), bb.GetRight(), bb.GetBottom(), p.GetNetname()))
gnd = b.FindNet("GND")
W, H = b.GetBoardEdgesBoundingBox().GetWidth(), b.GetBoardEdgesBoundingBox().GetHeight()
clr = mm(0.45) + mm(0.4)   # via radius + clearance margin
nst = 0
bb0 = b.GetBoardEdgesBoundingBox()
BW, BH = pcbnew.ToMM(bb0.GetWidth()), pcbnew.ToMM(bb0.GetHeight())
x = 6.0
while x < BW - 6:
    y = 5.0
    while y < BH - 4:
        c = (mm(x), mm(y)); ok = True
        for (x1, y1, x2, y2, nn) in pads:
            if x1 - clr < c[0] < x2 + clr and y1 - clr < c[1] < y2 + clr:
                ok = False; break
        if ok:
            for it in items:
                if it[0] == "v":
                    d = math.hypot(c[0] - it[1].x, c[1] - it[1].y) - it[2]
                else:
                    d = segdist(c, it[1], it[2]) - it[3]
                if d < clr + mm(0.1):
                    ok = False; break
        if ok:
            v = pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(*c))
            v.SetViaType(pcbnew.VIATYPE_THROUGH); v.SetWidth(mm(0.8)); v.SetDrill(mm(0.4))
            v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu); v.SetNet(gnd); b.Add(v); nst += 1
            items.append(("v", VECTOR2I(*c), mm(0.4)))
        y += 6.0
    x += 6.0
print("stitching vias", nst)
pcbnew.ZONE_FILLER(b).Fill(b.Zones())

# Make sure every top-layer GND island has at least one via down to the bottom pour.
def clear_at(c):
    for (x1, y1, x2, y2, nn) in pads:
        if x1 - clr < c[0] < x2 + clr and y1 - clr < c[1] < y2 + clr and nn != "GND":
            return False
    for it in items:
        d = (math.hypot(c[0] - it[1].x, c[1] - it[1].y) - it[2]) if it[0] == "v" else (segdist(c, it[1], it[2]) - it[3])
        if d < clr + mm(0.1): return False
    return True
zt = [z for z in b.Zones() if z.GetFirstLayer() == pcbnew.F_Cu][0]
fs = zt.GetFilledPolysList(pcbnew.F_Cu)
gvias = [t.GetPosition() for t in b.GetTracks() if t.GetClass() == "PCB_VIA" and t.GetNetname() == "GND"]
extra = 0
for i in range(fs.OutlineCount()):
    poly = pcbnew.SHAPE_POLY_SET(); poly.AddOutline(fs.Outline(i))
    if any(poly.Collide(VECTOR2I(v.x, v.y)) for v in gvias): continue
    bb = fs.Outline(i).BBox()
    placed = False
    yy = bb.GetY() + mm(0.5)
    while yy < bb.GetBottom() and not placed:
        xx = bb.GetX() + mm(0.5)
        while xx < bb.GetRight() and not placed:
            c = (int(xx), int(yy))
            if poly.Collide(VECTOR2I(*c), mm(0.6)) and clear_at(c):
                v = pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(*c))
                v.SetViaType(pcbnew.VIATYPE_THROUGH); v.SetWidth(mm(0.8)); v.SetDrill(mm(0.4))
                v.SetLayerPair(pcbnew.F_Cu, pcbnew.B_Cu); v.SetNet(gnd); b.Add(v)
                items.append(("v", VECTOR2I(*c), mm(0.4))); extra += 1; placed = True
            xx += mm(0.5)
        yy += mm(0.5)
print("extra island vias", extra)
# drop any GND via that does not sit inside the pour on both layers (it would dangle)
pcbnew.ZONE_FILLER(b).Fill(b.Zones())
zl = {z.GetFirstLayer(): z.GetFilledPolysList(z.GetFirstLayer()) for z in b.Zones()}
dropped = 0
for t in list(b.GetTracks()):
    if t.GetClass() == "PCB_VIA" and t.GetNetname() == "GND":
        pos = t.GetPosition()
        inside = all(zl[l].Collide(VECTOR2I(pos.x, pos.y)) for l in (pcbnew.F_Cu, pcbnew.B_Cu))
        has_track = False
        if not inside:
            for u in b.GetTracks():
                if u is not t and u.GetClass() != "PCB_VIA" and u.GetNetname() == "GND":
                    if u.GetStart() == pos or u.GetEnd() == pos: has_track = True
            if not has_track:
                b.Remove(t); dropped += 1
print("dropped dangling vias", dropped)
pcbnew.ZONE_FILLER(b).Fill(b.Zones())
pcbnew.SaveBoard(dst, b)
print("segments", nw, "vias", nv)
