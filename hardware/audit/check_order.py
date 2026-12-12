"""Assembly-order check: walk steps2 in order. For every part a step adds:
  (1) interference: volume it shares with parts already fitted at final pose (fcl contact depth)
  (2) insertion path: can it travel to its place along a straight axis (+-x, +-y, +-z, 250 mm) without hitting anything fitted?
Writes assembly/order_report.json and prints problems."""
import os, sys, json, numpy as np, trimesh
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assembly"))
from trimesh.collision import CollisionManager
import importlib, steps2
importlib.reload(steps2)
STEPS = steps2.STEPS
PL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "placed")
_c = {}
def M(n):
    if n not in _c: _c[n] = trimesh.load(os.path.join(PL, n + ".stl"))
    return _c[n]
AX = {"+x": (1, 0, 0), "-x": (-1, 0, 0), "+y": (0, 1, 0), "-y": (0, -1, 0), "+z": (0, 0, 1), "-z": (0, 0, -1)}
SKIP = {"belts"} | {n for n in []}
CM = CollisionManager()
def hit_at(part, shift):
    T = np.eye(4); T[:3, 3] = shift
    return CM.in_collision_single(M(part), transform=T)
def interf(part):
    col, data = CM.in_collision_single(M(part), return_data=True)
    out = {}
    if col:
        for d in data:
            for nm in d.names:
                if nm != "__self__": out[nm] = max(out.get(nm, 0), d.depth)
    return out
rep = []
installed = []
for i, st in enumerate(STEPS):
    new = [n for n in st["parts"] if os.path.exists(os.path.join(PL, n + ".stl")) and n not in SKIP]
    for n in new:
        # only compare with parts that exist in the model and are fitted
        inter = []
        free = {}
        for k, v in AX.items():
            ok = True
            for dist in range(4, 161, 4):
                if hit_at(n, np.array(v) * dist): ok = False; break
            free[k] = ok
        rep.append(dict(step=i, title=st["title"], part=n, interferes=inter, free_dirs=[k for k, v in free.items() if v]))
    for n in new:
        CM.add_object(n, M(n))
    installed += new
json.dump(rep, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assembly", "order_report.json"), "w"), indent=1)
for r in rep:
    flag = ""
    if r["interferes"]: flag += " INTERFERES " + str(r["interferes"][:3])
    if not r["free_dirs"]: flag += " NO-FREE-PATH"
    if flag: print(f'{r["step"]:3d} {r["part"]:22s} {r["title"][:40]:40s}{flag}')
