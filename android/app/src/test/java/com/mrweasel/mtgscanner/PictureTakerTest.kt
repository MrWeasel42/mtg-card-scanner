package com.mrweasel.mtgscanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** When a picture is taken for the PC, without the phone reading the card. */
class PictureTakerTest {
    private val at = Quad(floatArrayOf(0f, 191f, 191f, 0f), floatArrayOf(0f, 0f, 267f, 267f))
    /** A made-up card: gray blocks. gain: another light; turned: lying the other way up. */
    private fun card(seed: Int, gain: Float = 1f, turned: Boolean = false): CardLook {
        val r = java.util.Random(seed.toLong()); val px = IntArray(192 * 268) { 90 }
        repeat(14) { val x = r.nextInt(170); val y = r.nextInt(130); val s = 15 + r.nextInt(40); val c = r.nextInt(220)
            for (j in y until minOf(268, y + s)) for (i in x until minOf(192, x + s)) px[j * 192 + i] = c }
        val lit = IntArray(px.size) { ((if (turned) px[px.size - 1 - it] else px[it]) * gain).toInt() }
        return CardLook.of(lit)
    }
    private val t = PictureTaker(); private var now = 0L
    private fun see(c: CardLook?, times: Int, sharp: Float = 5f) = (1..times).map { now += 100; t.see(if (c == null) null else at, c, sharp, now) }.filter { it != PictureTaker.Do.KEEP && it != PictureTaker.Do.MOVING && it != PictureTaker.Do.NOTHING }
    private val take = listOf(PictureTaker.Do.TAKE); private val none = emptyList<PictureTaker.Do>()

    @Test fun tellsCardsApart() {
        val a = card(1)
        assertTrue(a.same(card(1, 0.7f))); assertTrue(a.same(card(1, turned = true)))
        for (k in 2..40) assertTrue("card $k: ${a.like(card(k))}", !a.same(card(k)))
    }

    @Test fun onePictureForEachCard() {
        assertEquals(take, see(card(1), 50)); assertEquals("straight on top", take, see(card(2), 50))
        see(null, 3); assertEquals("not back to back", take, see(card(1), 50))
        see(null, 3); assertEquals(listOf(PictureTaker.Do.SAME_AGAIN), see(card(1, 0.8f, turned = true), 50))
    }

    @Test fun aCardThatMovesIsNotTaken() {
        repeat(10) { k -> now += 100; val q = at.map { x, y -> x + k * 20 to y }; assertTrue(t.see(q, card(1), 5f, now) != PictureTaker.Do.TAKE) }
    }

    @Test fun halfACardOnItsSideGivesTheWholeCardTime() {
        val side = Quad(floatArrayOf(0f, 0f, 267f, 267f), floatArrayOf(191f, 0f, 0f, 191f))
        fun lying(c: CardLook, times: Int) = (1..times).count { now += 100; t.see(side, c, 5f, now) == PictureTaker.Do.TAKE }
        assertEquals("the whole card comes into view", 0, lying(card(1), 10)); assertEquals(take, see(card(2), 10))
        see(null, 3); assertEquals("a card really lying on its side", 1, lying(card(3), 20))
        see(null, 3); assertEquals("and the next one like it doesn't wait", 1, lying(card(4), 6))
    }

    @Test fun waitsForTheCameraToFocus() {
        val c = card(1); var k = 0
        for (s in listOf(1f, 1.5f, 2.2f, 3f, 4f)) { k++; now += 100; assertTrue("$k", t.see(at, c, s, now) != PictureTaker.Do.TAKE) }
        assertEquals(take, see(c, 5, 4f))
    }

    @Test fun anotherCopyWaitsForTheNextOneToBeLaidDown() {
        see(card(1), 10); t.ask(now)
        assertEquals(none, see(card(1), 10)); see(null, 2)
        assertEquals(listOf(PictureTaker.Do.TAKE_COPY), see(card(1), 30))
        t.ask(now); assertEquals("nothing was swapped: takes it after a moment", listOf(PictureTaker.Do.TAKE_COPY), see(card(1), 60))
        t.ask(now); assertEquals(listOf(PictureTaker.Do.NO_EDGES), see(null, 60))
    }

    @Test fun takenBackOrNotReadable() {
        see(card(1), 10); t.forget(t.last!!); assertEquals("still lying there", none, see(card(1), 30))
        see(null, 3); assertEquals(take, see(card(1), 30))
    }

    @Test fun whatThePcCallsTheSameCardIsRemembered() {
        see(card(1), 10); assertEquals(take, see(card(2), 10)); t.repeat(t.last!!)
        see(null, 3); assertEquals(listOf(PictureTaker.Do.SAME_AGAIN), see(card(1), 10)); see(null, 3); assertEquals(listOf(PictureTaker.Do.SAME_AGAIN), see(card(2), 10))
    }

    private fun touched(c: CardLook, times: Int) = (1..times).map { now += 100; t.see(at, c, 5f, now, fingers = true) }
    private val waits = listOf(PictureTaker.Do.FINGERS)

    @Test fun waitsForTheFingersToLeave() {
        val w = touched(card(1), 40); assertEquals("says so once", waits, w.filter { it != PictureTaker.Do.MOVING })      // and nothing is kept of it
        assertEquals("then takes a clean one", take, see(card(1), 10))
        assertEquals("taking the card away is no news", emptyList<PictureTaker.Do>(), touched(card(1), 40).filter { it != PictureTaker.Do.MOVING })
    }

    @Test fun aTapTakesItWithTheFingersOn() {
        touched(card(1), 10); t.ask(now)
        assertEquals(take, touched(card(1), 10).filter { it != PictureTaker.Do.KEEP && it != PictureTaker.Do.MOVING && it != PictureTaker.Do.NOTHING })
    }

    @Test fun aTableThatLooksLikeSkinOnlyCostsTime() {
        fun wait(seed: Int): Int { see(null, 3); return touched(card(seed), 100).indexOf(PictureTaker.Do.TAKE) }
        assertTrue(wait(1) in 58..70); wait(2); assertTrue("it knows by now", wait(3) in 8..18)
        see(null, 3); assertEquals(take, see(card(4), 10)); assertTrue("until it sees a clean one", wait(5) in 58..70)
    }

    private val again = listOf(PictureTaker.Do.SAME_AGAIN)
    @Test fun anotherCopyLaidRightOnTopIsNeverMissedQuietly() {
        fun next() = see(card(1), 10)
        assertEquals(take, next()); assertEquals("just lying there", none, see(card(1, 0.8f), 30))
        see(card(7), 1); assertEquals("a hand and the same land again", again, next()); assertEquals("says so once", none, see(card(1), 30))
        see(card(8), 2); assertEquals("and a third one", again, next())
        t.ask(now); assertEquals("counted after all, right away", listOf(PictureTaker.Do.TAKE_COPY), see(card(1), 4))
        assertEquals(none, see(card(1), 30)); assertEquals(take, see(card(2), 10))
    }
}
