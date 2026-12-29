"""Rendering engine for the illustrated assembly guide: parts, screws, heat-set inserts and wires, built up step by step.
New in a step: parts orange, screws bright blue, inserts brass, wires cyan.  Already fitted: normal colors / grey screws /
dim wires."""
import os, sys, math, json
import numpy as np, trimesh
from viz import *
from render_stills import base_scene
sys.path.insert(0, os.path.join(HERE, "..", "cad"))

ORANGE = (1.0, 0.5, 0.05)
BLUE = (0.10, 0.38, 1.0)
GREY_SCREW = (0.62, 0.64, 0.68)
BRASS = (0.85, 0.65, 0.12)
CYAN = (0.0, 0.85, 0.95)
WIRE_OLD = (0.55, 0.30, 0.30)
HEAD = {"shcs": {2: (3.8, 2.0), 3: (5.5, 3.0), 5: (8.5, 5.0)}, "pan": {2: (3.8, 1.4), 3: (5.6, 2.1)}}

def align(v):
    v = np.asarray(v, float); v /= np.linalg.norm(v)
    return trimesh.geometry.align_vectors([0, 0, 1], v)

def cyl(p0, d, length, r, sections=16):
    """cylinder starting at p0 running `length` along unit d"""
    c = trimesh.creation.cylinder(radius=r, height=length, sections=sections)
    c.apply_translation((0, 0, length / 2))
    c.apply_transform(align(d))
    c.apply_translation(p0)
    return c

