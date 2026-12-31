package com.mrweasel.mtgscanner

import kotlin.math.ln

/**
 * Is a hand reaching over the card? A finger can only get there across the card's edge, so this looks at the table right
 * around the card: skin is redder and darker than the rest of it, also when it's so blurred that you can see through it.
 * On 139 real photos it found all 30 with a finger over the card, and took 4 others for one: all four outlines were wrong too.
 */
object Fingers {
    private const val W = 116; private const val H = 163            // the card is 100 of it wide, and has 8% around it, as in the picture the PC gets
    private const val CELL = 4; private const val DEEP = 6          // spots along that edge: 4 along it, 6 deep, 1 from the rim

    fun over(fr: CameraFrame, q: Quad) = over(fr.flatten(q, W, H, -0.08f, -0.08f, 1.08f, 1.08f, color = true))

    /** From the card laid flat with 8% around it, 116 x 163 pixels (ARGB). */
    internal fun over(px: IntArray): Boolean {
        val red = ArrayList<Float>(); val light = ArrayList<Float>()
        fun spot(x0: Int, y0: Int, w: Int, h: Int) {
            var r = 0; var g = 0; var b = 0
            for (y in y0 until y0 + h) for (x in x0 until x0 + w) { val p = px[y * W + x]; r += p shr 16 and 255; g += p shr 8 and 255; b += p and 255 }
            val n = (w * h).toFloat()
            red += ln((r / n + 4) / (g / n + 4)); light += (r + 2 * g + b) / (4 * n) + 4
        }
        for (x in 6..W - 6 - CELL step CELL) { spot(x, 1, CELL, DEEP); spot(x, H - 1 - DEEP, CELL, DEEP) }
        for (y in 6..H - 6 - CELL step CELL) { spot(1, y, DEEP - 1, CELL); spot(W - DEEP, y, DEEP - 1, CELL) }
        val usual = red.sorted()[red.size / 2]; val lit = light.sorted()[light.size / 2]
        return red.indices.count { val d = red[it] - usual; d > 0.3f || d > 0.12f && light[it] < 0.9f * lit } >= 3
    }
}
