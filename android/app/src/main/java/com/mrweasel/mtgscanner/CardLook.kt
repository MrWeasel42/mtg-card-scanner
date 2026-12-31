package com.mrweasel.mtgscanner

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sqrt

/**
 * What a card's picture area looks like, boiled down to the direction of its edges on a small grid. Tells one card from
 * another without reading anything, whatever the light, the sleeve or the way up. The same art scores 0.66 or more;
 * different cards stayed under 0.6 on 135 real photos.
 */
class CardLook private constructor(private val d: FloatArray) {
    fun like(o: CardLook): Float = max(match(o, false), match(o, true))
    fun same(o: CardLook) = like(o) >= SAME

    /** Best correlation of this one's art box with the other's, moved a little either way (the outline is never exact). */
    private fun match(o: CardLook, turned: Boolean): Float {
        var best = -1f
        for (my in -MOVE..MOVE) for (mx in -MOVE..MOVE) {
            var a0 = 0f; var a1 = 0f; var b0 = 0f; var b1 = 0f; var aa = 0f; var bb = 0f; var ab = 0f
            for (y in Y0 until Y1) for (x in X0 until X1) {
                val i = (y * W + x) * 2
                val v = y + my; val u = x + mx
                val j = if (turned) ((H - 1 - v) * W + W - 1 - u) * 2 else (v * W + u) * 2
                val s = if (turned) -1 else 1                    // upside down, every edge points the other way
                val p = d[i]; val q = d[i + 1]; val r = s * o.d[j]; val t = s * o.d[j + 1]
                a0 += p; a1 += q; b0 += r; b1 += t; aa += p * p + q * q; bb += r * r + t * t; ab += p * r + q * t
            }
            val n = ((Y1 - Y0) * (X1 - X0)).toFloat()
            val va = aa - (a0 * a0 + a1 * a1) / n; val vb = bb - (b0 * b0 + b1 * b1) / n
            best = max(best, (ab - (a0 * b0 + a1 * b1) / n) / (sqrt(max(0f, va) * max(0f, vb)) + 1e-3f))
        }
        return best
    }

    companion object {
        const val SAME = 0.66f
        private const val W = 48; private const val H = 67; private const val MOVE = 3; private const val FINE = 4
        private const val X0 = 5; private const val X1 = 43; private const val Y0 = 8; private const val Y1 = 37       // the art

        fun of(fr: CameraFrame, q: Quad) = of(fr.flatten(q, W * FINE, H * FINE))

        /** From the card laid flat, 192 x 268 gray pixels (ARGB). */
        fun of(px: IntArray): CardLook {
            val g = FloatArray(W * H)
            for (y in 0 until H * FINE) for (x in 0 until W * FINE) g[y / FINE * W + x / FINE] += (px[y * W * FINE + x] and 0xFF) / (FINE * FINE).toFloat()
            // soften, then the brightness slope at each spot, long ones shortened so that glare and contrast hardly count
            fun at(s: FloatArray, x: Int, y: Int) = s[y.coerceIn(0, H - 1) * W + x.coerceIn(0, W - 1)]
            val t = FloatArray(W * H) { (at(g, it % W - 1, it / W) + 2 * g[it] + at(g, it % W + 1, it / W)) / 4 }
            val b = FloatArray(W * H) { (at(t, it % W, it / W - 1) + 2 * t[it] + at(t, it % W, it / W + 1)) / 4 }
            val d = FloatArray(W * H * 2)
            for (y in 0 until H) for (x in 0 until W) {
                val dx = at(b, x + 1, y - 1) + 2 * at(b, x + 1, y) + at(b, x + 1, y + 1) - at(b, x - 1, y - 1) - 2 * at(b, x - 1, y) - at(b, x - 1, y + 1)
                val dy = at(b, x - 1, y + 1) + 2 * at(b, x, y + 1) + at(b, x + 1, y + 1) - at(b, x - 1, y - 1) - 2 * at(b, x, y - 1) - at(b, x + 1, y - 1)
                val m = sqrt(dx * dx + dy * dy) + 12
                d[(y * W + x) * 2] = dx / m; d[(y * W + x) * 2 + 1] = dy / m
            }
            return CardLook(d)
        }

        /** How sharp the card is in this picture: only good for comparing pictures of the same card. */
        fun sharpness(fr: CameraFrame, q: Quad): Float {
            val w = (q.width * 0.4f).toInt().coerceIn(32, 360); val h = w
            val px = fr.flatten(q, w, h, 0.1f, 0.5f, 0.5f, 0.786f)              // the type line and the start of the text
            var sum = 0L
            for (y in 1 until h) for (x in 1 until w) { val k = y * w + x; val c = px[k] and 0xFF; sum += abs(c - (px[k - 1] and 0xFF)) + abs(c - (px[k - w] and 0xFF)) }
            return sum.toFloat() / (w * h)
        }
    }
}

