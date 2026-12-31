package com.mrweasel.mtgscanner

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Four corners of a card, clockwise from the card's top left: top left, top right, bottom right, bottom left. */
class Quad(val x: FloatArray, val y: FloatArray) {
    fun side(i: Int): Float { val j = (i + 1) and 3; return hypot(x[j] - x[i], y[j] - y[i]) }
    val width get() = (side(0) + side(2)) / 2
    val height get() = (side(1) + side(3)) / 2
    val cx get() = x.sum() / 4
    val cy get() = y.sum() / 4
    /** The same outline with the card read the other way up. */
    fun turned() = Quad(FloatArray(4) { x[(it + 2) and 3] }, FloatArray(4) { y[(it + 2) and 3] })
    fun map(f: (Float, Float) -> Pair<Float, Float>): Quad {
        val p = (0..3).map { f(x[it], y[it]) }
        return Quad(FloatArray(4) { p[it].first }, FloatArray(4) { p[it].second })
    }
    fun mix(o: Quad, t: Float) = Quad(FloatArray(4) { x[it] + (o.x[it] - x[it]) * t }, FloatArray(4) { y[it] + (o.y[it] - y[it]) * t })
    /** The furthest any corner is from the same corner of the other outline. */
    fun farthest(o: Quad) = (0..3).maxOf { hypot(x[it] - o.x[it], y[it] - o.y[it]) }
}

/**
 * One camera picture (YUV), as the sensor delivers it, plus how far to turn it to be upright and which part of it is on
 * the screen. Outlines are in upright pixels of that visible part. No Android classes here, so it's tested on a PC.
 */
