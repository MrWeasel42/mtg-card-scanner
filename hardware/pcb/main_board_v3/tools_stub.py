import pcbnew,sys,re,math
from pcbnew import FromMM as mm, ToMM, VECTOR2I
src,dst,cx,cy=sys.argv[1],sys.argv[2],float(sys.argv[3]),float(sys.argv[4])

def segd(px,py,ax,ay,bx,by):
    dx,dy=bx-ax,by-ay; L=dx*dx+dy*dy
    t=0 if L==0 else max(0,min(1,((px-ax)*dx+(py-ay)*dy)/L)); return math.hypot(px-ax-t*dx,py-ay-t*dy)
B0=pcbnew.LoadBoard(src)
OBS=[]
for t in B0.GetTracks():
    if t.GetNetname()=="GND": continue
    if t.Type()==pcbnew.PCB_VIA_T: OBS.append((ToMM(t.GetPosition().x),ToMM(t.GetPosition().y),ToMM(t.GetPosition().x),ToMM(t.GetPosition().y),ToMM(t.GetWidth())/2,"all"))
    else: OBS.append((ToMM(t.GetStart().x),ToMM(t.GetStart().y),ToMM(t.GetEnd().x),ToMM(t.GetEnd().y),ToMM(t.GetWidth())/2,t.GetLayerName()))
PADS=[]
for f in B0.GetFootprints():
    for p in f.Pads():
        if p.GetNetname()=="GND": continue
        bb=p.GetBoundingBox(); PADS.append((ToMM(bb.GetLeft()),ToMM(bb.GetTop()),ToMM(bb.GetRight()),ToMM(bb.GetBottom()),p.HasHole()))
def ok(x,y):
    for ax,ay,bx,by,w,l in OBS:
        if segd(x,y,ax,ay,bx,by)<w+0.3+0.2: return False
        if l in("F.Cu",) and segd(cx,cy,ax,ay,bx,by)<0 : pass
    for l,t,r,bm,h in PADS:
        dx=max(l-x,0,x-r); dy=max(t-y,0,y-bm)
        if math.hypot(dx,dy)<0.3+0.2: return False
    # F.Cu stub clearance
    for ax,ay,bx,by,w,lay in OBS:
        if lay in("F.Cu","all"):
            for i in range(11):
                px=cx+(x-cx)*i/10; py=cy+(y-cy)*i/10
                if segd(px,py,ax,ay,bx,by)<w+0.1+0.15: return False
    return True
c=[(r,a) for r in [1.0,1.25,1.5,1.75,2.0,2.5,3.0,3.5,4.0,5.0,6.0] for a in range(0,360,10)]
for r,a in c:
    x=cx+r*math.cos(math.radians(a)); y=cy+r*math.sin(math.radians(a))
    if not ok(x,y): continue
    b=pcbnew.LoadBoard(src); net=b.FindNet("GND")
    x=cx+r*math.cos(math.radians(a)); y=cy+r*math.sin(math.radians(a))
    v=pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(mm(x),mm(y))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(net); b.Add(v)
    t=pcbnew.PCB_TRACK(b); t.SetStart(VECTOR2I(mm(cx),mm(cy))); t.SetEnd(VECTOR2I(mm(x),mm(y))); t.SetWidth(mm(0.2)); t.SetLayer(pcbnew.F_Cu); t.SetNet(net); b.Add(t)
    pcbnew.ZONE_FILLER(b).Fill(b.Zones())
    pcbnew.WriteDRCReport(b,"drc_s.txt",pcbnew.EDA_UNITS_MILLIMETRES,True)
    n=len(re.findall(r"^\[(clearance|hole_clearance|unconnected_items|shorting_items|hole_near_hole|drill_out|copper_edge)",open("drc_s.txt").read(),re.M))
    if n==0: pcbnew.SaveBoard(dst,b); print("OK",round(x,2),round(y,2)); break
else: print("none")
