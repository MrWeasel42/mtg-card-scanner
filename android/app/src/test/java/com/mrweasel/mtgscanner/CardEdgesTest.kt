package com.mrweasel.mtgscanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

class CardEdgesTest {
    private val w = 1080; private val h = 1920

    /** A plain card (sleeve, black border, light frame) on a table, as the sensor sees it: on its side. */
    private fun shot(deg: Double, cw: Float, table: Int, card: Boolean = true): Pair<CameraFrame, Quad> {
        val ch = cw * 88 / 63; val c = cos(Math.toRadians(deg)).toFloat(); val s = sin(Math.toRadians(deg)).toFloat(); val rnd = Random(1)
        val y = ByteArray(w * h); val uv = ByteArray(w * h / 4) { 128.toByte() }
        for (sy in 0 until w) for (sx in 0 until h) {                  // sensor: h wide, w tall, turned 90 degrees
            val dx = (w - 1 - sy) - w / 2f; val dy = sx - h / 2f
            val a = abs(dx * c + dy * s) / cw; val b = abs(-dx * s + dy * c) / ch
            val v = if (!card || a > 0.5f || b > 0.5f) table else if (a > 0.47f || b > 0.48f) 170 else if (a > 0.44f || b > 0.45f) 25 else 120
            y[sy * h + sx] = (v + rnd.nextInt(-6, 7)).coerceIn(0, 255).toByte()
        }
        fun corner(px: Float, py: Float) = (w / 2f + px * cw * c - py * ch * s) to (h / 2f + px * cw * s + py * ch * c)
        val p = listOf(corner(-.5f, -.5f), corner(.5f, -.5f), corner(.5f, .5f), corner(-.5f, .5f))
        return CameraFrame(y, h, 1, uv, uv, h / 2, 1, 0, 0, h, w, 90) to Quad(FloatArray(4) { p[it].first }, FloatArray(4) { p[it].second })
    }

    @Test fun findsTheSleevesEdges() {
        for (deg in listOf(0.0, 27.0, -20.0)) for (table in listOf(215, 60)) {
            val (f, truth) = shot(deg, 640f, table)
            val pic = f.small(CardEdges.LONG); val got = CardEdges.find(pic)
            assertNotNull("tilt $deg, table $table", got)
            val off = pic.full(got!!.quad).farthest(truth)
            assertTrue("tilt $deg, table $table: off by $off px", off < 12)
        }
    }

    /** A card low on the left of a white mat, whose top and right edges make a card shape with the card's own left and bottom edges. */
    @Test fun aMatIsNotTheCard() {
        val fw = 1080; val fh = 1512; val rnd = Random(2); val y = ByteArray(fw * fh); val uv = ByteArray(fw * fh / 4) { 128.toByte() }
        for (j in 0 until fh) for (i in 0 until fw) {
            val card = i in 120..760 && j in 560..1454
            val v = if (card) { if (i in 150..730 && j in 590..1380) 130 else 25 } else if (i > 1010 || j < 120) 90 else if (i > 996 || j < 134) 235 else 200
            y[j * fw + i] = (v + rnd.nextInt(-6, 7)).coerceIn(0, 255).toByte()
        }
        val pic = CameraFrame(y, fw, 1, uv, uv, fw / 2, 1, 0, 0, fw, fh, 0).small(CardEdges.LONG)
        val got = pic.full(CardEdges.find(pic)!!.quad)
        assertTrue("off by", got.farthest(Quad(floatArrayOf(120f, 760f, 760f, 120f), floatArrayOf(560f, 560f, 1454f, 1454f))) < 14)
    }

    @Test fun seesFingersAcrossTheEdge() {
        fun flat(skin: Int?, warm: Boolean = false, table: Int = 0xFFB4AFAA.toInt()) = Fingers.over(IntArray(116 * 163) {
            val x = it % 116; val y = it / 116
            if (skin != null && x > 80 && y > 120) skin else if (x in 8..107 && y in 11..151) 0xFFB02010.toInt() else if (warm && x < 60) 0xFFF0D8B8.toInt() else table })
        assertTrue(!flat(null)); assertTrue("warm light on part of the table", !flat(null, warm = true)); assertTrue("a red mat", !flat(null, table = 0xFFA03028.toInt()))
        assertTrue(flat(0xFFA06850.toInt())); assertTrue("so blurred that the table shows through", flat(0xFFA58A80.toInt()))
        assertTrue("on a black mat", flat(0xFFA06850.toInt(), table = 0xFF202020.toInt()))
    }

    @Test fun nothingOnAnEmptyTable() = assertNull(shot(0.0, 640f, 200, card = false).first.let { CardEdges.find(it.small(CardEdges.LONG)) })

    @Test fun laysTheCardFlat() {
        val (f, q) = shot(27.0, 640f, 215)
        val px = f.flatten(q, 126, 176)
        fun at(x: Int, y: Int) = px[y * 126 + x] and 0xFF
        assertTrue(abs(at(63, 88) - 120) < 10); assertTrue(abs(at(6, 88) - 25) < 10); assertTrue(abs(at(2, 88) - 170) < 10)
    }

    @Test fun theColorPictureHasTheRightColors() {
        val y = ByteArray(16 * 16) { 76 }; val u = ByteArray(64) { 85 }; val v = ByteArray(64) { 255.toByte() }        // pure red
        val px = CameraFrame(y, 16, 1, u, v, 8, 1, 0, 0, 16, 16, 90).copy().flatten(Quad(floatArrayOf(2f, 12f, 12f, 2f), floatArrayOf(2f, 2f, 12f, 12f)), 4, 4, color = true)[5]
        assertTrue((px shr 16 and 0xFF) > 245 && (px shr 8 and 0xFF) < 12 && (px and 0xFF) < 12)
    }

    @Test fun trackerIgnoresOneBadPictureAndLetsGoWhenTheCardLeaves() {
        fun box(x: Float) = Quad(floatArrayOf(x, x + 63, x + 63, x), floatArrayOf(0f, 0f, 88f, 88f))
        val t = CardTracker(); t.update(box(0f))
        assertEquals(0f, t.update(box(50f))!!.x[0], 0.01f)
        assertEquals(50f, t.update(box(50f))!!.x[0], 0.01f)
        repeat(4) { assertNotNull(t.update(null)) }
        assertNull(t.update(null))
    }
}