class CameraFrame(
    private val y: ByteArray, private val yRow: Int, private val yPix: Int,
    private val u: ByteArray, private val v: ByteArray, private val cRow: Int, private val cPix: Int,
    private val left: Int, private val top: Int, private val cropW: Int, private val cropH: Int, private val rotation: Int,
) {
    private val sideways = rotation == 90 || rotation == 270
    val width = if (sideways) cropH else cropW
    val height = if (sideways) cropW else cropH

    /** Its own copy of the picture, for work that goes on after the camera has reused the buffers. */
    fun copy() = CameraFrame(y.copyOf(), yRow, yPix, u.copyOf(), v.copyOf(), cRow, cPix, left, top, cropW, cropH, rotation)

    /** Upright point to sensor point. */
    private fun sx(px: Float, py: Float) = left + when (rotation) { 90 -> py; 180 -> cropW - 1 - px; 270 -> cropW - 1 - py; else -> px }
    private fun sy(px: Float, py: Float) = top + when (rotation) { 90 -> cropH - 1 - px; 180 -> cropH - 1 - py; 270 -> px; else -> py }

    class Small(val w: Int, val h: Int, val step: Float, val planes: Array<FloatArray>) {
        /** An outline found here, in the full picture's pixels. */
        fun full(q: Quad) = q.map { x, y -> (x + 0.5f) * step - 0.5f to (y + 0.5f) * step - 0.5f }
    }

    /** The visible part, upright, shrunk so its long side is [long] pixels: brightness and the two color planes. */
    fun small(long: Int): Small {
        val step = max(1f, max(width, height) / long.toFloat())
        val w = (width / step).toInt(); val h = (height / step).toInt()
        val out = Array(3) { FloatArray(w * h) }
        val n = min(3, max(1, step.roundToInt()))
        // a point's place in the camera's buffers is a part that hangs on x plus one that hangs on y: work each out once
        fun part(count: Int, per: Int, start: Float, gap: Float, color: Boolean, across: Boolean) = IntArray(count * per) {
            val p = (it / per + start + (it % per) * gap) * step - 0.5f
            val a = if (across) sx(p, 0f) else sx(0f, p); val b = if (across) sy(p, 0f) else sy(0f, p)
            val moves = across != sideways                      // it's this one that runs along the sensor's rows
            val at = (if (moves) a else b).toInt()
            if (color) (at shr 1) * (if (moves) cPix else cRow) else at * (if (moves) yPix else yRow)
        }
        val yx = part(w, n, 0.5f / n, 1f / n, false, true); val yy = part(h, n, 0.5f / n, 1f / n, false, false)
        val cx = part(w, 2, 0.25f, 0.5f, true, true); val cy = part(h, 2, 0.25f, 0.5f, true, false)
        val light = out[0]; val pu = out[1]; val pv = out[2]; val all = (n * n).toFloat()
        for (j in 0 until h) {
            val c0 = cy[2 * j]; val c1 = cy[2 * j + 1]
            for (i in 0 until w) {
                var sum = 0
                for (b in j * n until j * n + n) { val row = yy[b]; for (a in i * n until i * n + n) sum += y[row + yx[a]].toInt() and 0xFF }
                val k = j * w + i; val x0 = cx[2 * i]; val x1 = cx[2 * i + 1]
                light[k] = sum / all
                pu[k] = ((u[c0 + x0].toInt() and 0xFF) + (u[c0 + x1].toInt() and 0xFF) + (u[c1 + x0].toInt() and 0xFF) + (u[c1 + x1].toInt() and 0xFF)) / 4f
                pv[k] = ((v[c0 + x0].toInt() and 0xFF) + (v[c0 + x1].toInt() and 0xFF) + (v[c1 + x0].toInt() and 0xFF) + (v[c1 + x1].toInt() and 0xFF)) / 4f
            }
        }
        return Small(w, h, step, out)
    }

    /**
     * The card inside [q], laid flat: gray (or, with [color], full color) pixels (ARGB) of the part of the card from (x0, y0) to (x1, y1), as fractions
     * of its width and height, in a w x h picture. Anything outside the camera picture comes out gray.
     */
    fun flatten(q: Quad, w: Int, h: Int, x0: Float = 0f, y0: Float = 0f, x1: Float = 1f, y1: Float = 1f, color: Boolean = false): IntArray {
        val s = q.map { a, b -> sx(a, b) to sy(a, b) }
        // unit square to quad
        val dx1 = s.x[1] - s.x[2]; val dx2 = s.x[3] - s.x[2]; val dx3 = s.x[0] - s.x[1] + s.x[2] - s.x[3]
        val dy1 = s.y[1] - s.y[2]; val dy2 = s.y[3] - s.y[2]; val dy3 = s.y[0] - s.y[1] + s.y[2] - s.y[3]
        val den = dx1 * dy2 - dx2 * dy1
        val g = (dx3 * dy2 - dx2 * dy3) / den; val k = (dx1 * dy3 - dx3 * dy1) / den
        val a = s.x[1] - s.x[0] + g * s.x[1]; val b = s.x[3] - s.x[0] + k * s.x[3]
        val d = s.y[1] - s.y[0] + g * s.y[1]; val e = s.y[3] - s.y[0] + k * s.y[3]
        val maxX = left + cropW - 2; val maxY = top + cropH - 2
        val out = IntArray(w * h)
        for (j in 0 until h) {
            val cv = y0 + (y1 - y0) * (j + 0.5f) / h
            for (i in 0 until w) {
                val cu = x0 + (x1 - x0) * (i + 0.5f) / w
                val z = g * cu + k * cv + 1
                val fx = (a * cu + b * cv + s.x[0]) / z; val fy = (d * cu + e * cv + s.y[0]) / z
                val ix = fx.toInt(); val iy = fy.toInt()
                var c = 128
                if (fx >= left && fy >= top && ix <= maxX && iy <= maxY) {
                    val o = iy * yRow + ix * yPix; val tx = fx - ix; val ty = fy - iy
                    val p = (y[o].toInt() and 0xFF) * (1 - tx) + (y[o + yPix].toInt() and 0xFF) * tx
                    val r = (y[o + yRow].toInt() and 0xFF) * (1 - tx) + (y[o + yRow + yPix].toInt() and 0xFF) * tx
                    c = (p * (1 - ty) + r * ty).toInt()
                }
                out[j * w + i] = if (color && fx >= left && fy >= top && ix <= maxX && iy <= maxY) {
                    val o = (iy shr 1) * cRow + (ix shr 1) * cPix
                    val cb = (u[o].toInt() and 0xFF) - 128; val cr = (v[o].toInt() and 0xFF) - 128
                    val red = (c + 1.402f * cr).toInt().coerceIn(0, 255); val blue = (c + 1.772f * cb).toInt().coerceIn(0, 255)
                    val green = (c - 0.344f * cb - 0.714f * cr).toInt().coerceIn(0, 255)
                    (0xFF shl 24) or (red shl 16) or (green shl 8) or blue
                } else (0xFF shl 24) or (c shl 16) or (c shl 8) or c
            }
        }
        return out
    }
}

