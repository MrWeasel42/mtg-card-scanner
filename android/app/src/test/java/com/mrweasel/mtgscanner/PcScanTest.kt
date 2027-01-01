package com.mrweasel.mtgscanner

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.InputStream
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** "On my PC": the scan screen against a stand-in for the Windows app (same requests and answers, over a real connection). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h914dp-420dpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PcScanTest {
    /** The Windows app's phone link. old: from before it knew "same=hold" and took pictures while still reading. */
    private class FakePc(val old: Boolean = false, val keeps: Boolean = false) {
        @Volatile private var out = 0
        @Volatile var reading = 0L; private val line = java.util.concurrent.locks.ReentrantLock(true); val names = CopyOnWriteArrayList<String>()
        val log = CopyOnWriteArrayList<String>(); val pictures = CopyOnWriteArrayList<ByteArray>(); val list = CopyOnWriteArrayList<String>()
        @Volatile var active = false; @Volatile var next = "Sol Ring"; private var last = ""
        private val server = ServerSocket(0)
        val host = "127.0.0.1:${server.localPort}"
        init { thread(isDaemon = true) { while (!server.isClosed) try { val c = server.accept(); thread(isDaemon = true) { try { c.use { serve(it.getInputStream(), it.getOutputStream()) } } catch (_: Exception) { } } } catch (_: Exception) { } } }
        fun close() = server.close()
        private fun line(i: InputStream): String { val b = StringBuilder(); while (true) { val c = i.read(); if (c < 0 || c == 10) break; if (c != 13) b.append(c.toChar()) }; return b.toString() }
        private fun serve(i: InputStream, o: java.io.OutputStream) {
            val (method, target) = line(i).split(" "); var n = 0
            while (true) { val l = line(i); if (l.isEmpty()) break; if (l.startsWith("Content-Length:", true)) n = l.substringAfter(":").trim().toInt() }
            val body = ByteArray(n); var got = 0; while (got < n) got += i.read(body, got, n - got)
            val path = target.substringBefore('?'); val q = target.substringAfter('?', "")
            if (path != "/api/status") log += "$method $target"
            val answer = when (path) {
                "/api/hello" -> if (old) """{"pc":"ERIC-PC"}""" else """{"pc":"ERIC-PC","features":["scan","scan-queue"${if (keeps) ",\"left-out\"" else ""}]}"""
                "/api/session/stop" -> { active = false; """{"ok":true}""" }
                "/api/undo" -> { list.removeAt(list.size - 1); last = ""; """{"ok":true}""" }
                "/api/scan" -> {
                    pictures += body; val next = names.removeFirstOrNull() ?: next
                    line.lock(); Thread.sleep(reading)
                    val same = next == last; last = next
                    if (same && !old && "same=hold" in q) """{"ok":false,"held":true,"leftOut":${++out},"name":"$next","setCode":"CMR","number":"472","count":${list.size}}"""
                    else { list += next; """{"ok":true,"scan":"${list.size}","name":"$next","setCode":"CMR","number":"472","finish":"Non-foil","pinned":true,"price":1.25,"sameAsLast":$same,"count":${list.size},"bin":1}""" }.also { line.unlock() }
                }
                else -> { if (path == "/api/session/start") active = true; """{"ok":true,"active":$active,"leftOut":$out,"count":${list.size},"session":"Phone scan"}""" }
            }.toByteArray()
            o.write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${answer.size}\r\nConnection: close\r\n\r\n".toByteArray()); o.write(answer); o.flush()
        }
    }

    private var pc = FakePc()
    @After fun done() = pc.close()
    private val w = 400; private val h = 600
    private val card = Quad(floatArrayOf(60f, 340f, 340f, 60f), floatArrayOf(100f, 100f, 491f, 491f))
    /** A camera picture with a card in it, a different one for each number. light: the same card in another light. */
    private fun cam(card: Int, light: Int = 0): CameraFrame {
        val r = java.util.Random(card.toLong()); val spots = List(14) { Triple(60 + r.nextInt(280), 130 + r.nextInt(210), 12 + r.nextInt(30)) to r.nextInt(200) }
        val y = ByteArray(w * h) { (76 + light).toByte() }
        for ((p, c) in spots) for (j in -p.third..p.third) for (i in -p.third..p.third) { val a = p.first + i; val b = p.second + j; if (a in 0 until w && b in 0 until h) y[b * w + a] = (c + light).toByte() }
        return CameraFrame(y, w, 1, ByteArray(w * h / 4) { 85 }, ByteArray(w * h / 4) { 255.toByte() }, w / 2, 1, 0, 0, w, h, 0)
    }
    private val ring = 1; private val armix = 2
    private val match = CardMatcher.Match("108", "Armix, Filigree Thrasher", "CMR", "108", mapOf("nonfoil" to 1.25), listOf("nonfoil", "foil"), true)
    private var clock = 1000L

    private fun open(options: String = """{"to":"pc"}""", at: String = pc.host): ScanActivity {
        val app = RuntimeEnvironment.getApplication()
        app.getSharedPreferences("scanner", Context.MODE_PRIVATE).edit().putString("host", at).commit()
        return Robolectric.buildActivity(ScanActivity::class.java, Intent(app, ScanActivity::class.java).putExtra(ScanActivity.OPTIONS, options)).setup().get()
    }
    private fun until(what: String, ok: () -> Boolean) {
        val end = System.currentTimeMillis() + 15_000
        while (!ok()) { if (System.currentTimeMillis() > end) throw AssertionError("never: $what; the PC saw ${pc.log}"); shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(100)); Thread.sleep(10) }
    }
    /** The camera sees this card (null: none) for so many pictures, ten a second. */
    private fun ScanActivity.see(card: Int?, times: Int = 1, light: Int = 0) {
        shadowOf(Looper.getMainLooper()).idle()
        repeat(times) { clock += 100; forPc(cam(card ?: 0, light), if (card == null) null else this@PcScanTest.card, clock) }
        shadowOf(Looper.getMainLooper()).idle()
    }
    private fun texts(v: View): List<TextView> = if (v is ViewGroup) (0 until v.childCount).flatMap { texts(v.getChildAt(it)) } else listOfNotNull(v as? TextView)
    private fun ScanActivity.all() = texts(findViewById(android.R.id.content))
    private fun ScanActivity.says(t: String) = all().any { t in it.text }
    private fun ScanActivity.press(t: String) { all().first { it.text.toString() == t }.performClick() }
    private fun ScanActivity.shoot(name: String) {
        val v = findViewById<View>(android.R.id.content).rootView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b))
        File("build/scan-screen").apply { mkdirs() }.resolve("$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun eachCardGoesToThePcOnceUntilAnotherCopyIsAskedFor() {
        val a = open("""{"to":"pc","finish":"foil","condition":"Lightly Played"}""")
        until("connected") { a.says("ERIC-PC") }
        a.see(ring, 30); until("listed") { a.says("✓ Sol Ring") }
        assertTrue("says it's sent", a.says("✓ Picture 1 sent"))
        assertTrue(pc.log.toString(), pc.log.any { it.startsWith("POST /api/scan?same=hold&id=") && it.endsWith("&finish=foil&condition=LP") })
        val b = BitmapFactory.decodeByteArray(pc.pictures[0], 0, pc.pictures[0].size)
        val px = b.getPixel(4, 4); assertTrue("red, not gray", (px shr 16 and 0xFF) > 200 && (px and 0xFF) < 60)
        a.shoot("pc-card")
        a.see(null, 5); a.see(ring, 30, light = 20)                    // the same card again, in another light
        assertTrue(a.says("again?")); assertEquals(1, pc.pictures.size); a.shoot("pc-again")
        a.press("+ Another copy"); assertEquals("a new picture first", 1, pc.pictures.size)
        a.see(ring, 30, light = 10); until("second copy") { pc.list.size == 2 }
        assertTrue(pc.log.last { "scan" in it }.contains("same=add")); assertEquals("one tap, one copy", 2, pc.pictures.size)
        assertTrue("each copy has its own picture", !pc.pictures[0].contentEquals(pc.pictures[1]))
        a.press("+ Another copy"); a.see(null, 45); assertTrue(a.says("No card edges in view")); a.see(ring, 10); assertEquals(2, pc.pictures.size)
        pc.next = "Armix"; a.see(armix, 10); until("next card") { a.says("✓ Armix") }       // straight on top, never an empty table
        a.press("Undo"); until("undone") { pc.list.size == 2 && a.says("Removed") }
        a.see(armix, 10); assertEquals("not straight back", 3, pc.pictures.size)
        a.press("Done"); until("closed") { a.isFinishing }
        assertEquals("POST /api/session/stop", pc.log.last())
    }

    @Test fun theNextCardDoesntWaitForThePcToRead() {
        pc.reading = 1500; pc.names += listOf("One", "Two", "Three")
        val a = open(); until("connected") { a.says("ERIC-PC") }
        for (k in 1..3) { a.see(k, 6); until("picture $k sent") { a.says("✓ Picture $k sent") } }
        assertTrue("the PC is still reading: ${pc.list}", pc.list.size < 3); assertEquals(3, pc.pictures.size); a.shoot("pc-behind")
        until("all read") { a.says("✓ Three") }
        assertEquals(listOf("One", "Two", "Three"), pc.list.toList())
    }

    @Test fun olderPcAppsGetThemOneByOneAndNoRepeats() {
        pc.close(); pc = FakePc(old = true); pc.reading = 300
        val a = open(); until("connected") { a.says("ERIC-PC") }
        a.see(1, 6); a.see(2, 8); until("taken back") { a.says("Sol Ring again?") }          // two pictures, but the PC says it's one card
        assertEquals(1, pc.list.size); a.see(1, 20); a.see(null, 3); a.see(2, 20)
        assertEquals("the phone remembers both looks", 2, pc.pictures.size)
    }

    @Test fun switchBetweenPhoneAndPcWhileScanning() {
        val a = open("""{"to":"phone"}"""); repeat(3) { a.onRead(match, card) }; assertTrue(a.says("1 card"))
        a.press("PC"); until("connected") { a.says("ERIC-PC") }
        a.see(ring, 6); until("listed") { a.says("✓ Sol Ring") }
        a.press("Phone"); assertTrue(a.says("1 card ·")); a.see(armix, 10); assertEquals(1, pc.pictures.size); a.shoot("phone-or-pc")
        a.press("Done")
        val back = shadowOf(a).resultIntent
        assertEquals(1, org.json.JSONArray(back.getStringExtra(ScanActivity.RESULT)).length())
        assertEquals("phone", org.json.JSONObject(back.getStringExtra(ScanActivity.OPTIONS)!!).getString("to"))
    }

    @Test fun findsThePcAgainWhenItsAddressChanged() {
        val answering = java.net.DatagramSocket(8771)
        thread(isDaemon = true) { try { while (true) {
            val p = java.net.DatagramPacket(ByteArray(64), 64); answering.receive(p)
            val b = "MTGSCAN ${pc.host.substringAfter(':')} ERIC-PC".toByteArray(); answering.send(java.net.DatagramPacket(b, b.size, p.socketAddress))
        } } catch (_: Exception) { } }
        PcLink.testAddress = java.net.InetAddress.getByName("127.0.0.1")
        try {
            val gone = ServerSocket(0).use { it.localPort }                  // nobody answers there any more
            val a = open(at = "127.0.0.1:$gone"); until("found again") { a.says("ERIC-PC") }
            assertEquals("", PcLink(a).typed)
        } finally { PcLink.testAddress = null; answering.close() }
    }

    @Test fun theAccountKnowsWhereThePcIs() {
        val gone = ServerSocket(0).use { it.localPort }
        PcLink(RuntimeEnvironment.getApplication()).known = "127.0.0.1:$gone,${pc.host}"
        val a = open(at = "127.0.0.1:$gone"); until("found through the account") { a.says("ERIC-PC") }
        assertEquals("", PcLink(a).typed)                                   // the old typed address is dropped
    }

    @Test fun nothingIsTakenWhileThePcIsMissing() {
        pc.close(); val a = open(); a.see(ring, 10)
        until("says so") { a.says("Can't reach the PC") }
        a.shoot("pc-missing"); assertEquals(0, pc.pictures.size)
    }

    @Test fun thePcDecidesWhetherItIsTheSameCard() {
        pc.close(); pc = FakePc(keeps = true); pc.names += listOf("Plains A", "Plains B", "Plains B", "Plains B")
        val a = open(); until("connected") { a.says("ERIC-PC") }
        a.see(ring, 6); until("listed") { a.says("✓ Plains A") }
        a.see(null, 3); a.see(ring, 6, light = 20); assertTrue(a.says("Same card again?"))        // it looks the same, but it's another one
        until("added") { a.says("Another one, added: Plains B") }; assertEquals(2, pc.list.size)
        a.see(null, 3); a.see(ring, 6); until("left out, and the phone says so") { a.says("1 not added") }
        assertTrue(a.says("Plains B again?")); assertEquals(2, pc.list.size); a.shoot("pc-not-added")
        a.see(ring, 20); assertEquals("one picture each time", 3, pc.pictures.size)
        a.press("+ Another copy"); a.see(ring, 10); until("counted") { pc.list.size == 3 }
        assertTrue(pc.log.last { "scan" in it }.contains("same=add"))
    }
}
