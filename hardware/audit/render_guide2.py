"""Render every step of assembly/steps2.py to assembly/img2/NNN.jpg (one picture per action).
usage: python3 render_guide2.py [first_idx last_idx]"""
import os, sys, json, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assembly"))
from asm_engine import *
from steps2 import STEPS
from PIL import Image

OUT = os.path.join(HERE, "..", "assembly", "img2")
os.makedirs(OUT, exist_ok=True)
lo = int(sys.argv[1]) if len(sys.argv) > 1 else 0
hi = int(sys.argv[2]) if len(sys.argv) > 2 else len(STEPS) - 1

E = Engine(1200, 760)
sc = E.sc
installed = set()          # actor names fitted so far (parts, screws, wires)
ALLP = [n for n in sc.actors if n not in E.inst_extra]

def resolve_screws(lst):
    out = []
    for s in lst:
        if isinstance(s, tuple):
            name, dx = s
            ms = E.screw_meshes(name)
            for i, m in enumerate(ms):
                m = m.copy(); m.apply_translation((dx, 0, 0))
                out.append(E.add_extra(f"screw|{name}|{dx}|{i}", m, "screw"))
        else:
            out += E.screw_names(s)
    return out

def nut_names(lst):
    out = []
    for jn in lst:
        j = E.J[jn]
        for i, p in enumerate(j["pts"]):
            m = trimesh.creation.box(extents=(11, 16, 4)); m.apply_translation((p[0], p[1], 21.5))
            out.append(E.add_extra(f"insert|nut|{jn}|{i}", m, "insert"))
    return out

def ribbon_pts():
    return None

for idx, st in enumerate(STEPS):
    new = list(st["parts"])
    scr = resolve_screws(st["screws"])
    ins = []
    for jn in st["inserts"]:
        ins += E.insert_names(jn)
    nts = nut_names(st["nuts"])
    wr = []
    for pat in st["wires"]:
        wr += E.match_wires(pat)
    new_all = [n for n in new if n in sc.actors] + scr + ins + nts + wr
    solo = st["solo"]
    if solo:
        shown = set(solo) | set(ins)
        newset = set(ins)
        hide = set()
    else:
        shown = installed | set(new_all)
        newset = set(new_all)
        hide = set(st["hide"] or [])
        # extra actors (wires/screws) already fitted stay shown through `installed`
        # never hide something the step itself adds
        hide -= newset
    if idx >= lo and idx <= hi:
        frame = None
        foc, dist = st["focus"], st["dist"]
        if solo:
            b = E.bounds(solo)
            if b:
                lo_, hi_ = b; foc = (lo_ + hi_) / 2; dist = float(np.linalg.norm(hi_ - lo_)) * 1.6 * st["dmul"]
        if foc is None and not solo:
            pass
        path = os.path.join(OUT, f"{idx:03d}.png")
        E.render(path, new=newset, shown=shown, hide=hide, ghost=set(st["ghost"]), az=st["az"], el=st["el"], dmul=st["dmul"],
                 focus=foc, dist=dist)
        im = Image.open(path).convert("RGB"); im.save(path[:-4] + ".jpg", quality=82); os.remove(path)
        print(idx, st["title"], flush=True)
    if not solo:
        installed |= set(new_all)
        installed -= set(n for n in installed if n.startswith("insert|"))   # brass markers only in their own step
