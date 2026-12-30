package com.mrweasel.mtgscanner

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** The scan screen without a camera: reads are handed to it, as the text reader would. Saves pictures of it in build/scan-screen. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h914dp-420dpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ScanScreenTest {
    private val armix = CardMatcher.Match("108", "Armix, Filigree Thrasher", "CMR", "108", mapOf("nonfoil" to 0.30, "foil" to 0.28), listOf("nonfoil", "foil"), true)
    private val ring = armix.copy(id = "ring", name = "Sol Ring", number = "472")
    private val here = Quad(floatArrayOf(.04f, .57f, .94f, .36f), floatArrayOf(.36f, .25f, .60f, .73f))
    private fun open(options: String = "{}") = Robolectric.buildActivity(ScanActivity::class.java,
        Intent(RuntimeEnvironment.getApplication(), ScanActivity::class.java).putExtra(ScanActivity.OPTIONS, options)).setup().get()
    private val frame = CameraFrame(ByteArray(16), 4, 1, ByteArray(4), ByteArray(4), 2, 1, 0, 0, 4, 4, 0)
    private fun ScanActivity.see(m: CardMatcher.Match?, times: Int = 1) = repeat(times) { onRead(m, if (m == null) null else here, ScanActivity.Shot(frame, null)) }
    private fun texts(v: View): List<TextView> = if (v is ViewGroup) (0 until v.childCount).flatMap { texts(v.getChildAt(it)) } else listOfNotNull(v as? TextView)
    private fun ScanActivity.all() = texts(findViewById(android.R.id.content))
    private fun ScanActivity.press(t: String) { all().first { it.text.toString() == t }.performClick() }
    private fun ScanActivity.count() = all().first { "card" in it.text && "·" in it.text }.text.toString()
    private fun ScanActivity.shoot(name: String) {
        val v = findViewById<View>(android.R.id.content).rootView
        val (w, h) = v.width to v.height // changed labels get their new width, as they would on the next frame
        v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)); v.layout(0, 0, w, h)
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b))
        File("build/scan-screen").apply { mkdirs() }.resolve("$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theSameCardIsNeverCountedTwiceByItself() {
        val a = open()
        a.see(armix, 10); assertEquals("1 card · \$0.30", a.count())
        a.see(null, 5); a.see(armix, 10)                                      // away and back
        assertEquals("1 card · \$0.30", a.count())
        assertTrue(a.all().any { "again?" in it.text }); a.shoot("same-card-again")
        a.press("+ Another copy"); assertEquals("2 cards · \$0.60", a.count())
        a.see(armix, 10); assertEquals("2 cards · \$0.60", a.count())
        a.see(ring, 6); assertEquals("3 cards · \$0.90", a.count())
        a.see(armix, 6); assertEquals("4 cards · \$1.20", a.count())      // not back to back: a new card
    }

    @Test fun undoDoesntTakeTheCardStraightBack() {
        val a = open(); a.see(armix, 3); a.press("Undo"); a.see(armix, 10)
        assertEquals("0 cards · \$0.00", a.count())
    }

    @Test fun settingsStayOnTheScreenAndCountForTheNextCard() {
        val a = open("""{"condition":"Lightly Played","langs":[["en","English"],["ja","Japanese"]]}""")
        assertTrue(a.all().any { it.text.startsWith("LP") }); assertTrue(a.all().any { it.text.startsWith("English") })
        a.see(armix, 3); a.press("Prefer foil"); a.see(ring, 6)
        a.shoot("settings")
        a.press("✓ Show total"); assertNull(a.all().firstOrNull { "$0.58" in it.text })
        a.press("Done")
        val back = org.robolectric.Shadows.shadowOf(a).resultIntent
        val cards = org.json.JSONArray(back.getStringExtra(ScanActivity.RESULT))
        assertEquals(listOf("nonfoil", "foil"), (0..1).map { cards.getJSONObject(it).getString("finish") })
        assertEquals("Lightly Played", cards.getJSONObject(0).getString("condition"))
        assertEquals(false, org.json.JSONObject(back.getStringExtra(ScanActivity.OPTIONS)!!).getBoolean("showValue"))
    }
}