/**
 * Finds the card (or its sleeve) in a small picture: straight edges in brightness or color, then the four of them that
 * make a card-shaped outline (63 x 88 mm, any tilt, some perspective) with the most edge along its sides. When there's
 * an outline just around another (sleeve around card, card around its printed frame), the outer one wins.
 */
object CardEdges {
    const val LONG = 400                        // the long side of the picture it works on
    private const val ANGLES = 180
    private const val LINES = 56
    private const val BESIDE = 12
    private const val MOST = 7000               // edge pixels
    private const val EDGE = 2.2f               // brightness slope per pixel that counts as an edge

    private const val SURE = 1.15f              // less than this is more likely a pattern on the table

    private class Line(val c: Float, val s: Float, val r: Float) {      // c*x + s*y = r
        val angle = atan2(s, c)
        lateinit var run: IntArray              // how many edge pixels up to here along the line
        var t0 = 0
        fun t(x: Float, y: Float) = -s * x + c * y
        fun covered(a: Float, b: Float): Int {
            val i = (min(a, b).roundToInt() - t0).coerceIn(0, run.size - 1); val j = (max(a, b).roundToInt() - t0).coerceIn(0, run.size - 1)
            return run[j] - run[i]
        }
    }

    class Found(val quad: Quad, val score: Float)

    fun find(pic: CameraFrame.Small, last: Quad? = null): Found? {
        val w = pic.w; val h = pic.h; val n = w * h
        val gx = FloatArray(n); val gy = FloatArray(n); val mag = FloatArray(n)
        val tmp = FloatArray(n); val bl = FloatArray(n)
        for ((p, src) in pic.planes.withIndex()) {
            for (y in 0 until h) {
                val k0 = y * w; val k1 = k0 + w - 1
                tmp[k0] = (3 * src[k0] + src[k0 + 1]) / 4; tmp[k1] = (src[k1 - 1] + 3 * src[k1]) / 4
                for (k in k0 + 1 until k1) tmp[k] = (src[k - 1] + 2 * src[k] + src[k + 1]) / 4
            }
            for (y in 0 until h) {
                val k0 = y * w; val up = if (y > 0) w else 0; val dn = if (y < h - 1) w else 0
                for (k in k0 until k0 + w) bl[k] = (tmp[k - up] + 2 * tmp[k] + tmp[k + dn]) / 4
            }
            val f = if (p == 0) 0.125f else 0.25f             // color differences are smaller than brightness ones
            for (y in 1 until h - 1) for (x in 1 until w - 1) {
                val k = y * w + x
                val dx = (bl[k + 1 - w] + 2 * bl[k + 1] + bl[k + 1 + w] - bl[k - 1 - w] - 2 * bl[k - 1] - bl[k - 1 + w]) * f
                val dy = (bl[k + w - 1] + 2 * bl[k + w] + bl[k + w + 1] - bl[k - w - 1] - 2 * bl[k - w] - bl[k - w + 1]) * f
                val m = dx * dx + dy * dy
                if (m > mag[k]) { mag[k] = m; gx[k] = dx; gy[k] = dy }
            }
        }
        // thin the edges, and let each edge pixel vote for the lines it could be on
        val ex = IntArray(n); val ey = IntArray(n); val ea = FloatArray(n); val ew = FloatArray(n); var ne = 0
        for (y in 2 until h - 2) for (x in 2 until w - 2) {
            val k = y * w + x; val m = mag[k]; if (m < EDGE * EDGE) continue
            val ax = abs(gx[k]); val ay = abs(gy[k])
            val o = if (ax > 2.4f * ay) 1 else if (ay > 2.4f * ax) w else if (gx[k] * gy[k] > 0) w + 1 else w - 1
            if (m < mag[k - o] || m <= mag[k + o]) continue
            var a = atan2(gy[k], gx[k]); if (a < 0) a += PI.toFloat(); if (a >= PI.toFloat()) a -= PI.toFloat()
            ex[ne] = x; ey[ne] = y; ea[ne] = a; ew[ne] = sqrt(m); ne++
        }
        // On a busy table keep the strongest edges only, and let strong ones count for more. On a plain one, faint edges
        // (a black border on a black mat) are all there is, so they count too.
        if (ne < 40) return null
        val order = ew.copyOf(ne).also { it.sort() }
        val floor = if (ne > MOST) order[ne - MOST] else 0f; val full = max(8f, order[ne - 1 - ne / 5])
        var kept = 0
        for (i in 0 until ne) if (ew[i] >= floor) { ex[kept] = ex[i]; ey[kept] = ey[i]; ea[kept] = ea[i]; ew[kept] = 0.2f + 0.8f * min(1f, ew[i] / full); kept++ }
        ne = kept
        val edges = Edges(ex, ey, ea, ne)
        val half = hypot(w.toFloat(), h.toFloat()) / 2 + 3; val nr = (2 * half).toInt() + 2
        val votes = FloatArray(ANGLES * nr)
        for (i in 0 until ne) {
            val a0 = (ea[i] * ANGLES / PI.toFloat()).roundToInt(); val x = ex[i] - w / 2f; val y = ey[i] - h / 2f
            for (d in -3..3) {
                val a = (a0 + d + ANGLES) % ANGLES
                votes[a * nr + (x * COS[a] + y * SIN[a] + half).roundToInt()] += ew[i]
            }
        }
        val lines = ArrayList<Line>()
        fun add(l: Line?) { if (l != null && lines.none { same(it, l, w, h) }) lines.add(l) }
        for ((a, r) in peaks(votes, nr)) add(refine(COS[a], SIN[a], r - half + w / 2f * COS[a] + h / 2f * SIN[a], edges, w, h))
        // a sleeve's edge right beside the card's much stronger one gets lost in its votes: look alongside each line
        val beside = IntArray(2 * BESIDE + 1)
        for (l in lines.toList()) {
            beside.fill(0)
            edges.along(l.angle, 0.15f) { x, y, a ->
                val d = l.c * x + l.s * y - l.r
                if (abs(d) <= BESIDE && turn(a, l.angle) < 0.15f) beside[d.roundToInt() + BESIDE]++
            }
            for (k in 1 until 2 * BESIDE) if (abs(k - BESIDE) > 2 && beside[k] >= beside[k - 1] && beside[k] > beside[k + 1] && beside[k - 1] + beside[k] + beside[k + 1] > 50)
                add(refine(l.c, l.s, l.r + k - BESIDE, edges, w, h))
        }
        return best(lines, w, h, last)
    }

