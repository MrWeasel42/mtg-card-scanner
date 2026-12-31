/* Reads a card from a camera picture, for scanning in a phone's browser (iPhones). Finds the card's edges, lays it flat,
   and turns the text into a printing. The same method as the Android app's CardEdges.kt, CollectorLine.kt and
   CardMatcher.kt (keep them alike). No page and no network in here: worker.js, ../scan_cam.js and the tests use it. */
"use strict";
(root => {
  // ---------------------------------------------------------------------------------------------- outlines
  /** Four corners of a card, clockwise from the card's top left: { x: [4], y: [4] }. */
  const quad = (x, y) => ({ x, y });
  const side = (q, i) => { const j = (i + 1) & 3; return Math.hypot(q.x[j] - q.x[i], q.y[j] - q.y[i]); };
  const qW = q => (side(q, 0) + side(q, 2)) / 2, qH = q => (side(q, 1) + side(q, 3)) / 2;
  const qCx = q => (q.x[0] + q.x[1] + q.x[2] + q.x[3]) / 4, qCy = q => (q.y[0] + q.y[1] + q.y[2] + q.y[3]) / 4;
  /** The same outline with the card read the other way up. */
  const turned = q => quad([2, 3, 0, 1].map(i => q.x[i]), [2, 3, 0, 1].map(i => q.y[i]));
  const scaled = (q, k, ky = k) => quad(q.x.map(v => v * k), q.y.map(v => v * ky));
  const mix = (q, o, t) => quad(q.x.map((v, i) => v + (o.x[i] - v) * t), q.y.map((v, i) => v + (o.y[i] - v) * t));
  /** The furthest any corner is from the same corner of the other outline. */
  const farthest = (q, o) => Math.max(...[0, 1, 2, 3].map(i => Math.hypot(q.x[i] - o.x[i], q.y[i] - o.y[i])));

  /** A picture (RGBA, w x h) shrunk by a whole number: brightness and two color planes, for findCard. */
  function planes(rgba, w, h, n = 1) {
    const W = Math.floor(w / n), H = Math.floor(h / n), out = [0, 1, 2].map(() => new Float32Array(W * H)), m = 1 / (n * n);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let r = 0, g = 0, b = 0;
      for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) { const o = ((j * n + v) * w + i * n + u) * 4; r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; }
      r *= m; g *= m; b *= m; const k = j * W + i, y = 0.299 * r + 0.587 * g + 0.114 * b;
      out[0][k] = y; out[1][k] = 128 + 0.564 * (b - y); out[2][k] = 128 + 0.713 * (r - y);
    }
    return { w: W, h: H, planes: out };
  }

  const LONG = 400;                             // about how long the long side of findCard's picture should be
  const ANGLES = 180, LINES = 56, BESIDE = 12, MOST = 7000, EDGE = 2.2, SURE = 1.15, PI = Math.PI;
  const COS = Float32Array.from({ length: ANGLES }, (_, i) => Math.cos(i * PI / ANGLES)), SIN = Float32Array.from({ length: ANGLES }, (_, i) => Math.sin(i * PI / ANGLES));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  /** The angle between two undirected directions. */
  const turn = (a, b) => { let d = Math.abs(a - b); if (d >= PI) d -= PI; return d > PI / 2 ? PI - d : d; };
  const along = (l, x, y) => -l.s * x + l.c * y;
  const covered = (l, a, b) => l.run[clamp(Math.round(Math.max(a, b)) - l.t0, 0, l.run.length - 1)] - l.run[clamp(Math.round(Math.min(a, b)) - l.t0, 0, l.run.length - 1)];

  /** Finds the card (or its sleeve): straight edges in brightness or color, then the four that make a card-shaped outline
      with the most edge along its sides. With an outline just around another (sleeve around card), the outer one wins; inner is the other one. */
  function findCard(pic, last = null) {
    const { w, h } = pic, n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n), tmp = new Float32Array(n), bl = new Float32Array(n);
    pic.planes.forEach((src, p) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; tmp[k] = (src[x > 0 ? k - 1 : k] + 2 * src[k] + src[x < w - 1 ? k + 1 : k]) / 4; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; bl[k] = (tmp[y > 0 ? k - w : k] + 2 * tmp[k] + tmp[y < h - 1 ? k + w : k]) / 4; }
      const f = p === 0 ? 0.125 : 0.25;             // color differences are smaller than brightness ones
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const k = y * w + x;
        const dx = (bl[k + 1 - w] + 2 * bl[k + 1] + bl[k + 1 + w] - bl[k - 1 - w] - 2 * bl[k - 1] - bl[k - 1 + w]) * f;
        const dy = (bl[k + w - 1] + 2 * bl[k + w] + bl[k + w + 1] - bl[k - w - 1] - 2 * bl[k - w] - bl[k - w + 1]) * f;
        const m = dx * dx + dy * dy; if (m > mag[k]) { mag[k] = m; gx[k] = dx; gy[k] = dy; }
      }
    });
    // thin the edges, and let each edge pixel vote for the lines it could be on
    const ex = [], ey = [], ea = [], ew = [];
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const k = y * w + x, m = mag[k]; if (m < EDGE * EDGE) continue;
      const ax = Math.abs(gx[k]), ay = Math.abs(gy[k]), o = ax > 2.4 * ay ? 1 : ay > 2.4 * ax ? w : gx[k] * gy[k] > 0 ? w + 1 : w - 1;
      if (m < mag[k - o] || m <= mag[k + o]) continue;
      let a = Math.atan2(gy[k], gx[k]); if (a < 0) a += PI; if (a >= PI) a -= PI;
      ex.push(x); ey.push(y); ea.push(a); ew.push(Math.sqrt(m));
    }
    // on a busy table keep the strongest edges only; on a plain one, faint edges (black border, black mat) count too
    let ne = ex.length; if (ne < 40) return null;
    const order = Float32Array.from(ew).sort(), floor = ne > MOST ? order[ne - MOST] : 0, full = Math.max(8, order[ne - 1 - Math.floor(ne / 5)]);
    let kept = 0;
    for (let i = 0; i < ne; i++) if (ew[i] >= floor) { ex[kept] = ex[i]; ey[kept] = ey[i]; ea[kept] = ea[i]; ew[kept] = 0.2 + 0.8 * Math.min(1, ew[i] / full); kept++; }
    ne = kept; const E = { x: Float32Array.from(ex.slice(0, ne)), y: Float32Array.from(ey.slice(0, ne)), a: Float32Array.from(ea.slice(0, ne)), n: ne };
    const half = Math.hypot(w, h) / 2 + 3, nr = Math.floor(2 * half) + 2, votes = new Float32Array(ANGLES * nr);
    for (let i = 0; i < ne; i++) {
      const a0 = Math.round(E.a[i] * ANGLES / PI), x = E.x[i] - w / 2, y = E.y[i] - h / 2;
      for (let d = -3; d <= 3; d++) { const a = (a0 + d + ANGLES) % ANGLES; votes[a * nr + Math.round(x * COS[a] + y * SIN[a] + half)] += ew[i]; }
    }
    const lines = [], add = l => { if (l && !lines.some(o => sameLine(o, l, w, h))) lines.push(l); };
    for (const [a, r] of peaks(votes, nr)) add(refine(COS[a], SIN[a], r - half + w / 2 * COS[a] + h / 2 * SIN[a], E, w, h));
    // a sleeve's edge right beside the card's much stronger one gets lost in its votes: look alongside each line
    for (const l of [...lines]) {
      const beside = new Int32Array(2 * BESIDE + 1);
      for (let i = 0; i < ne; i++) { const d = l.c * E.x[i] + l.s * E.y[i] - l.r; if (Math.abs(d) <= BESIDE && turn(E.a[i], l.angle) < 0.15) beside[Math.round(d) + BESIDE]++; }
      for (let k = 1; k < 2 * BESIDE; k++) if (Math.abs(k - BESIDE) > 2 && beside[k] >= beside[k - 1] && beside[k] > beside[k + 1] && beside[k - 1] + beside[k] + beside[k + 1] > 50) add(refine(l.c, l.s, l.r + k - BESIDE, E, w, h));
    }
    return best(lines, w, h, last);
  }

  /** The strongest lines, as (angle, distance) bins. */
  function peaks(v, nr) {
    const s = new Float32Array(v.length), c = [];
    for (let a = 0; a < ANGLES; a++) for (let r = 1; r < nr - 1; r++) { const k = a * nr + r; s[k] = v[k - 1] + v[k] + v[k + 1]; }
    for (let a = 0; a < ANGLES; a++) for (let r = 2; r < nr - 2; r++) {
      const k = a * nr + r, x = s[k];
      if (x < 18 || x < s[k - 1] || x <= s[k + 1] || x < s[k - 2] || x <= s[k + 2]) continue;
      // the next angle over (past 180 degrees the distance changes sign)
      const up = a < ANGLES - 1 ? s[k + nr] : s[nr - 1 - r], dn = a > 0 ? s[k - nr] : s[(ANGLES - 1) * nr + nr - 1 - r];
      if (x >= up && x > dn) c.push(k);
    }
    c.sort((p, q) => s[q] - s[p]);
    const keep = [];
    for (const k of c) {
      const a = Math.floor(k / nr), r = k % nr;
      if (keep.some(([b, q]) => { const d = Math.abs(a - b); return (d <= 3 && Math.abs(q - r) <= 2) || (d >= ANGLES - 3 && Math.abs(nr - 1 - q - r) <= 2); })) continue;
      keep.push([a, r]); if (keep.length >= LINES) break;
    }
    return keep;
  }

  /** Fits the line to the edge pixels along it, and notes where along it there are any. */
  function refine(c, s, r, E, w, h) {
    for (let pass = 0; pass < 2; pass++) {
      const near = pass ? 1.4 : 2.5, ang = Math.atan2(s, c); let m = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
      for (let i = 0; i < E.n; i++) { const x = E.x[i], y = E.y[i]; if (Math.abs(c * x + s * y - r) > near || turn(E.a[i], ang) > 0.21) continue; m++; mx += x; my += y; xx += x * x; yy += y * y; xy += x * y; }
      if (m < 20) return null;
      mx /= m; my /= m; xx = xx / m - mx * mx; yy = yy / m - my * my; xy = xy / m - mx * my;
      const dir = 0.5 * Math.atan2(2 * xy, xx - yy);         // the direction the pixels run in
      c = -Math.sin(dir); s = Math.cos(dir); r = c * mx + s * my;
    }
    const l = { c, s, r, angle: Math.atan2(s, c) }, reach = Math.floor(Math.hypot(w, h)) + 2, on = new Uint8Array(2 * reach + 1);
    for (let i = 0; i < E.n; i++) {
      if (Math.abs(c * E.x[i] + s * E.y[i] - r) > 1.2 || turn(E.a[i], l.angle) > 0.3) continue;
      const t = Math.round(along(l, E.x[i], E.y[i])) + reach; for (let d = -1; d <= 1; d++) if (t + d >= 0 && t + d < on.length) on[t + d] = 1;      // bridges the one-pixel steps of a tilted edge
    }
    l.t0 = -reach; l.run = new Int32Array(on.length); let k = 0; for (let i = 0; i < on.length; i++) { if (on[i]) k++; l.run[i] = k; }
    return l;
  }

  function sameLine(a, b, w, h) {
    if (turn(a.angle, b.angle) > 0.05) return false;
    return Math.abs(offset(a, b, w, h)) < 1.5;
  }
  /** How far line b is from line a, at the middle of the picture. */
  const offset = (a, b, w, h) => { const sg = a.c * b.c + a.s * b.s < 0 ? -1 : 1, x = w / 2, y = h / 2; return a.c * x + a.s * y - a.r - sg * (b.c * x + b.s * y - b.r); };
  const lineTurn = (a, b) => turn(a.angle, b.angle);

  function best(lines, w, h, last) {
    const pairs = [];
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j]; if (lineTurn(a, b) > 0.2) continue;
      const gap = Math.abs(offset(a, b, w, h)); if (gap > 0.22 * Math.min(w, h)) pairs.push({ a, b, gap });
    }
    const c = [], x = [0, 0, 0, 0], y = [0, 0, 0, 0];
    for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
      const p = pairs[i], q = pairs[j], shape = Math.min(p.gap, q.gap) / Math.max(p.gap, q.gap);
      if (shape < 0.58 || shape > 0.86 || lineTurn(p.a, q.a) < 1.25) continue;
      if (!cross(p.a, q.a, x, y, 0) || !cross(p.a, q.b, x, y, 1) || !cross(p.b, q.b, x, y, 2) || !cross(p.b, q.a, x, y, 3)) continue;
      const s = score(p, q, x, y, w, h, last); if (s) c.push(s);
    }
    if (!c.length) return null;
    const top = (xs, f) => xs.reduce((m, z) => !m || f(z) > f(m) ? z : m, null);
    let b = top(c, z => z.score); const first = b;
    // the card's printed frame, or the card in a sleeve: step out to the next outline around it, if there's a good one
    for (;;) { const o = top(c.filter(z => z.area > b.area * 1.02 && z.area < b.area * 1.5 && z.score > b.score - 0.17 && around(z, b)), z => -z.area); if (!o) break; b = o; }
    // or one half of the card (the picture, or the text box): the whole card is about twice the size
    b = top(c.filter(z => z.area > b.area * 1.7 && z.area < b.area * 2.4 && z.score > b.score - 0.3 && around(z, b)), z => z.score) || b;
    return b.score < SURE ? null : { quad: upright(b), score: b.score, inner: b === first ? null : upright(first) };
  }
  function cross(a, b, x, y, i) {
    const d = a.c * b.s - b.c * a.s; if (Math.abs(d) < 0.5) return false;
    x[i] = (a.r * b.s - b.r * a.s) / d; y[i] = (a.c * b.r - b.c * a.r) / d; return true;
  }
  function score(p, q, x, y, w, h, last) {
    for (let i = 0; i < 4; i++) if (x[i] < -0.15 * w || x[i] > 1.15 * w || y[i] < -0.12 * h || y[i] > 1.12 * h) return null;
    const s = [0, 1, 2, 3].map(i => Math.hypot(x[(i + 1) & 3] - x[i], y[(i + 1) & 3] - y[i]));
    if (Math.min(s[0], s[2]) < 0.8 * Math.max(s[0], s[2]) || Math.min(s[1], s[3]) < 0.8 * Math.max(s[1], s[3])) return null;
    const a = (s[0] + s[2]) / 2, b = (s[1] + s[3]) / 2, shape = Math.min(a, b) / Math.max(a, b);
    if (shape < 0.63 || shape > 0.8 || Math.min(a, b) < 0.25 * Math.min(w, h)) return null;
    const area = a * b, sides = [p.a, q.b, p.b, q.a], inPic = (px, py) => px > 2 && py > 2 && px < w - 3 && py < h - 3, whole = [0, 1, 2, 3].every(i => inPic(x[i], y[i]));
    let sum = 0, low = 1, past = 0;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3, l = sides[i], X = t => x[i] + (x[j] - x[i]) * t, Y = t => y[i] + (y[j] - y[i]) * t;
      // the middle 88% of the side, less whatever is outside the picture
      let inside = 25; if (!whole) { inside = 0; for (let k = 0; k <= 24; k++) { const t = 0.06 + 0.88 * k / 24; if (inPic(X(t), Y(t))) inside++; } }
      if (inside < 12.5) return null;
      const ta = along(l, X(0.06), Y(0.06)), tb = along(l, X(0.94), Y(0.94)), f = Math.min(1, covered(l, ta, tb) / (Math.abs(tb - ta) * inside / 25));
      if (f < 0.3) return null;
      sum += f; low = Math.min(low, f);
      // a card's side stops at its corners; a table's lines, and the card's sides past its picture, carry on
      for (const [u0, u1] of [[-0.05, -0.2], [1.05, 1.2]]) {
        if (X(u1) < 2 || Y(u1) < 2 || X(u1) > w - 3 || Y(u1) > h - 3) continue;
        const t0 = along(l, X(u0), Y(u0)), t1 = along(l, X(u1), Y(u1)); past += Math.min(1, covered(l, t0, t1) / Math.abs(t1 - t0)) / 8;
      }
    }
    const mean = sum / 4; if (mean < 0.62) return null;
    // how far from parallel the sides are, beyond what a slightly tilted phone does
    const skew = Math.max(0, lineTurn(p.a, p.b) - 0.06) + Math.max(0, lineTurn(q.a, q.b) - 0.06);
    // a little for size, a little against odd shapes, a little for where the card was a moment ago
    let v = mean + 0.4 * low + 0.25 * Math.min(1, area / (0.4 * w * h)) - 1.5 * Math.max(0, Math.abs(shape - 0.716) - 0.03) - 2 * skew - 0.6 * past;
    if (last && Math.hypot((x[0] + x[1] + x[2] + x[3]) / 4 - qCx(last), (y[0] + y[1] + y[2] + y[3]) / 4 - qCy(last)) < 0.08 * qH(last) && Math.abs(a + b - qW(last) - qH(last)) < 0.08 * (a + b)) v += 0.12;
    return { x: [...x], y: [...y], score: v, area };
  }
  const around = (o, i) => [0, 1, 2, 3].every(k => contains(o, i.x[k], i.y[k], 1.5));
  function contains(q, px, py, slack) {
    const t = (q.x[1] - q.x[0]) * (q.y[2] - q.y[1]) - (q.y[1] - q.y[0]) * (q.x[2] - q.x[1]) > 0 ? 1 : -1;
    for (let i = 0; i < 4; i++) { const j = (i + 1) & 3, dx = q.x[j] - q.x[i], dy = q.y[j] - q.y[i]; if (t * (dx * (py - q.y[i]) - dy * (px - q.x[i])) / Math.hypot(dx, dy) < -slack) return false; }
    return true;
  }
  /** Corners clockwise, starting so that the short side nearest the top of the picture is the card's top. */
  function upright(c) {
    let { x, y } = c;
    if ((x[1] - x[0]) * (y[2] - y[1]) - (y[1] - y[0]) * (x[2] - x[1]) < 0) { x = [...x].reverse(); y = [...y].reverse(); }
    const q = quad(x, y), f = qW(q) < qH(q) ? 0 : 1, r = quad([0, 1, 2, 3].map(i => x[(i + f) & 3]), [0, 1, 2, 3].map(i => y[(i + f) & 3]));
    return r.y[0] + r.y[1] <= r.y[2] + r.y[3] ? r : turned(r);
  }

  /** Follows the card from picture to picture: steadies the outline, rides out a missed picture or two, notices a new card. */
  class Tracker {
    quad = null; missed = 0; other = null;
    update(found) {
      const q = this.quad;
      if (!found) { this.other = null; if (++this.missed > 4) this.quad = null; return this.quad; }
      this.missed = 0;
      if (!q) return this.quad = found;
      // keep the same corner as the top left while a sideways card wobbles around level
      const t = turned(found), f = farthest(found, q) > farthest(t, q) ? t : found, d = farthest(f, q) / qW(q);
      if (d > 0.12) {              // a jump: a moved card, or one bad picture. Believe it the second time.
        const o = this.other; this.other = f;
        if (o && Math.min(farthest(o, f), farthest(o, turned(f))) < 0.25 * qW(q)) { this.quad = found; this.other = null; }
        return this.quad;
      }
      this.other = null;
      return this.quad = mix(q, f, d < 0.02 ? 0.35 : 0.7);
    }
  }

  /** From a spot on the card (u, v: 0 to 1) to the picture: x = (a u + b v + x0) / (g u + k v + 1), y the same with d and e. */
  function plane({ x, y }) {
    const dx1 = x[1] - x[2], dx2 = x[3] - x[2], dx3 = x[0] - x[1] + x[2] - x[3], dy1 = y[1] - y[2], dy2 = y[3] - y[2], dy3 = y[0] - y[1] + y[2] - y[3];
    const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x[1] - x[0] + g * x[1], b = x[3] - x[0] + k * x[3], d = y[1] - y[0] + g * y[1], e = y[3] - y[0] + k * y[3];
    return { g, k, a, b, d, e };
  }
  /** Just the card, laid flat, in color: { data, width, height } RGBA. For the scan log (scan_log.js). */
  function cardPicture(rgba, W, H, q, w, h) {
    const { x, y } = q, { g, k, a, b, d, e } = plane(q), out = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w, v = (j + 0.5) / h, z = g * u + k * v + 1, fx = (a * u + b * v + x[0]) / z, fy = (d * u + e * v + y[0]) / z, ix = Math.floor(fx), iy = Math.floor(fy), t = (j * w + i) * 4;
      out[t + 3] = 255; if (!(ix >= 0 && iy >= 0 && ix < W - 1 && iy < H - 1)) continue;
      const o = (iy * W + ix) * 4, n = o + W * 4, tx = fx - ix, ty = fy - iy;
      for (let c = 0; c < 3; c++) out[t + c] = (rgba[o + c] * (1 - tx) + rgba[o + 4 + c] * tx) * (1 - ty) + (rgba[n + c] * (1 - tx) + rgba[n + 4 + c] * tx) * ty;
    }
    return { data: out, width: w, height: h };
  }

  /** The part (x0, y0) to (x1, y1) of the card inside q (fractions of its width and height), laid flat, in gray: w x h. Contrast is
      stretched to the full range. light: text is light on dark there, so turn it around (the text reader likes dark on light). */
  function flatten(rgba, W, H, q, w, h, x0 = 0, y0 = 0, x1 = 1, y1 = 1, light = false) {
    const { x, y } = q, { g, k, a, b, d, e } = plane(q);
    const px = new Uint8ClampedArray(w * h), hist = new Uint32Array(256), lum = o => 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
    for (let j = 0; j < h; j++) {
      const cv = y0 + (y1 - y0) * (j + 0.5) / h;
      for (let i = 0; i < w; i++) {
        const cu = x0 + (x1 - x0) * (i + 0.5) / w, z = g * cu + k * cv + 1, fx = (a * cu + b * cv + x[0]) / z, fy = (d * cu + e * cv + y[0]) / z, ix = Math.floor(fx), iy = Math.floor(fy);
        let c = 128;
        if (ix >= 0 && iy >= 0 && ix < W - 1 && iy < H - 1) { const o = (iy * W + ix) * 4, tx = fx - ix, ty = fy - iy, n = o + W * 4;
          c = (lum(o) * (1 - tx) + lum(o + 4) * tx) * (1 - ty) + (lum(n) * (1 - tx) + lum(n + 4) * tx) * ty; }
        px[j * w + i] = c; hist[px[j * w + i]]++;
      }
    }
    let lo = 0, hi = 255; const cut = w * h * 0.01;
    for (let s = 0; lo < 254 && (s += hist[lo]) < cut;) lo++;
    for (let s = 0; hi > lo + 1 && (s += hist[hi]) < cut;) hi--;
    const gain = 255 / Math.max(24, hi - lo), out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < px.length; i++) { const v = (px[i] - lo) * gain, c = light ? 255 - clamp(v, 0, 255) : v; out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = c; out[i * 4 + 3] = 255; }
    return { data: out, width: w, height: h };
  }

  // ---------------------------------------------------------------------------------------------- the small print
  const LANG = "EN|ES|FR|DE|IT|PT|JA|JP|KO|RU|CS|CT|PH";
  const RX = { setLang: new RegExp(`\\b([A-Z0-9]{3,5})\\s*[^A-Z0-9\\s/]{0,2}\\s*(?:${LANG})\\b`, "g"), joined: /\b([A-Z0-9]{3})EN\b/g, word: /\b[A-Z0-9]{3,5}\b/g,
    ofTotal: /(?<![\d/])(\d{1,4})\s*\/\s*(\d{2,4})(?!\d)/g, rarityFirst: /\b[CURMLSTPB]\s+(\d{3,4})\b(?!\s*\/)/g, rarityLast: /(?<![/\d])\b(\d{3,4})\s+[CURMLSTPB]\b/g, digitsMixed: /\b(?=[OIL]*\d)[\dOIL]{2,4}\b/g };
  const uniq = xs => [...new Set(xs)], digits = s => /^\d+$/.test(s), plain = n => n.replace(/^0+/, "") || "0";
  /** "108/361 U  CMR • EN": sets (surely), words that could be one, numbers (surely), and maybe (a 10/10 creature?). */
  function smallPrint(lines) {
    const t = lines.join(" \n ").toUpperCase().replace(RX.digitsMixed, s => s.replace(/O/g, "0").replace(/[IL]/g, "1")), all = rx => [...t.matchAll(rx)];
    const sets = uniq([...all(RX.setLang), ...all(RX.joined)].map(m => m[1]).filter(s => !digits(s))), total = all(RX.ofTotal);
    const numbers = uniq([...total.filter(m => m[2].length >= 3), ...all(RX.rarityFirst), ...all(RX.rarityLast)].map(m => plain(m[1])));
    // so many digits that none is missing: enough to go by when the name can't be read
    const whole = uniq([...total.filter(m => m[2].length >= 3), ...t.matchAll(/(?<![\d/])(\d{4})(?![\d/])/g)].map(m => plain(m[1]))).filter(n => numbers.includes(n));
    return { sets, whole, words: uniq(all(RX.word).map(m => m[0]).filter(s => !digits(s) && !sets.includes(s))), numbers, maybe: uniq(total.map(m => plain(m[1]))).filter(n => !numbers.includes(n)) };
  }
  /** Which of the card's printings (newest first: { set, number, plain }) it is, and whether that's certain. When it isn't, the
      guess is the ordinary version: not a promo or a foil-only one, and the lowest number in the set. */
  function pickPrinting(all, r) {
    const sets = [...r.sets, ...r.words], numbers = [...r.numbers, ...r.maybe], is = (p, s) => p.set.toUpperCase() === s, by = all.map((_, i) => i);
    for (const s of sets) for (const n of numbers) { const i = all.findIndex(p => is(p, s) && plain(p.number) === n); if (i >= 0) return [i, true]; }
    // one letter of the set code misread (TOM for TDM), with the right number
    for (const s of r.sets) for (const n of r.numbers) { const xs = by.filter(i => plain(all[i].number) === n && lev(all[i].set.toUpperCase(), s, 1) <= 1); if (xs.length === 1) return [xs[0], true]; }
    for (const n of r.numbers) { const xs = by.filter(i => plain(all[i].number) === n); if (xs.length === 1) return [xs[0], true]; }
    const num = i => /^\d+$/.test(all[i].number) ? +all[i].number : 99999;
    for (const s of sets) { const here = by.filter(i => is(all[i], s)); if (here.length) return [here.sort((a, b) => !all[a].plain - !all[b].plain || num(a) - num(b))[0], here.length === 1 && r.sets.includes(s)]; }
    for (const n of numbers) { const xs = by.filter(i => plain(all[i].number) === n); if (xs.length) return [xs.find(i => all[i].plain) ?? xs[0], false]; }
    return [Math.max(0, by.findIndex(i => all[i].plain)), all.length === 1];
  }

  // ---------------------------------------------------------------------------------------------- the name
  const norm = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/æ/g, "ae").replace(/[’‘`]/g, "'").replace(/[^a-z0-9' ,-]/g, " ").replace(/\s+/g, " ").trim();
  /** Letters wrong, missing or added between two names; stops counting past max. */
  function lev(a, b, max) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < low) low = cur[j]; }
      if (low > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  /** Finds card names in what the text reader made of them. names: every card's name; alts: [{ alt, name }] printed under another name. */
  class Names {
    constructor(names, alts = []) {
      this.map = new Map(); this.by = new Map();
      const put = (k, v) => { if (k.length < 2 || this.map.has(k)) return; this.map.set(k, v); for (const b of [k.slice(0, 2), "~" + k.slice(-3)]) { const xs = this.by.get(b); if (xs) xs.push(k); else this.by.set(b, [k]); } };
      for (const n of names) if (!/^A-|_{3}/.test(n)) put(norm(n), { name: n });
      for (const n of names) if (n.includes(" // ") && !/^A-/.test(n)) for (const f of n.split(" // ")) put(norm(f), { name: n });
      for (const a of alts) put(norm(a.alt), { name: a.name, alt: a.alt });
    }
    /** The card on one of these lines, or null: { name, alt?, off } (off: letters that were different). */
    find(lines) {
      let hit = null;
      for (const l of lines) {
        const k = norm(l), ws = k.split(" "); if (k.length < 3) continue;
        // mana symbols and frame lines read as a few extra letters around the name: also try it without those
        const cuts = [], junk = xs => xs.every(w => w.replace(/[^a-z]/g, "").length <= 3);
        for (let s = 0; s < ws.length && s < 5; s++) for (let e = ws.length; e > s; e--) if (junk(ws.slice(0, s)) && junk(ws.slice(e))) { const t = ws.slice(s, e).join(" ").replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""); if (t.length >= 3) cuts.push(t); }
        cuts.sort((a, b) => b.length - a.length);
        for (const t of cuts) { const x = this.map.get(t); if (x && (t.length >= 5 || t.length >= 0.6 * k.length)) return { ...x, off: 0 }; }
        for (const t of cuts) {
          const max = Math.min(4, Math.floor(t.length / 5)); if (max < 1) continue;
          for (const b of [t.slice(0, 2), "~" + t.slice(-3)]) for (const c of this.by.get(b) || []) {
            if (Math.abs(c.length - t.length) > max) continue;
            const d = lev(t, c, max); if (d <= max && (!hit || d / c.length < hit.off / hit.len)) hit = { ...this.map.get(c), off: d, len: c.length };
          }
        }
        if (hit) return hit;
      }
      return null;
    }
  }

  // ---------------------------------------------------------------------------------------------- one picture
  /** Where the name is, by how the outline sits: on the card's edge or a sleeve's, a bit further out (a thick sleeve or
      holder), or on the frame inside the card's border. And the small print at the bottom left. */
  const NAME = [[0.03, 0.03, 0.82, 0.125], [0.04, 0.05, 0.84, 0.16], [-0.04, -0.035, 0.8, 0.075]], SMALL = [0.01, 0.875, 0.62, 1];
  const strip = (pic, q, box, h, light) => flatten(pic.data, pic.w, pic.h, q, Math.round(h * (box[2] - box[0]) / (box[3] - box[1]) * 63 / 88), h, ...box, light);
  /** Reads the card in a picture. pic: { data, w, h } RGBA; quads: its outline, and maybe another one inside that; text: picture => lines;
      names: Names; how: which way worked for the last card, so it's tried first (changed here).
      Returns { name, alt, off, small, quad } or, when only the small print can be read, { name: null, small, quad }. */
  function readCard(pic, quads, text, names, how) {
    const ways = []; for (const flip of [false, true]) for (let b = 0; b < NAME.length; b++) for (let q = 0; q < quads.length; q++) ways.push({ flip, b, q });
    const like = w => (w.flip === !!how.flip ? 0 : 4) + (w.b === (how.b || 0) ? 0 : 1) + (w.q === (how.q || 0) ? 0 : 1);
    ways.sort((a, b) => like(a) - like(b));
    const quadOf = w => w.flip ? turned(quads[w.q]) : quads[w.q], small = w => smallPrint(text(strip(pic, quadOf(w), SMALL, 260, true)));
    const sure = r => r.sets.length && r.numbers.length;
    for (const w of ways) {
      const hit = names.find(text(strip(pic, quadOf(w), NAME[w.b], 160))); if (!hit) continue;
      Object.assign(how, w);
      let r = small(w); if (!sure(r) && quads.length > 1) { const r2 = small({ ...w, q: 1 - w.q }); if (sure(r2)) r = r2; }
      return { name: hit.name, alt: hit.alt || null, off: hit.off, small: r, quad: quadOf(w) };
    }
    for (const w of ways.filter(w => !w.b)) { const r = small(w); if (r.sets.length && r.whole.length) return { name: null, small: r, quad: quadOf(w) }; }
    return null;
  }

  const api = { LONG, quad, turned, scaled, mix, farthest, qW, qH, planes, findCard, Tracker, flatten, cardPicture, readCard, smallPrint, pickPrinting, norm, lev, Names };
  root.ScanRead = api; if (typeof module !== "undefined") module.exports = api;
})(globalThis);
