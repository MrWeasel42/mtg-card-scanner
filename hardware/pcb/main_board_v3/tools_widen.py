import pcbnew,re,sys,subprocess
from pcbnew import FromMM as mm, ToMM
src,dst=sys.argv[1:3]
b=pcbnew.LoadBoard(src)
def target(n):
    if n=="+24V": return 1.2
    if n in("+5V","+6V"): return 1.2
    if n.startswith("SW_") or n.startswith("LOAD_"): return 1.0
    if n[:2] in("A_","B_") and n[2:4]=="OA" or n[2:4]=="OB" and n[:2] in ("A_","B_"): return 0.5
    return None
tr=[t for t in b.GetTracks() if t.Type()!=pcbnew.PCB_VIA_T and target(t.GetNetname())]
cur={id(t):[ToMM(t.GetWidth())] for t in tr}   # history
want={id(t):target(t.GetNetname()) for t in tr}
for t in tr:
    if want[id(t)]>ToMM(t.GetWidth()): t.SetWidth(mm(want[id(t)]))
def key(t): return (t.GetNetname(),t.GetLayerName(),round(ToMM(t.GetLength()),3))
for it in range(8):
    pcbnew.ZONE_FILLER(b).Fill(b.Zones()); pcbnew.SaveBoard(dst,b)
    pcbnew.WriteDRCReport(b,"drc_w.txt",pcbnew.EDA_UNITS_MILLIMETRES,True)
    txt=open("drc_w.txt").read()
    bad=set(); n=0
    for blk in re.split(r"\n(?=\[)",txt):
        if not re.match(r"\[(clearance|hole_clearance|shorting_items|unconnected_items|copper_edge_clearance|track_width)",blk): continue
        n+=1
        for m in re.finditer(r"Track \[(.+?)\] on (\S+), length ([\d.]+)",blk):
            bad.add((m.group(1),m.group(2),round(float(m.group(3)),3)))
    print("iter",it,"violations",n,"tracks",len(bad),flush=True)
    if n==0: break
    ch=0
    for t in tr:
        if key(t) in bad:
            w=ToMM(t.GetWidth()); orig=cur[id(t)][0]
            if w>orig+0.01:
                nw=max(orig,round(w-0.2,2)); t.SetWidth(mm(nw)); ch+=1
    if not ch: print("no changes possible"); break
pcbnew.SaveBoard(dst,b)