    private val COS = FloatArray(ANGLES) { cos(it * PI / ANGLES).toFloat() }
    private val SIN = FloatArray(ANGLES) { sin(it * PI / ANGLES).toFloat() }

    /** The strongest lines, as (angle, distance) bins. */
    private fun peaks(v: FloatArray, nr: Int): List<Pair<Int, Int>> {
        val s = FloatArray(v.size)
        for (a in 0 until ANGLES) for (r in 1 until nr - 1) { val k = a * nr + r; s[k] = v[k - 1] + v[k] + v[k + 1] }
        val c = ArrayList<Int>()
        for (a in 0 until ANGLES) for (r in 2 until nr - 2) {
            val k = a * nr + r; val x = s[k]
            if (x < 18f || x < s[k - 1] || x <= s[k + 1] || x < s[k - 2] || x <= s[k + 2]) continue
            // the next angle over (past 180 degrees the distance changes sign)
            val up = if (a < ANGLES - 1) s[k + nr] else s[nr - 1 - r]; val dn = if (a > 0) s[k - nr] else s[(ANGLES - 1) * nr + nr - 1 - r]
            if (x < up || x <= dn) continue
            c.add(k)
        }
        c.sortByDescending { s[it] }
        val keep = ArrayList<Pair<Int, Int>>()
        for (k in c) {
            val a = k / nr; val r = k % nr
            if (keep.any { (b, q) -> val d = abs(a - b); (d <= 3 && abs(q - r) <= 2) || (d >= ANGLES - 3 && abs(nr - 1 - q - r) <= 2) }) continue
            keep.add(a to r); if (keep.size >= LINES) break
        }
        return keep
    }

