import cv2,numpy as np,pcbnew,sys
from pcbnew import FromMM as mm, VECTOR2I
src,dst,side,X,Y,Hmm=sys.argv[1],sys.argv[2],sys.argv[3],float(sys.argv[4]),float(sys.argv[5]),float(sys.argv[6])
import os
ink=cv2.imread(os.environ.get("MASK","/tmp/card_ink.png"),0)
if not os.environ.get("MASK"): ink=cv2.morphologyEx(ink,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(15,15)))
ink=cv2.pad if False else ink
h,w=ink.shape; k=Hmm/h
cs,hier=cv2.findContours(ink,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE)
b=pcbnew.LoadBoard(src)
layer=pcbnew.B_SilkS if side=="B" else pcbnew.F_SilkS
def pts(c):
    c=cv2.approxPolyDP(c,1.2,True)[:,0,:]
    return [(float(X+((w-x) if side=="B" else x)*k),float(Y+y*k)) for x,y in c]
def addshape(ps):
    ps.Fracture(pcbnew.SHAPE_POLY_SET.PM_FAST)
    s=pcbnew.PCB_SHAPE(b); s.SetShape(pcbnew.SHAPE_T_POLY); s.SetPolyShape(ps); s.SetLayer(layer); s.SetFilled(True); s.SetWidth(0); b.Add(s)
n=0
for i,c in enumerate(cs):
    if hier[0][i][3]!=-1 or cv2.contourArea(c)<40: continue
    ps=pcbnew.SHAPE_POLY_SET(); o=ps.NewOutline()
    for x,y in pts(c): ps.Append(mm(x),mm(y),o)
    j=hier[0][i][2]
    while j!=-1:
        if cv2.contourArea(cs[j])>=40:
            hi=ps.NewHole(o)
            for x,y in pts(cs[j]): ps.Append(mm(x),mm(y),o,hi)
        j=hier[0][j][0]
    addshape(ps); n+=1
pcbnew.SaveBoard(dst,b); print("logo",round(w*k,1),"x",Hmm,"mm; shapes",n)