class Engine:
    def __init__(self, W=1200, H=760):
        self.sc = base_scene(W, H)
        self.ALL = list(self.sc.actors)
        self.ORIG = {n: self.sc.actors[n].GetProperty().GetColor() for n in self.ALL}
        self.OPAC = {n: self.sc.actors[n].GetProperty().GetOpacity() for n in self.ALL}
        from joint_table import JOINTS
        self.J = {j["name"]: j for j in JOINTS}
        rep = json.load(open(os.path.join(HERE, "joints_report.json")))
        self.R = {r["name"]: r for r in rep}
        import wiring
        self.runs = wiring.runs()
        self.add_two_stages(wiring)
        self.extra = {}                      # extra actors (screws, wires...) created on demand
        self.installed = set()               # part names
        self.inst_extra = {}                 # extra-actor name -> kind ("screw","wire","insert")
        self.bounds_cache = {}

    # ---------------------------------------------------------------- the drive's two places in the end module
    def add_two_stages(self, wiring):
        """The CAD scene is the finished 10-bin machine (drive shaft in the end module's outer holes). The guide first builds
        the 3-bin machine with it in the inner holes, so those parts exist twice: "name@A" is where they sit first.
        Also the shorter belts with their fins (belts@A, finA_*), and the print-only ribs."""
        def add(n, m, base, **kw):
            self.sc.add(n, m, kind=kw.get("kind") or kind_of(base)); self.ALL.append(n)
            p = self.sc.actors[n].GetProperty(); self.ORIG[n] = p.GetColor(); self.OPAC[n] = p.GetOpacity()
        dx = END_SHAFT_X - DRIVE_X
        for n in ("drive_b", "drive_f", "shaft_track", "motor_standoff_track", "nema_track", "coupler_track"):
            m = trimesh.load(os.path.join(PL, n + ".stl")); m.apply_translation((dx, 0, 0)); add(n + "@A", m, n)
        add("belts@A", belt_meshes(END_SHAFT_X), "belts", kind="belt")
        fm = fin_meshes()
        for k in range(int(round(loop_len(END_SHAFT_X) / 122.0))):
            for sg in (1, -1):
                m = fm[sg].copy(); m.apply_transform(fin_pose(k * 122.0 + 40, END_SHAFT_X)); add(f"finA_{sg}_{k}", m, "fin", kind="fin")
        x0 = BIN_X[0] - PITCH / 2; ys, zs = SERVO_S; zc = zs - 5.75; xp = SERVO_TOP_X + 6.0
        def bx(a, b):
            q = trimesh.creation.box(extents=np.subtract(b, a)); q.apply_translation(np.add(a, b) / 2); return q
        add("rib_servo", bx((x0 + xp, ys - 0.45, zc - 12), (x0 + xp + SERVO_BOSS_X, ys + 0.45, zc + 12)), "rib", kind="petg")
        add("rib_sensor", bx((x0 + PITCH / 2 - 9.9, -WALL_OUT, PATH - 22.45), (x0 + PITCH / 2 + 9.9, -WALL_OUT + 7, PATH - 21.55)), "rib", kind="petg")
        tm = next(r for r in self.runs if r["cable"] == "Track motor")
        mv = {DRIVE_X: END_SHAFT_X, wiring.gap_x(DRIVE_X): wiring.gap_x(END_SHAFT_X)}
        self.runs.append(dict(tm, cable="End-module motor", pts=[(mv.get(p[0], p[0]), *p[1:]) for p in tm["pts"]]))

    # ---------------------------------------------------------------- geometry
    def screw_meshes(self, jname, idx=None):
        j = self.J[jname]; dia, L = j["screw"]; kind = j.get("head", "shcs"); hd, hh = HEAD[kind][dia]
        out = []
        for i, p in enumerate(j["pts"]):
            if idx is not None and i not in idx: continue
            p = np.asarray(p, float)
            d = j["dir"]
            if d is None:
                d = (0, -math.copysign(1, p[1]), 0)
            d = np.asarray(d, float); d /= np.linalg.norm(d)
            seat = 0.0
            try: seat = self.R[jname]["results"][i].get("seat", 0.0) or 0.0
            except Exception: pass
            s0 = p + d * seat
            shank = cyl(s0, d, L, dia / 2 * 0.95, 12)
            head = cyl(s0 - d * hh, d, hh, hd / 2, 18)
            out.append(trimesh.util.concatenate([shank, head]))
        return out

    def insert_meshes(self, jname):
        j = self.J[jname]
        if j["thread"][0] not in ("insert", "insert_any"): return []
        out = []
        for i, p in enumerate(j["pts"]):
            p = np.asarray(p, float)
            d = j["dir"]
            if d is None: d = (0, -math.copysign(1, p[1]), 0)
            d = np.asarray(d, float); d /= np.linalg.norm(d)
            try:
                r = self.R[jname]["results"][i]
                off = (r.get("seat", 0.0) or 0.0) + (r.get("grip", 0.0) or 0.0)
            except Exception:
                continue
            out.append(cyl(p + d * off - d * 0.6, d, 6.6, 3.6, 14))
        return out

    def insert_parts(self, jname):
        j = self.J[jname]
        return j["thread"][1] if j["thread"][0] in ("insert",) and len(j["thread"]) > 1 else None

    def wire_mesh(self, pts, r=2.6):
        segs = []
        pts = [np.asarray(p, float) for p in pts]
        for a, b in zip(pts, pts[1:]):
            v = b - a; n = np.linalg.norm(v)
            if n < 0.5: continue
            segs.append(cyl(a, v / n, n, r, 8))
            s = trimesh.creation.icosphere(subdivisions=1, radius=r); s.apply_translation(b); segs.append(s)
        return trimesh.util.concatenate(segs) if segs else None

    def add_extra(self, name, mesh, kind):
        if name in self.sc.actors: return name
        col = {"screw": GREY_SCREW, "insert": BRASS, "wire": WIRE_OLD}[kind]
        self.sc.add(name, mesh, kind="alu", color=col, opacity=1.0)
        self.inst_extra[name] = kind
        return name

    def screw_names(self, jname):
        ms = self.screw_meshes(jname)
        return [self.add_extra(f"screw|{jname}|{i}", m, "screw") for i, m in enumerate(ms)]
    def insert_names(self, jname, dx=0.0):
        ms = self.insert_meshes(jname)
        for m in ms: m.apply_translation((dx, 0, 0))
        return [self.add_extra(f"insert|{jname}|{dx}|{i}", m, "insert") for i, m in enumerate(ms)]
    def wire_names(self, cable):
        out = []
        for k, r in enumerate(self.runs):
            if r["cable"] == cable and r.get("pts"):
                m = self.wire_mesh(r["pts"])
                if m is not None: out.append(self.add_extra(f"wire|{cable}|{k}", m, "wire"))
        return out
    def match_wires(self, pat):
        names = [r["cable"] for r in self.runs if pat in r["cable"]]
        out = []
        for c in dict.fromkeys(names): out += self.wire_names(c)
        return out

    # ---------------------------------------------------------------- rendering
    def bounds(self, names):
        lo = np.array([1e9] * 3); hi = np.array([-1e9] * 3); ok = False
        for n in names:
            a = self.sc.actors.get(n)
            if a is None: continue
            b = a.GetBounds()
            if a.GetUserMatrix() is not None or True:
                lo = np.minimum(lo, (b[0], b[2], b[4])); hi = np.maximum(hi, (b[1], b[3], b[5])); ok = True
        return (lo, hi) if ok else None

    def render(self, path, new, shown, hide=(), ghost=(), cam=None, az=-30, el=35, dmul=1.0, focus=None, dist=None, angle=34, clip=None):
        """new: actor names added in this step; shown: all names fitted so far (incl. new); hide/ghost: picture-only tweaks."""
        sc = self.sc
        new = set(new); hide = set(hide); ghost = set(ghost)
        for n, a in sc.actors.items():
            p = a.GetProperty()
            vis = n in shown and n not in hide
            a.SetVisibility(1 if vis else 0)
            kind = self.inst_extra.get(n)
            if n in ghost:
                p.SetOpacity(0.18)
                if kind is None: p.SetColor(*self.ORIG.get(n, (0.8, 0.8, 0.85)))
                continue
            if n in new:
                col = {"screw": BLUE, "insert": BRASS, "wire": CYAN}.get(kind, ORANGE)
                p.SetColor(*col); p.SetOpacity(1.0)
            elif kind:
                p.SetColor(*{"screw": GREY_SCREW, "insert": BRASS, "wire": WIRE_OLD}[kind]); p.SetOpacity(1.0)
            else:
                p.SetColor(*self.ORIG[n]); p.SetOpacity(self.OPAC[n])
        sc.unclip()
        if clip: sc.clip(list(sc.actors), *clip)
        if cam is None:
            b = self.bounds([n for n in new if n in sc.actors])
            if b is None: b = self.bounds(shown)
            lo, hi = b
            f = (lo + hi) / 2 if focus is None else np.asarray(focus, float)
            diag = float(np.linalg.norm(hi - lo))
            d = dist if dist else max(diag * 2.1, 120.0) * dmul
            a, e = math.radians(az), math.radians(el)
            pos = (f[0] + d * math.sin(a) * math.cos(e), f[1] - d * math.cos(a) * math.cos(e), f[2] + d * math.sin(e))
            cam = (pos, tuple(f), angle)
        pos, foc, ang = cam
        sc.camera(pos, foc, up=(0, 0, 1), angle=ang)
        sc.clear_text()
        sc.png(path)