    /** The edge pixels sorted by the direction of their edge, as most questions are about those along one line. */
    private class Edges(ex: IntArray, ey: IntArray, ea: FloatArray, n: Int) {
        val x = FloatArray(n); val y = FloatArray(n); val a = FloatArray(n)
        val from = IntArray(BINS + 1)
        init {
            fun bin(v: Float) = (v * BINS / PI.toFloat()).toInt().coerceIn(0, BINS - 1)
            for (i in 0 until n) from[bin(ea[i]) + 1]++
            for (b in 0 until BINS) from[b + 1] += from[b]
            val next = from.copyOf()
            for (i in 0 until n) { val k = next[bin(ea[i])]++; x[k] = ex[i].toFloat(); y[k] = ey[i].toFloat(); a[k] = ea[i] }
        }
        /** Those within about [near] of the direction [angle], and maybe a few more. */
        inline fun along(angle: Float, near: Float, each: (Float, Float, Float) -> Unit) {
            val mid = Math.floorMod((angle * BINS / PI.toFloat()).roundToInt(), BINS); val reach = (near * BINS / PI.toFloat()).toInt() + 2
            for (part in -1..1) {                   // directions go round: 179 degrees is next to 0
                val lo = max(0, mid - reach + part * BINS); val hi = min(BINS - 1, mid + reach + part * BINS)
                if (lo <= hi) for (i in from[lo] until from[hi + 1]) each(x[i], y[i], a[i])
            }
        }
    }
    private const val BINS = 90

    /** Fits the line to the edge pixels along it, and notes where along it there are any. */
    private fun refine(c0: Float, s0: Float, r0: Float, edges: Edges, w: Int, h: Int): Line? {
        var c = c0; var s = s0; var r = r0
        for (pass in 0..1) {
            val near = if (pass == 0) 2.5f else 1.4f; val ang = atan2(s, c)
            var m = 0; var mx = 0.0; var my = 0.0; var xx = 0.0; var yy = 0.0; var xy = 0.0
            edges.along(ang, 0.21f) { x, y, a ->
                if (abs(c * x + s * y - r) <= near && turn(a, ang) <= 0.21f) { m++; mx += x; my += y; xx += x * x.toDouble(); yy += y * y.toDouble(); xy += x * y.toDouble() }
            }
            if (m < 20) return null
            mx /= m; my /= m; xx = xx / m - mx * mx; yy = yy / m - my * my; xy = xy / m - mx * my
            val along = 0.5 * atan2(2 * xy, xx - yy)              // the direction the pixels run in
            c = -sin(along).toFloat(); s = cos(along).toFloat(); r = (c * mx + s * my).toFloat()
        }
        val l = Line(c, s, r); val reach = hypot(w.toFloat(), h.toFloat()).toInt() + 2
        val on = BooleanArray(2 * reach + 1)
        edges.along(l.angle, 0.3f) { x, y, a ->
            if (abs(c * x + s * y - r) <= 1.2f && turn(a, l.angle) <= 0.3f) {
                val t = l.t(x, y).roundToInt() + reach
                for (d in -1..1) if (t + d in on.indices) on[t + d] = true       // bridges the one-pixel steps of a tilted edge
            }
        }
        l.t0 = -reach; l.run = IntArray(on.size); var k = 0
        for (i in on.indices) { if (on[i]) k++; l.run[i] = k }
        return l
    }

    /** The angle between two undirected directions. */
    private fun turn(a: Float, b: Float): Float { val p = PI.toFloat(); var d = abs(a - b); if (d >= p) d -= p; if (d > p / 2) d = p - d; return d }
    private fun same(a: Line, b: Line, w: Int, h: Int): Boolean {
        if (turn(a.angle, b.angle) > 0.05f) return false
        val sg = if (a.c * b.c + a.s * b.s < 0) -1 else 1; val x = w / 2f; val y = h / 2f
        return abs((a.c * x + a.s * y - a.r) - sg * (b.c * x + b.s * y - b.r)) < 1.5f
    }

    private class Pair2(val a: Line, val b: Line, val gap: Float)
    private class Cand(val x: FloatArray, val y: FloatArray, val score: Float, val area: Float)

