package com.mrweasel.mtgscanner

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayOutputStream

/** The small print can't be read: the printing is settled by what the card looks like. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PrintingLookTest {
    /** A made-up card: its art, and its frame's text (set symbol, bottom line). */
    private fun card(art: Int, frame: Int, w: Int = 146, h: Int = 204): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); val c = Canvas(b); c.drawColor(Color.BLACK); c.scale(w / 146f, h / 204f)
        val p = Paint().apply { color = 0xFFB0A080.toInt() }; c.drawRect(7f, 7f, 139f, 192f, p)
        val r = java.util.Random(art.toLong())
        repeat(14) { p.color = Color.rgb(r.nextInt(220), r.nextInt(220), r.nextInt(220)); val x = 12f + r.nextInt(95); val y = 24f + r.nextInt(65); c.drawRect(x, y, x + 8 + r.nextInt(24), y + 8 + r.nextInt(18), p) }
        val f = java.util.Random(frame.toLong()); p.color = 0xFF202020.toInt()
        repeat(16) { val x = 12f + f.nextInt(100); val y = 112f + f.nextInt(72); c.drawRect(x, y, x + 5 + f.nextInt(16), y + 3 + f.nextInt(5), p) }
        return b
    }
    private fun look(b: Bitmap): PrintingLook { val px = IntArray(b.width * b.height); b.getPixels(px, 0, b.width, 0, 0, b.width, b.height); return PrintingLook.of(px, b.width, b.height) }
    private fun jpeg(b: Bitmap) = ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()
    private val app: Context = RuntimeEnvironment.getApplication()
    private val was = CardMatcher.pictures
    @After fun done() { CardMatcher.pictures = was; CardMatcher.reset(); Catalog.reset() }

    private fun catalog() {
        CardMatcher.reset(); Catalog.reset()
        val f = app.filesDir.resolve("catalog.sqlite"); f.delete()
        SQLiteDatabase.openOrCreateDatabase(f, null).use { d ->
            d.execSQL("CREATE TABLE cards (id, name, set_code, collector_number, price_usd, price_usd_foil, price_usd_etched, finishes, promo_types, image_url, lang, layout, released_at)")
            d.execSQL("CREATE TABLE pad (x)"); d.execSQL("INSERT INTO pad VALUES (zeroblob(1200000))")
            for ((id, set, year) in listOf(Triple("a-1", "m10", "2009"), Triple("b-2", "5ed", "1997"), Triple("c-3", "sta", "2021")))
                d.execSQL("INSERT INTO cards VALUES ('$id', 'Lightning Bolt', '$set', '${id.last()}0', '1.0', NULL, NULL, 'nonfoil', '', 'https://img/normal/$id.jpg', 'en', 'normal', '$year')")
        }
        CardMatcher.pictures = { url -> assertTrue(url, "/small/" in url); jpeg(when { "a-1" in url -> card(1, 1); "b-2" in url -> card(1, 2); else -> card(2, 3) }) }
    }

    @Test fun theCameraSettlesThePrinting() {
        catalog(); val m = CardMatcher.get(app)
        val first = m.match(listOf("Lightning Bolt R"))!!
        assertEquals("STA", first.set); assertFalse("only a guess", first.sure)              // the newest one
        val c = m.closer(first, look(card(1, 2, 288, 402)))
        assertEquals("5ED", c.set); assertTrue(c.sure)
        CardMatcher.pictures = { throw java.io.IOException("offline") }
        assertEquals("kept from before", "M10", m.closer(first, look(card(1, 1, 288, 402))).set)
    }

    @Test fun aCardThatLooksLikeNoneOfThemStaysUnsure() {
        catalog(); val m = CardMatcher.get(app); val first = m.match(listOf("Lightning Bolt"))!!; assertEquals("STA", first.set)
        assertEquals(first, m.closer(first, look(card(9, 9, 288, 402))))
    }

    @Test fun withoutPicturesNothingChanges() {
        catalog(); CardMatcher.pictures = { throw java.io.IOException("offline") }
        app.cacheDir.resolve("printings").deleteRecursively()
        val m = CardMatcher.get(app); val first = m.match(listOf("Lightning Bolt"))!!; assertEquals("STA", first.set)
        assertEquals(first, m.closer(first, look(card(1, 2, 288, 402))))
    }
}
