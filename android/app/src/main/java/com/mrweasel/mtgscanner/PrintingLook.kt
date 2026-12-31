package com.mrweasel.mtgscanner

/**
 * Which printing of a card it is, by comparing the camera's picture with Scryfall's of each printing: the art, the frame,
 * the set symbol and the bottom of the card. The collector number is too small for the camera, or not there at all, on
 * many cards. On 135 of Eric's photos this alone names the right one of up to 774 printings 109 times; the newest one, as
 * it was before, 30 times.
 */
class PrintingLook private constructor(private val whole: FloatArray, private val foot: FloatArray) {
    fun sameArt(o: PrintingLook) = CardLook.correlate(whole, o.whole, W, H, 5, 8, 43, 37, 3) >= 0.6f
    class Printing(val look: PrintingLook?, /** nothing special: not a promo, a List reprint or foil only */ val plain: Boolean, /** the text that was read says so too */ val hint: Boolean = false)
    /** at: the printing. sure: nothing else comes close. known: the art is there at all; if not, the name was misread. */
    class Pick(val at: Int, val sure: Boolean, val known: Boolean)

    companion object {
        private const val W = CardLook.W; private const val H = CardLook.H; private const val W2 = 2 * W; private const val H2 = 2 * H

        /** From an upright card without anything around it, w x h pixels (ARGB). */
        fun of(px: IntArray, w: Int, h: Int) = PrintingLook(CardLook.slopes(grid(px, w, h, W, H), W, H), CardLook.slopes(grid(px, w, h, W2, H2), W2, H2))

        private fun grid(px: IntArray, w: Int, h: Int, gw: Int, gh: Int): FloatArray {
            val out = FloatArray(gw * gh); val n = 3
            fun gray(x: Int, y: Int): Float { val p = px[y.coerceIn(0, h - 1) * w + x.coerceIn(0, w - 1)]; return 0.299f * (p shr 16 and 0xFF) + 0.587f * (p shr 8 and 0xFF) + 0.114f * (p and 0xFF) }
            for (j in 0 until gh * n) for (i in 0 until gw * n) {
                val x = (i + 0.5f) * w / (gw * n) - 0.5f; val y = (j + 0.5f) * h / (gh * n) - 0.5f
                val a = kotlin.math.floor(x).toInt(); val b = kotlin.math.floor(y).toInt(); val u = x - a; val v = y - b
                out[j / n * gw + i / n] += ((gray(a, b) * (1 - u) + gray(a + 1, b) * u) * (1 - v) + (gray(a, b + 1) * (1 - u) + gray(a + 1, b + 1) * u) * v) / (n * n)
            }
            return out
        }

        fun pick(photo: PrintingLook, all: List<Printing>): Pick? {
            var best = -1; var top = -9f; var next = -9f; val raw = FloatArray(all.size) { -9f }
            for ((k, p) in all.withIndex()) {
                val o = p.look ?: continue
                raw[k] = (CardLook.correlate(photo.whole, o.whole, W, H, 3, 3, 45, 64, 2) + CardLook.correlate(photo.foot, o.foot, W2, H2, 8, 72, 88, 126, 3)) / 2
                val s = raw[k] + (if (p.plain) 0.03f else 0f) + (if (p.hint) 0.06f else 0f)
                if (s > top) { next = top; top = s; best = k } else next = maxOf(next, s)
            }
            if (best < 0) return null
            val art = CardLook.correlate(photo.whole, all[best].look!!.whole, W, H, 5, 8, 43, 37, 2)
            val known = art >= 0.55f
            return Pick(best, known && all.all { it.look != null } && top - next >= 0.03f && raw.indices.all { it == best || all[it].hint != all[best].hint || raw[it] <= raw[best] - 0.015f }, known)
        }
    }
}