    private fun best(lines: List<Line>, w: Int, h: Int, last: Quad?): Found? {
        val cx = w / 2f; val cy = h / 2f; val pairs = ArrayList<Pair2>()
        for (i in lines.indices) for (j in i + 1 until lines.size) {
            val a = lines[i]; val b = lines[j]
            if (turn(a.angle, b.angle) > 0.2f) continue
            val sg = if (a.c * b.c + a.s * b.s < 0) -1 else 1
            val gap = abs((a.c * cx + a.s * cy - a.r) - sg * (b.c * cx + b.s * cy - b.r))
            if (gap > 0.22f * min(w, h)) pairs.add(Pair2(a, b, gap))
        }
        val c = ArrayList<Cand>(); val x = FloatArray(4); val y = FloatArray(4)
        for (i in pairs.indices) for (j in i + 1 until pairs.size) {
            val p = pairs[i]; val q = pairs[j]; val shape = min(p.gap, q.gap) / max(p.gap, q.gap)
            if (shape < 0.58f || shape > 0.86f) continue
            if (turn(p.a.angle, q.a.angle) < 1.25f) continue
            if (!cross(p.a, q.a, x, y, 0) || !cross(p.a, q.b, x, y, 1) || !cross(p.b, q.b, x, y, 2) || !cross(p.b, q.a, x, y, 3)) continue
            score(p, q, x, y, w, h, last)?.let { c.add(it) }
        }
        var b = c.maxByOrNull { it.score } ?: return null
        // the card's printed frame, or the card in a sleeve: step out to the next outline around it, if there's a good one
        while (true) b = c.filter { it.area > b.area * 1.02f && it.area < b.area * 1.5f && it.score > b.score - 0.17f && around(it, b) }.minByOrNull { it.area } ?: break
        // or one half of the card (the picture, or the text box): the whole card is about twice the size, and such a half lies
        // across it. One the same way up isn't half a card but a whole one, on a mat whose edges happen to have the shape of a card.
        c.filter { it.area > b.area * 1.7f && it.area < b.area * 2.4f && it.score > b.score - 0.3f && turn(lengthwise(it), lengthwise(b)) > 0.8f && around(it, b) }.maxByOrNull { it.score }?.let { b = it }
        if (b.score < SURE) return null
        return Found(upright(b), b.score)
    }

    /** The direction its long sides run in. */
    private fun lengthwise(q: Cand): Float {
        val i = if (hypot(q.x[1] - q.x[0], q.y[1] - q.y[0]) > hypot(q.x[2] - q.x[1], q.y[2] - q.y[1])) 0 else 1
        val a = atan2(q.y[i + 1] - q.y[i], q.x[i + 1] - q.x[i]); return if (a < 0) a + PI.toFloat() else a
    }

    private fun cross(a: Line, b: Line, x: FloatArray, y: FloatArray, i: Int): Boolean {
        val d = a.c * b.s - b.c * a.s; if (abs(d) < 0.5f) return false
        x[i] = (a.r * b.s - b.r * a.s) / d; y[i] = (a.c * b.r - b.c * a.r) / d
        return true
    }

    private fun score(p: Pair2, q: Pair2, x: FloatArray, y: FloatArray, w: Int, h: Int, last: Quad?): Cand? {
        for (i in 0..3) if (x[i] < -0.15f * w || x[i] > 1.15f * w || y[i] < -0.12f * h || y[i] > 1.12f * h) return null
        val s0 = hypot(x[1] - x[0], y[1] - y[0]); val s1 = hypot(x[2] - x[1], y[2] - y[1]); val s2 = hypot(x[3] - x[2], y[3] - y[2]); val s3 = hypot(x[0] - x[3], y[0] - y[3])
        if (min(s0, s2) < 0.8f * max(s0, s2) || min(s1, s3) < 0.8f * max(s1, s3)) return null
        val a = (s0 + s2) / 2; val b = (s1 + s3) / 2; val shape = min(a, b) / max(a, b)
        if (shape < 0.63f || shape > 0.8f || min(a, b) < 0.25f * min(w, h)) return null
        val area = a * b
        var sum = 0f; var low = 1f; var past = 0f
        val sides = arrayOf(p.a, q.b, p.b, q.a)
        val whole = (0..3).all { x[it] > 2 && y[it] > 2 && x[it] < w - 3 && y[it] < h - 3 }
        for (i in 0..3) {
            val j = (i + 1) and 3; val l = sides[i]
            // the middle 88% of the side, less whatever is outside the picture
            var n = 0; var inside = 0
            if (whole) { n = 1; inside = 1 } else for (k in 0..24) { val t = 0.06f + 0.88f * k / 24; val px = x[i] + (x[j] - x[i]) * t; val py = y[i] + (y[j] - y[i]) * t; n++; if (px > 2 && py > 2 && px < w - 3 && py < h - 3) inside++ }
            if (inside < 0.5f * n) return null
            val ta = l.t(x[i] + (x[j] - x[i]) * 0.06f, y[i] + (y[j] - y[i]) * 0.06f); val tb = l.t(x[i] + (x[j] - x[i]) * 0.94f, y[i] + (y[j] - y[i]) * 0.94f)
            val f = min(1f, l.covered(ta, tb) / (abs(tb - ta) * inside / n))
            if (f < 0.3f) return null
            sum += f; low = min(low, f)
            // a card's side stops at its corners; a table's lines, and the card's sides past its picture, carry on
            for (e in 0..1) {
                val u0 = if (e == 0) -0.05f else 1.05f; val u1 = if (e == 0) -0.2f else 1.2f
                val x1 = x[i] + (x[j] - x[i]) * u1; val y1 = y[i] + (y[j] - y[i]) * u1
                if (x1 < 2 || y1 < 2 || x1 > w - 3 || y1 > h - 3) continue
                val t0 = l.t(x[i] + (x[j] - x[i]) * u0, y[i] + (y[j] - y[i]) * u0); val t1 = l.t(x1, y1)
                past += min(1f, l.covered(t0, t1) / abs(t1 - t0)) / 8
            }
        }
        val mean = sum / 4; if (mean < 0.62f) return null
        // how far from parallel the sides are, beyond what a slightly tilted phone does
        val skew = max(0f, turn(p.a.angle, p.b.angle) - 0.06f) + max(0f, turn(q.a.angle, q.b.angle) - 0.06f)
        // a little for size, a little against odd shapes, a little for where the card was a moment ago
        var s = mean + 0.4f * low + 0.25f * min(1f, area / (0.4f * w * h)) - 1.5f * max(0f, abs(shape - 0.716f) - 0.03f) - 2f * skew - 0.6f * past
        if (last != null && hypot(x.sum() / 4 - last.cx, y.sum() / 4 - last.cy) < 0.08f * last.height && abs(a + b - last.width - last.height) < 0.08f * (a + b)) s += 0.12f
        return Cand(x.copyOf(), y.copyOf(), s, area)
    }

