import pcbnew,sys,re
from pcbnew import FromMM as mm, ToMM, VECTOR2I
src,dst,ref,pad=sys.argv[1:5]
b=pcbnew.LoadBoard(src)
p=[p for p in b.FindFootprintByReference(ref).Pads() if p.GetNumber()==pad][0]
c=p.GetPosition(); bb=p.GetBoundingBox()
w,h=ToMM(bb.GetWidth()),ToMM(bb.GetHeight())
cands=[]
for dx in [i*0.1 for i in range(-15,16)]:
    for dy in [i*0.1 for i in range(-15,16)]:
        if abs(dx)<=w/2-0.2 and abs(dy)<=h/2-0.2: cands.append((abs(dx)+abs(dy),dx,dy))
cands.sort()
net=b.FindNet("GND")
for _,dx,dy in cands[:40]:
    b2=pcbnew.LoadBoard(src)
    v=pcbnew.PCB_VIA(b2); v.SetPosition(VECTOR2I(c.x+mm(dx),c.y+mm(dy))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.5)); v.SetNet(b2.FindNet("GND")); b2.Add(v)
    pcbnew.ZONE_FILLER(b2).Fill(b2.Zones())
    pcbnew.WriteDRCReport(b2,"drc_v.txt",pcbnew.EDA_UNITS_MILLIMETRES,True)
    t=open("drc_v.txt").read()
    n=len(re.findall(r"^\[(clearance|hole_clearance|unconnected_items|shorting_items|hole_near_hole|drill_out)",t,re.M))
    print(dx,dy,n,flush=True)
    if n==0: pcbnew.SaveBoard(dst,b2); print("OK"); break
