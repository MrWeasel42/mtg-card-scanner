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
    /** The Windows app's phone link. old: from before it knew "same=hold". */
    private class FakePc(val old: Boolean = false) {
        val log = CopyOnWriteArrayList<String>(); val pictures = CopyOnWriteArrayList<ByteArray>(); val list = CopyOnWriteArrayList<String>()
        @Volatile var active = false; @Volatile var next = "Sol Ring"; private var last = ""
        private val server = ServerSocket(0)
        val host = "127.0.0.1:${server.localPort}"
        init { thread(isDaemon = true) { while (!server.isClosed) try { server.accept().use { serve(it.getInputStream(), it.getOutputStream()) } } catch (_: Exception) { } } }
        fun close() = server.close()
        private fun line(i: InputStream): String { val b = StringBuilder(); while (true) { val c = i.read(); if (c < 0 || c == 10) break; if (c != 13) b.append(c.toChar()) }; return b.toString() }
        private fun serve(i: InputStream, o: java.io.OutputStream) {
            val (method, target) = line(i).split(" "); var n = 0
            while (true) { val l = line(i); if (l.isEmpty()) break; if (l.startsWith("Content-Length:", true)) n = l.substringAfter(":").trim().toInt() }
            val body = ByteArray(n); var got = 0; while (got < n) got += i.read(body, got, n - got)
            val path = target.substringBefore('?'); val q = target.substringAfter('?', "")
            if (path != "/api/status") log += "$method $target"
            val answer = when (path) {
                "/api/hello" -> """{"pc":"ERIC-PC"}"""
                "/api/session/stop" -> { active = false; """{"ok":true}""" }
                "/api/undo" -> { list.removeAt(list.size - 1); last = ""; """{"ok":true}""" }
                "/api/scan" -> {
                    pictures += body; val same = next == last; last = next
                    if (same && !old && "same=hold" in q) """{"ok":false,"held":true,"name":"$next","setCode":"CMR","number":"472","count":${list.size}}"""
                    else { list += next; """{"ok":true,"scan":"${list.size}","name":"$next","setCode":"CMR","number":"472","finish":"Non-foil","pinned":true,"price":1.25,"sameAsLast":$same,"count":${list.size},"bin":1}""" }
                }
                else -> { if (path == "/api/session/start") active = true; """{"ok":true,"active":$active,"count":${list.size},"session":"Phone scan"}""" }
            }.toByteArray()
            o.write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${answer.size}\r\nConnection: close\r\n\r\n".toByteArray()); o.write(answer); o.flush()
        }
    }

    private var pc = FakePc()
    @After fun done() = pc.close()
    private val ring = CardMatcher.Match("ring", "Sol Ring", "CMR", "472", mapOf("nonfoil" to 1.25), listOf("nonfoil", "foil"), true)
    private val armix = ring.copy(id = "108", name = "Armix, Filigree Thrasher", number = "108")
    private val here = Quad(floatArrayOf(.1f, .9f, .9f, .1f), floatArrayOf(.2f, .2f, .8f, .8f))
    private val w = 400; private val h = 600
    private val frame = CameraFrame(ByteArray(w * h) { 76 }, w, 1, ByteArray(w * h / 4) { 85 }, ByteArray(w * h / 4) { 255.toByte() }, w / 2, 1, 0, 0, w, h, 0)
    private val other = CameraFrame(ByteArray(w * h) { 120 }, w, 1, ByteArray(w * h / 4) { 85 }, ByteArray(w * h / 4) { 200.toByte() }, w / 2, 1, 0, 0, w, h, 0)     // the next copy
    private val card = Quad(floatArrayOf(60f, 340f, 340f, 60f), floatArrayOf(100f, 100f, 491f, 491f))

    private fun open(options: String = """{"to":"pc"}""", at: String = pc.host): ScanActivity {
        val app = RuntimeEnvironment.getApplication()
        app.getSharedPreferences("scanner", Context.MODE_PRIVATE).edit().putString("host", at).commit()
        return Robolectric.buildActivity(ScanActivity::class.java, Intent(app, ScanActivity::class.java).putExtra(ScanActivity.OPTIONS, options)).setup().get()
    }
    private fun until(what: String, ok: () -> Boolean) {
        val end = System.currentTimeMillis() + 15_000
        while (!ok()) { if (System.currentTimeMillis() > end) throw AssertionError("never: $what; the PC saw ${pc.log}"); shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(100)); Thread.sleep(10) }
    }
    private fun ScanActivity.see(m: CardMatcher.Match?, times: Int = 1, at: Quad? = if (m == null) null else here, look: CameraFrame = frame) =
        repeat(times) { onRead(m, at, ScanActivity.Shot(look, if (at == null) null else card)) }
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
        a.see(ring, 10); until("listed") { a.says("✓ Sol Ring") }
        assertTrue(pc.log.toString(), pc.log.contains("POST /api/scan?same=hold&finish=foil&condition=LP"))
        val b = BitmapFactory.decodeByteArray(pc.pictures[0], 0, pc.pictures[0].size)
        val px = b.getPixel(b.width / 2, b.height / 2); assertTrue("red, not gray", (px shr 16 and 0xFF) > 200 && (px and 0xFF) < 60)
        a.shoot("pc-card")
        a.see(null, 5); a.see(ring, 10)                         // the same card again
        assertTrue(a.says("again?")); assertEquals(1, pc.pictures.size); a.shoot("pc-again")
        a.press("+ Another copy"); assertEquals("a new picture first", 1, pc.pictures.size)
        a.see(ring, 4, look = other); until("second copy") { pc.list.size == 2 }
        assertTrue(pc.log.last().contains("same=add")); assertEquals("one tap, one copy", 2, pc.pictures.size)
        assertTrue("each copy has its own picture", !pc.pictures[0].contentEquals(pc.pictures[1]))
        a.press("+ Another copy"); a.see(null, 12); assertTrue(a.says("No card in view")); a.see(ring, 3); assertEquals(2, pc.pictures.size)
        a.see(null, 5)
        pc.next = "Armix"; a.see(armix, 10); until("next card") { a.says("✓ Armix") }
        a.press("Undo"); until("undone") { pc.list.size == 2 && a.says("Removed") }
        a.press("Done"); until("closed") { a.isFinishing }
        assertEquals("POST /api/session/stop", pc.log.last())
    }

    @Test fun aCardThePhoneCantReadStillGoesToThePc() {
        val a = open(); until("connected") { a.says("ERIC-PC") }
        a.see(null, 20, here); until("listed") { a.says("✓ Sol Ring") }
        assertEquals(1, pc.pictures.size)
        a.see(null, 4); a.see(null, 20, here); until("held") { a.says("Sol Ring again?") }     // only the PC knows it's the same one
        assertEquals(1, pc.list.size)
        a.press("+ Another copy"); a.see(null, 5, here, other); until("second copy") { pc.list.size == 2 }
        assertTrue(!pc.pictures[1].contentEquals(pc.pictures[2]))
    }

    @Test fun olderPcAppsDontGetRepeatsEither() {
        pc.close(); pc = FakePc(old = true)
        val a = open(); until("connected") { a.says("ERIC-PC") }
        a.see(null, 20, here); until("listed") { a.says("✓ Sol Ring") }
        a.see(null, 4); a.see(null, 20, here); until("taken back") { a.says("Sol Ring again?") }
        assertEquals(1, pc.list.size)
    }

    @Test fun switchBetweenPhoneAndPcWhileScanning() {
        val a = open("""{"to":"phone"}"""); a.see(armix, 3); assertTrue(a.says("1 card"))
        a.press("PC"); until("connected") { a.says("ERIC-PC") }
        a.see(ring, 6); until("listed") { a.says("✓ Sol Ring") }
        a.press("Phone"); assertTrue(a.says("1 card ·")); a.shoot("phone-or-pc")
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
}
