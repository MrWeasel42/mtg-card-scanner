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

    private fun match(o: CardLook, turned: Boolean) = correlate(d, o.d, W, H, 5, 8, 43, 37, 3, turned)          // the art

    companion object {
        const val SAME = 0.66f
        internal const val W = 48; internal const val H = 67; private const val FINE = 4

        fun of(fr: CameraFrame, q: Quad) = of(fr.flatten(q, W * FINE, H * FINE))

        /** From the card laid flat, 192 x 268 gray pixels (ARGB). */
        fun of(px: IntArray): CardLook {
            val g = FloatArray(W * H)
            for (y in 0 until H * FINE) for (x in 0 until W * FINE) g[y / FINE * W + x / FINE] += (px[y * W * FINE + x] and 0xFF) / (FINE * FINE).toFloat()
            return CardLook(slopes(g, W, H))
        }

        /** Softened, then the brightness slope at each spot, long ones shortened so that glare and contrast hardly count. */
        internal fun slopes(g: FloatArray, w: Int, h: Int): FloatArray {
            fun at(s: FloatArray, x: Int, y: Int) = s[y.coerceIn(0, h - 1) * w + x.coerceIn(0, w - 1)]
            val t = FloatArray(w * h) { (at(g, it % w - 1, it / w) + 2 * g[it] + at(g, it % w + 1, it / w)) / 4 }
            val b = FloatArray(w * h) { (at(t, it % w, it / w - 1) + 2 * t[it] + at(t, it % w, it / w + 1)) / 4 }
            val d = FloatArray(w * h * 2)
            for (y in 0 until h) for (x in 0 until w) {
                val dx = at(b, x + 1, y - 1) + 2 * at(b, x + 1, y) + at(b, x + 1, y + 1) - at(b, x - 1, y - 1) - 2 * at(b, x - 1, y) - at(b, x - 1, y + 1)
                val dy = at(b, x - 1, y + 1) + 2 * at(b, x, y + 1) + at(b, x + 1, y + 1) - at(b, x - 1, y - 1) - 2 * at(b, x, y - 1) - at(b, x + 1, y - 1)
                val m = sqrt(dx * dx + dy * dy) + 12
                d[(y * w + x) * 2] = dx / m; d[(y * w + x) * 2 + 1] = dy / m
            }
            return d
        }

        /** Best correlation of a box of the one with the other, moved a little either way (the outline is never exact). turned: the other one upside down. */
        internal fun correlate(d: FloatArray, o: FloatArray, w: Int, h: Int, x0: Int, y0: Int, x1: Int, y1: Int, move: Int, turned: Boolean = false): Float {
            var best = -1f
            for (my in -move..move) for (mx in -move..move) {
                var a0 = 0f; var a1 = 0f; var b0 = 0f; var b1 = 0f; var aa = 0f; var bb = 0f; var ab = 0f
                for (y in y0 until y1) for (x in x0 until x1) {
                    val i = (y * w + x) * 2
                    val v = y + my; val u = x + mx
                    val j = if (turned) ((h - 1 - v) * w + w - 1 - u) * 2 else (v * w + u) * 2
                    val s = if (turned) -1 else 1                    // upside down, every edge points the other way
                    val p = d[i]; val q = d[i + 1]; val r = s * o[j]; val t = s * o[j + 1]
                    a0 += p; a1 += q; b0 += r; b1 += t; aa += p * p + q * q; bb += r * r + t * t; ab += p * r + q * t
                }
                val n = ((y1 - y0) * (x1 - x0)).toFloat()
                val va = aa - (a0 * a0 + a1 * a1) / n; val vb = bb - (b0 * b0 + b1 * b1) / n
                best = max(best, (ab - (a0 * b0 + a1 * b1) / n) / (sqrt(max(0f, va) * max(0f, vb)) + 1e-3f))
            }
            return best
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
    /** What to do with a camera picture. KEEP: the sharpest yet of a card lying still; MOVING: forget the one kept; FINGERS: that, and say what it's waiting for. */
    enum class Do { NOTHING, MOVING, FINGERS, KEEP, TAKE, TAKE_COPY, SAME_AGAIN, NO_EDGES }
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
    private var covered = false                     // something was over it since: maybe another one, laid right on top
    private var stirred = false                     // it moved or changed a little since: that may have been one sliding onto it
    private var lying = false                       // the last one taken lay on its side
    private var asked = 0L                          // when another copy was asked for
    private var hand = 0L                           // since when there are fingers over a card that lies still
    private var said = false                        // that it's waiting for them
    private var force = false                       // a tap while it waits: take it anyway
    private var inVain = 0                          // cards in a row it waited for with nothing changing: then it's the table that looks like skin
    val last get() = synchronized(this) { cards.lastOrNull() }

    /** Another copy, please: the next card that lies still counts, whatever it is. */
    @Synchronized fun ask(now: Long) { asked = now; if (said) force = true }
    val asking get() = synchronized(this) { asked != 0L }

    @Synchronized fun reset() { cards.clear(); skip = null; before = null; look = null; still = 0; moved = true; told = false; covered = false; stirred = false; left = true; settled = false; asked = 0; lying = false; hand = 0; said = false; force = false; inVain = 0 }

    /** The person took it back, or the PC could make nothing of it: showing it again (after it's been away) counts as new. */
    @Synchronized fun forget(c: Card) { if (c === cards.lastOrNull()) skip = c; cards.remove(c); told = false; settled = false }
    /** The PC says this one is the card before it. */
    @Synchronized fun repeat(c: Card) {
        val i = cards.indexOf(c); if (i < 1) return
        cards[i - 1].looks += c.looks; while (cards[i - 1].looks.size > 8) cards[i - 1].looks.removeAt(0)
        cards.removeAt(i); told = true
    }

    /** One camera picture. at: the outline, or null. fingers: there are some over the card. */
    @Synchronized fun see(at: Quad?, seen: CardLook?, sharpness: Float, now: Long, fingers: Boolean = false): Do {
        if (at == null || seen == null) {
            if (++lost >= 2) { before = null; look = null; still = 0; best = 0f; left = true; moved = true; settled = false; told = false; skip = null; hand = 0; said = false; force = false }
            if (asked != 0L && now - asked > 4000) { asked = 0; return Do.NO_EDGES }
            return Do.NOTHING
        }
        lost = 0
        val was = before; val looked = look; val had = sharp
        before = at; look = seen; sharp = sharpness
        val shift = if (was == null) 1f else minOf(at.farthest(was), at.turned().farthest(was)) / at.width
        val alike = if (looked == null) 0f else seen.like(looked)
        if (shift > 0.08f || alike < CardLook.SAME) moved = true
        if (looked != null && alike < CardLook.SAME && cards.isNotEmpty() && !seen.same(looked) && !cards.last().looks.any(seen::same)) { covered = true; told = false }
        if (shift > 0.035f || alike < 0.75f) { still = 1; best = 0f; settled = false; stirred = true; hand = 0; said = false; return Do.MOVING }
        if (fingers) {
            if (hand == 0L) hand = now
            if (!force && now - hand < (if (inVain < 2) PATIENCE else PATIENCE / 6)) {
                still = 1; best = 0f
                val old = cards.isNotEmpty() && (settled || cards.last().looks.any(seen::same)) || skip?.looks?.any(seen::same) == true
                if (said || old && asked == 0L || now - hand < 400) return Do.MOVING
                said = true; return Do.FINGERS
            }
        }
        still++
        if (!fingers && still >= 3) { hand = 0; said = false }
        val better = sharpness > best; if (better) best = sharpness
        val hold = if (better) Do.KEEP else Do.NOTHING
        val focusing = sharpness > had * 1.08f || sharpness < best * 0.8f
        if (still < 3 || focusing && still < 7) return hold
        // half a card (its picture with the name) has the shape of a whole one on its side: give the whole one time to show up
        if (onItsSide(at) && !lying && still < 15) return hold
        skip?.let { if (it.looks.any(seen::same)) return hold; skip = null; left = true }
        val same = cards.isNotEmpty() && (settled || cards.last().looks.any(seen::same))
        if (same) settled = true
        if (asked != 0L) {
            // asked before the next copy was laid down: give it a moment to arrive
            if (!moved && now - asked < 2500) return hold
            return took(at, seen, if (same) Do.TAKE_COPY else Do.TAKE)
        }
        // never quietly: a second copy of a land looks just like the first one (Eric's decks came out a card or two short)
        if (same) { if (!told && (left || still >= 5 && (covered || stirred && cards.last().looks.maxOf(seen::like) < 0.8f))) { told = true; covered = false; stirred = false; return Do.SAME_AGAIN }; return hold }
        // it never left the picture, but looks different: another card on top of it, or just a hand in the way
        if (!left && still < 5) return hold
        return took(at, seen, Do.TAKE)
    }

    private fun onItsSide(q: Quad) = kotlin.math.abs(q.x[1] - q.x[0]) < kotlin.math.abs(q.y[1] - q.y[0])

    private fun took(at: Quad, seen: CardLook, what: Do): Do {
        lying = onItsSide(at)
        cards += Card(((if (what == Do.TAKE_COPY) cards.last().looks.takeLast(7) else emptyList()) + seen).toMutableList())
        if (cards.size > 30) cards.removeAt(0)
        inVain = if (hand == 0L) 0 else if (force) inVain else inVain + 1
        hand = 0; said = false; force = false
        asked = 0; left = false; moved = false; told = false; covered = false; stirred = false; still = 1; settled = true
        return what
    }

    private companion object { const val PATIENCE = 6000L }       // how long fingers may stay on a card that lies still
}