/**
 * Decides when to take a picture for the PC, without reading the card: a card-shaped outline that lies still and isn't
 * the card taken last. That one is taken again only when the person asks. Not tied to the camera, so it's tested by itself.
 */
class PictureTaker {
    /** What to do with a camera picture. KEEP: the sharpest yet of a card lying still; MOVING: forget the one kept. */
    enum class Do { NOTHING, MOVING, KEEP, TAKE, TAKE_COPY, SAME_AGAIN, NO_EDGES }
    /** A card taken: how it looked, once for each picture that turned out to be of it. */
    class Card(val looks: MutableList<CardLook>)

    private val cards = ArrayList<Card>()           // the last few, newest last
    private var skip: Card? = null                  // taken back, or not readable: not taken again until it's been away
    private var before: Quad? = null; private var look: CardLook? = null; private var sharp = 0f
    private var still = 0                           // pictures in a row it hasn't moved
    private var lost = 0
    private var best = 0f                           // the sharpest of those
    private var left = true                         // since the last one was taken: out of the picture,
    private var moved = true                        // or at least somewhere else or looking different
    private var settled = false                     // the card lying there is the last one: glare may change its looks, but it's still that one
    private var told = false
    private var asked = 0L                          // when another copy was asked for
    val last get() = synchronized(this) { cards.lastOrNull() }

    /** Another copy, please: the next card that lies still counts, whatever it is. */
    @Synchronized fun ask(now: Long) { asked = now }
    val asking get() = synchronized(this) { asked != 0L }

    @Synchronized fun reset() { cards.clear(); skip = null; before = null; look = null; still = 0; moved = true; told = false; left = true; settled = false; asked = 0 }

    /** The person took it back, or the PC could make nothing of it: showing it again (after it's been away) counts as new. */
    @Synchronized fun forget(c: Card) { if (c === cards.lastOrNull()) skip = c; cards.remove(c); told = false; settled = false }
    /** The PC says this one is the card before it. */
    @Synchronized fun repeat(c: Card) {
        val i = cards.indexOf(c); if (i < 1) return
        cards[i - 1].looks += c.looks; while (cards[i - 1].looks.size > 8) cards[i - 1].looks.removeAt(0)
        cards.removeAt(i); told = true
    }

    /** One camera picture. at: the outline, or null. */
    @Synchronized fun see(at: Quad?, seen: CardLook?, sharpness: Float, now: Long): Do {
        if (at == null || seen == null) {
            if (++lost >= 2) { before = null; look = null; still = 0; best = 0f; left = true; moved = true; settled = false; told = false; skip = null }
            if (asked != 0L && now - asked > 4000) { asked = 0; return Do.NO_EDGES }
            return Do.NOTHING
        }
        lost = 0
        val was = before; val looked = look; val had = sharp
        before = at; look = seen; sharp = sharpness
        val shift = if (was == null) 1f else minOf(at.farthest(was), at.turned().farthest(was)) / at.width
        val alike = if (looked == null) 0f else seen.like(looked)
        if (shift > 0.08f || alike < CardLook.SAME) moved = true
        if (shift > 0.035f || alike < 0.75f) { still = 1; best = 0f; settled = false; return Do.MOVING }
        still++
        val better = sharpness > best; if (better) best = sharpness
        val hold = if (better) Do.KEEP else Do.NOTHING
        val focusing = sharpness > had * 1.08f || sharpness < best * 0.8f
        if (still < 3 || focusing && still < 7) return hold
        skip?.let { if (it.looks.any(seen::same)) return hold; skip = null; left = true }
        val same = cards.isNotEmpty() && (settled || cards.last().looks.any(seen::same))
        if (same) settled = true
        if (asked != 0L) {
            // asked before the next copy was laid down: give it a moment to arrive
            if (!moved && now - asked < 2500) return hold
            return took(seen, if (same) Do.TAKE_COPY else Do.TAKE)
        }
        if (same) { if (left && !told) { told = true; return Do.SAME_AGAIN }; return hold }
        // it never left the picture, but looks different: another card on top of it, or just a hand in the way
        if (!left && still < 5) return hold
        return took(seen, Do.TAKE)
    }

    private fun took(seen: CardLook, what: Do): Do {
        cards += Card(((if (what == Do.TAKE_COPY) cards.last().looks.takeLast(7) else emptyList()) + seen).toMutableList())
        if (cards.size > 30) cards.removeAt(0)
        asked = 0; left = false; moved = false; told = false; still = 1; settled = true
        return what
    }
}
