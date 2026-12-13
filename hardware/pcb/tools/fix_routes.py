#!/usr/bin/env python3
"""Finish a few unrouted 2-pad nets with a small grid A* (4 copper layers). usage: fix_routes.py in out REF.PAD,REF.PAD [more pairs]"""
import sys, math, heapq, pcbnew
import numpy as np
from pcbnew import FromMM as mm, VECTOR2I
inp, out = sys.argv[1:3]; pairs = [p.split(",") for p in sys.argv[3:]]
b = pcbnew.LoadBoard(inp); mmv = pcbnew.ToMM
LAY = [pcbnew.F_Cu, pcbnew.In2_Cu, pcbnew.B_Cu]; RES = 0.1; import os; W_T = float(os.environ.get("W","0.15")); CLR = 0.127
def find_pad(spec):
    ref, num = spec.split(".")
    for f in b.GetFootprints():
        if f.GetReference() == ref:
            for p in f.Pads():
                if p.GetNumber() == num: return p
for a, c in pairs:
    star = (c == "*"); pa = find_pad(a); pb = pa if star else find_pad(c); net = pa.GetNetname()
    ax, ay, bx, by = [mmv(v) for v in (pa.GetPosition().x, pa.GetPosition().y, pb.GetPosition().x, pb.GetPosition().y)]
    if star: bx, by = ax + 2.5, ay
    M = 7.0; x0, y0 = min(ax, bx) - M, min(ay, by) - M; x0 = ax - int(round((ax - x0) / RES)) * RES; y0 = ay - int(round((ay - y0) / RES)) * RES; x1, y1 = max(ax, bx) + M, max(ay, by) + M
    nx, ny = int((x1 - x0) / RES) + 1, int((y1 - y0) / RES) + 1
    blk = np.zeros((3, nx, ny), bool); vblk = np.zeros((nx, ny), bool)
    def mark(arr, cx, cy, r):
        i0, i1 = max(0, int((cx - r - x0) / RES)), min(nx - 1, int((cx + r - x0) / RES) + 1)
        j0, j1 = max(0, int((cy - r - y0) / RES)), min(ny - 1, int((cy + r - y0) / RES) + 1)
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                if math.hypot(x0 + i * RES - cx, y0 + j * RES - cy) <= r: arr[i, j] = True
    def mark_seg(arr, sx, sy, ex, ey, r):
        n = max(1, int(math.hypot(ex - sx, ey - sy) / (RES / 2)))
        for k in range(n + 1): mark(arr, sx + (ex - sx) * k / n, sy + (ey - sy) * k / n, r)
    def lidx(l): return {pcbnew.F_Cu: 0, pcbnew.In2_Cu: 1, pcbnew.B_Cu: 2}.get(l)
    for t in b.GetTracks():
        if t.GetNetname() == net: continue
        if t.Type() == pcbnew.PCB_VIA_T:
            r = mmv(t.GetWidth()) / 2
            for k in range(3): mark(blk[k], mmv(t.GetPosition().x), mmv(t.GetPosition().y), r + CLR + W_T / 2)
            mark(vblk, mmv(t.GetPosition().x), mmv(t.GetPosition().y), r + CLR + 0.25)
        else:
            k = lidx(t.GetLayer())
            if k is None:
                if t.GetLayer() == pcbnew.In1_Cu: mark_seg(vblk, mmv(t.GetStart().x), mmv(t.GetStart().y), mmv(t.GetEnd().x), mmv(t.GetEnd().y), mmv(t.GetWidth()) / 2 + CLR + 0.25)
                continue
            r = mmv(t.GetWidth()) / 2
            mark_seg(blk[k], mmv(t.GetStart().x), mmv(t.GetStart().y), mmv(t.GetEnd().x), mmv(t.GetEnd().y), r + CLR + W_T / 2)
            mark_seg(vblk, mmv(t.GetStart().x), mmv(t.GetStart().y), mmv(t.GetEnd().x), mmv(t.GetEnd().y), r + CLR + 0.25)
    for f in b.GetFootprints():
        for p in f.Pads():
            if p.GetNetname() == net: continue
            bb = p.GetBoundingBox(); cx, cy = mmv(p.GetPosition().x), mmv(p.GetPosition().y)
            hw, hh = mmv(bb.GetWidth()) / 2, mmv(bb.GetHeight()) / 2
            ks = [0, 1, 2] if p.HasHole() else ([0] if f.GetLayer() == pcbnew.F_Cu else [2])
            for k in ks:
                for i in range(max(0, int((cx - hw - CLR - W_T - x0) / RES)), min(nx - 1, int((cx + hw + CLR + W_T - x0) / RES) + 1)):
                    for j in range(max(0, int((cy - hh - CLR - W_T - y0) / RES)), min(ny - 1, int((cy + hh + CLR + W_T - y0) / RES) + 1)):
                        gx, gy = x0 + i * RES, y0 + j * RES
                        if abs(gx - cx) <= hw + CLR + W_T / 2 and abs(gy - cy) <= hh + CLR + W_T / 2: blk[k, i, j] = True
            for i in range(max(0, int((cx - hw - CLR - 0.25 - x0) / RES)), min(nx - 1, int((cx + hw + CLR + 0.25 - x0) / RES) + 1)):
                for j in range(max(0, int((cy - hh - CLR - 0.3 - y0) / RES)), min(ny - 1, int((cy + hh + CLR + 0.3 - y0) / RES) + 1)):
                    gx, gy = x0 + i * RES, y0 + j * RES
                    if abs(gx - cx) <= hw + CLR + 0.25 and abs(gy - cy) <= hh + CLR + 0.3: vblk[i, j] = True
    # board edge keep-out
    for i in range(nx):
        for j in range(ny):
            gx, gy = x0 + i * RES, y0 + j * RES
            if gx < 0.6 or gy < 0.6 or gx > 149.4 or gy > 114.4: blk[:, i, j] = True; vblk[i, j] = True
    def cell(x, y): return int(round((x - x0) / RES)), int(round((y - y0) / RES))
    s, g = cell(ax, ay), cell(bx, by)
    sl = 0 if pa.IsOnLayer(pcbnew.F_Cu) else 2; gl = 0 if pb.IsOnLayer(pcbnew.F_Cu) else 2
    for (cx_, cy_, k) in ((s[0], s[1], sl), (g[0], g[1], gl)):
        for di in range(0, 1):
            for dj in range(0, 1): blk[k, cx_ + di, cy_ + dj] = False
    start, goal = (sl, s[0], s[1]), (gl, g[0], g[1])
    pq = [(0, 0, start, None)]; best = {start: 0}; came = {}; found = None
    while pq:
        f_, c_, cur, par = heapq.heappop(pq)
        if cur in came: continue
        came[cur] = par
        if cur == goal and not star: found = cur; break
        if star and cur[0] == 0 and not vblk[cur[1], cur[2]] and math.hypot((cur[1] - s[0]) * RES, (cur[2] - s[1]) * RES) > 0.9: found = cur; break
        k, i, j = cur
        for dk, di, dj, cost in [(0, 1, 0, 1), (0, -1, 0, 1), (0, 0, 1, 1), (0, 0, -1, 1), (0, 1, 1, 1.41), (0, 1, -1, 1.41), (0, -1, 1, 1.41), (0, -1, -1, 1.41)] + [(d, 0, 0, 25) for d in (-2, -1, 1, 2) if 0 <= k + d <= 2]:
            nk, ni, nj = k + dk, i + di, j + dj
            if not (0 <= nk <= 2 and 0 <= ni < nx and 0 <= nj < ny) or blk[nk, ni, nj]: continue
            if dk and vblk[ni, nj]: continue
            if dk == 0 and di and dj and (blk[k, i + di, j] or blk[k, i, j + dj]): continue
            nxt = (nk, ni, nj); nc = c_ + cost
            if nc < best.get(nxt, 1e9):
                best[nxt] = nc; heapq.heappush(pq, (nc + abs(ni - g[0]) + abs(nj - g[1]), nc, nxt, cur))
    if not found: print("NO PATH", a, c, net); continue
    path = []; cur = found
    while cur: path.append(cur); cur = came[cur]
    path.reverse()
    nsg = nv = 0; seg_start = path[0]; prev = path[0]; direction = None
    def emit(p0, p1):
        t = pcbnew.PCB_TRACK(b); t.SetStart(VECTOR2I(mm(x0 + p0[1] * RES), mm(y0 + p0[2] * RES))); t.SetEnd(VECTOR2I(mm(x0 + p1[1] * RES), mm(y0 + p1[2] * RES)))
        t.SetWidth(mm(W_T)); t.SetLayer(LAY[p0[0]]); t.SetNet(pa.GetNet()); b.Add(t)
    for cur in path[1:]:
        d = (cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2])
        if d != direction and direction is not None:
            if prev[0] == seg_start[0] and (prev[1], prev[2]) != (seg_start[1], seg_start[2]): emit(seg_start, prev); nsg += 1
            seg_start = prev
        if cur[0] != prev[0]:
            v = pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(mm(x0 + cur[1] * RES), mm(y0 + cur[2] * RES))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(pa.GetNet()); b.Add(v); nv += 1
            seg_start = cur; direction = None; prev = cur; continue
        direction = d; prev = cur
    if (prev[1], prev[2]) != (seg_start[1], seg_start[2]) and prev[0] == seg_start[0]: emit(seg_start, prev); nsg += 1
    if star:
        v = pcbnew.PCB_VIA(b); v.SetPosition(VECTOR2I(mm(x0 + path[-1][1] * RES), mm(y0 + path[-1][2] * RES))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.5)); v.SetNet(pa.GetNet()); b.Add(v)
    # tie the grid path ends to the actual pad centers
    for pad, c in ((pa, path[0]), (pb, path[-1])):
        t = pcbnew.PCB_TRACK(b); t.SetStart(pad.GetPosition()); t.SetEnd(VECTOR2I(mm(x0 + c[1] * RES), mm(y0 + c[2] * RES))); t.SetWidth(mm(W_T)); t.SetLayer(LAY[c[0]]); t.SetNet(pa.GetNet()); b.Add(t)
    print("routed", a, c, net, "segments", nsg, "vias", nv)
pcbnew.SaveBoard(out, b)
