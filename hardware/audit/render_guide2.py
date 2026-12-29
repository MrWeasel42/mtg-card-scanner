"""Render every step of assembly/steps2.py to assembly/img2/<key>.jpg (one picture per action).
usage: python3 render_guide2.py [step keys...]   e.g. 019 ten_fins (default: all)"""
import os, sys, json, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assembly"))
from asm_engine import *
from steps2 import STEPS
from PIL import Image

OUT = os.path.join(HERE, "..", "assembly", "img2")
os.makedirs(OUT, exist_ok=True)
WANT = set(sys.argv[1:]) or {st["key"] for st in STEPS}

import colorsys
from PIL import Image as _I
E = Engine(1200, 760)
FIX = {}
def hue_mask(path):
    a = np.asarray(_I.open(path).convert("RGB")).astype(float) / 255.0
    mx = a.max(2); mn = a.min(2); d = mx - mn + 1e-9
    sat = d / (mx + 1e-9)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return (sat > 0.55) & (mx > 0.35) & (((h > 15) & (h < 62)) | ((h > 170) & (h < 240)))
def score(newset, shown, hide, ghost, az, el, dmul, foc, dist):
    sc.win.SetSize(480, 304)
    try:
        return _score(newset, shown, hide, ghost, az, el, dmul, foc, dist)
    finally:
        sc.win.SetSize(1200, 760)
def _score(newset, shown, hide, ghost, az, el, dmul, foc, dist):
    E.render(f"/tmp/_v{os.getpid()}.png", new=newset, shown=shown, hide=hide, ghost=ghost, az=az, el=el, dmul=dmul, focus=foc, dist=dist)
    vis = hue_mask(f"/tmp/_v{os.getpid()}.png").sum()
    E.render(f"/tmp/_i{os.getpid()}.png", new=newset, shown=set(newset), hide=set(), ghost=set(), az=az, el=el, dmul=dmul, focus=foc, dist=dist)
    ideal = hue_mask(f"/tmp/_i{os.getpid()}.png").sum()
    return vis, ideal

sc = E.sc
installed = set()          # actor names fitted so far (parts, screws, wires)
ALLP = [n for n in sc.actors if n not in E.inst_extra]

def resolve_screws(lst):
    """a joint name, or (joint name, dx[, dy[, which]]) for the same screws somewhere else / only some of them"""
    out = []
    for s in lst:
        if isinstance(s, tuple):
            name, dx, dy, which = (*s, *(0.0, 0.0, None)[len(s) - 1:])
            ms = E.screw_meshes(name)
            for i, m in enumerate(ms):
                if which and i not in which: continue
                m = m.copy(); m.apply_translation((dx, dy, 0))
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
        ins += E.insert_names(*(jn if isinstance(jn, tuple) else (jn,)))
    nts = nut_names(st["nuts"])
    wr = []
    for pat in st["wires"]:
        wr += E.match_wires(pat)
    new_all = [n for n in new if n in sc.actors] + scr + ins + nts + wr
    solo = st["solo"]
    if solo:
        shown = set(solo) | set(ins) | set(new_all)
        newset = set(ins) | set(new_all)
        hide = set()
    else:
        shown = installed | set(new_all)
        newset = set(new_all)
        hide = {n for h in st["hide"] or [] for n in ([h] if "|" not in h else [x for x in shown if x.startswith(h)])}
        # extra actors (wires/screws) already fitted stay shown through `installed`
        # never hide something the step itself adds
        hide -= newset
    if st["key"] in WANT:
        frame = None
        foc, dist = st["focus"], st["dist"]
        if solo and foc is None:
            b = E.bounds(solo)
            if b:
                lo_, hi_ = b; foc = (lo_ + hi_) / 2; dist = float(np.linalg.norm(hi_ - lo_)) * 1.6 * st["dmul"]
        if foc is None and not solo:
            pass
        az, el = st["az"], st["el"]
        if not solo and newset:
            vis, ideal = score(newset, shown, hide, set(st["ghost"]), az, el, st["dmul"], foc, dist)
            ratio = vis / max(ideal, 1)
            if ratio < 0.55 and ideal > 150:
                best = (ratio, az, el, set(hide))
                for a2 in range(-180, 180, 45):
                    for e2 in (30, 60):
                        v2, i2 = score(newset, shown, hide, set(st["ghost"]), a2, e2, st["dmul"], foc, dist)
                        r2 = v2 / max(i2, 1)
                        if i2 > 150 and r2 > best[0] + 0.02: best = (r2, a2, e2, set(hide))
                ratio, az, el, hide2 = best
                hide = hide2
                FIX[idx] = dict(title=st["title"], az=az, el=el, hide=sorted(hide - set(st["hide"] or [])), ratio=round(float(ratio), 2))
                print("  fixed", idx, FIX[idx], flush=True)
        gh = set(st["ghost"])
        if not solo and newset:
            vis, ideal = score(newset, shown, hide, gh, az, el, st["dmul"], foc, dist)
            if ideal > 150 and vis / ideal < 0.9:
                nb = E.bounds([n for n in newset if n not in E.inst_extra] or list(newset))
                if nb is not None:
                    lo_, hi_ = nb[0] - 6, nb[1] + 6
                    for n in shown:
                        if n in newset or n in E.inst_extra or n in hide or n.startswith("rail"): continue
                        bb = sc.actors[n].GetBounds()
                        if all(bb[2 * k] <= hi_[k] and bb[2 * k + 1] >= lo_[k] for k in range(3)): gh.add(n)
                    FIX.setdefault(idx, dict(title=st["title"]))["ghost"] = sorted(gh - set(st["ghost"]))
        path = os.path.join(OUT, st["key"] + ".png")
        E.render(path, new=newset, shown=shown, hide=hide, ghost=gh, az=az, el=el, dmul=st["dmul"],
                 focus=foc, dist=dist)
        im = Image.open(path).convert("RGB"); im.save(path[:-4] + ".jpg", quality=82); os.remove(path)
        print(idx, st["title"], flush=True)
    if not solo:
        installed |= set(new_all)
        installed -= {n for n in installed if n in st["gone"] or any(n.startswith(f"{k}|{j}|") for j in st["gone"] for k in ("screw", "wire"))}
        installed -= set(n for n in installed if n.startswith("insert|"))   # brass markers only in their own step

if len(WANT) == len(STEPS): json.dump(FIX, open(os.path.join(HERE, '..', 'assembly', 'view_fixes.json'), 'w'), indent=1)