    private fun around(o: Cand, i: Cand): Boolean {
        for (k in 0..3) if (!contains(o, i.x[k], i.y[k], 1.5f)) return false
        return true
    }
    private fun contains(q: Cand, px: Float, py: Float, slack: Float): Boolean {
        val turn = if ((q.x[1] - q.x[0]) * (q.y[2] - q.y[1]) - (q.y[1] - q.y[0]) * (q.x[2] - q.x[1]) > 0) 1 else -1
        for (i in 0..3) { val j = (i + 1) and 3; val dx = q.x[j] - q.x[i]; val dy = q.y[j] - q.y[i]
            if (turn * (dx * (py - q.y[i]) - dy * (px - q.x[i])) / hypot(dx, dy) < -slack) return false }
        return true
    }

    /** Corners clockwise, starting so that the short side nearest the top of the picture is the card's top. */
    private fun upright(c: Cand): Quad {
        var x = c.x; var y = c.y
        if ((x[1] - x[0]) * (y[2] - y[1]) - (y[1] - y[0]) * (x[2] - x[1]) < 0) { x = x.reversedArray(); y = y.reversedArray() }
        val q = Quad(x, y); val first = if (q.width < q.height) 0 else 1
        val r = Quad(FloatArray(4) { x[(it + first) and 3] }, FloatArray(4) { y[(it + first) and 3] })
        return if (r.y[0] + r.y[1] <= r.y[2] + r.y[3]) r else r.turned()
    }
}

/** Follows the card from picture to picture: steadies the outline, rides out a missed picture or two, notices a new card. */
class CardTracker {
    var quad: Quad? = null; private set
    private var missed = 0
    private var other: Quad? = null

    fun update(found: Quad?): Quad? {
        val q = quad
        if (found == null) { other = null; if (++missed > 4) { quad = null }; return quad }
        missed = 0
        if (q == null) { quad = found; return quad }
        // keep the same corner as the top left while a sideways card wobbles around level
        val f = if (found.farthest(q) > found.turned().farthest(q)) found.turned() else found
        val d = f.farthest(q) / q.width
        if (d > 0.12f) {
            // a jump: a moved card, or one bad picture. Believe it the second time.
            val o = other; other = f
            if (o != null && min(o.farthest(f), o.farthest(f.turned())) < 0.25f * q.width) { quad = found; other = null }
            return quad
        }
        other = null
        quad = q.mix(f, if (d < 0.02f) 0.35f else 0.7f)
        return quad
    }
}
