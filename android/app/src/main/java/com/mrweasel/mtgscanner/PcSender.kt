package com.mrweasel.mtgscanner

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * "On my PC" scanning: finds the PC, opens (or joins) a scan session there, and sends each card's picture in turn. The PC
 * reads the card and puts it on its review list; nothing is kept on the phone.
 * Use from the main thread only; the network calls run on Dispatchers.IO.
 */
class PcSender(ctx: Context, private val scope: CoroutineScope, private val ui: Listener) {
    interface Listener {
        /** @param ready pictures can be taken; false while looking for the PC, or paused / stopped there */
        fun pcState(text: String, ready: Boolean)
        /** What the PC made of a picture. [ScanReply.held]: the same card again, waiting for [again]. */
        fun pcReply(r: PcLink.ScanReply)
    }

    private class Picture(val jpeg: Deferred<ByteArray>, val options: String, val hold: Boolean)

    private val link = PcLink(ctx)
    private val prefs = ctx.getSharedPreferences("scanner", Context.MODE_PRIVATE)
    private val queue = ArrayDeque<Picture>()       // the first one is being sent
    private val jobs = mutableListOf<Job>()
    private var pc: PcLink.Pc? = null
    private var status: PcLink.Status? = null       // null: no session yet
    private var ours = false                        // this phone started the session, so Done ends it
    private var misses = 0
    private var last: Picture? = null
    private var heldBack: Picture? = null           // the repeat the PC just asked about
    private val scans = ArrayDeque<String>()        // what the PC calls the cards it listed, for undo

    /** Pictures the PC doesn't have yet. */
    val waiting get() = queue.size
    /** Cards on the PC's list for this session. */
    val count get() = status?.count ?: 0
    val ready get() = pc != null && status?.let { it.active && !it.paused && !it.stop } == true && queue.size < MAX_WAITING

    var host: String
        get() = prefs.getString("host", "")!!
        set(v) { prefs.edit().putString("host", v.trim()).apply(); lose() }

    fun start() {
        if (jobs.isNotEmpty()) return
        jobs += scope.launch { while (isActive) { connect(); delay(if (pc == null) 3000 else 2000) } }
        jobs += scope.launch { while (isActive) { if (!sendNext()) delay(100) } }
        tell()
    }

    /** Stops talking to the PC. Pictures that weren't sent are dropped. */
    fun stop() { jobs.forEach { it.cancel() }; jobs.clear(); queue.clear(); lose(); last = null; heldBack = null; scans.clear(); ours = false }

    val connected get() = pc != null
    /** Paused or stopped on the PC: [resume] carries on. */
    val halted get() = pc != null && status?.let { !it.active || it.paused || it.stop } == true

    /** Sends one card. [options]: finish / condition picked on the phone; [jpeg] makes the picture, off the main thread. */
    fun send(options: String = "", jpeg: () -> ByteArray) =
        add(Picture(scope.async(Dispatchers.Default) { try { jpeg() } catch (_: Exception) { ByteArray(0) } }, options, hold = true))

    /** One more copy of the last card, whether it was held or added. False when there isn't one. */
    fun again(): Boolean { val p = heldBack ?: last ?: return false; add(Picture(p.jpeg, p.options, hold = false)); return true }

    private fun add(p: Picture) { queue.addLast(p); last = p; heldBack = null; tell() }

    /** Takes the last card back off the PC's list. Returns what went wrong, or null. */
    suspend fun undo(): String? {
        if (queue.size > 1) { queue.removeLast(); last = null; tell(); return null }        // not on its way yet
        if (queue.isNotEmpty()) return "Still sending that one, try again in a second"
        val target = pc ?: return "Not connected to the PC"
        val scan = scans.lastOrNull() ?: return "Nothing to undo"
        val error = io { link.undo(target, scan) }
        if (error.isFailure) return "The PC didn't answer"
        if (error.getOrNull() == null) { scans.removeLast(); last = null; heldBack = null; status = status?.let { it.copy(count = maxOf(0, it.count - 1)) }; tell() }
        return error.getOrNull()
    }

    /** Starts scanning again after Pause or Stop on the PC. */
    fun resume() { scope.launch { open(); tell() } }

    /** Done: the PC goes on to its review step, unless it was the PC that started the session. */
    suspend fun finish() {
        val target = pc; val end = ours && status?.let { it.active && !it.stop } == true
        stop()
        if (end && target != null) io { link.stopSession(target) }
    }

    private suspend fun <T> io(f: () -> T): Result<T> = withContext(Dispatchers.IO) {
        try { Result.success(f()) } catch (e: Exception) { Result.failure(e) }
    }

    private fun lose() { pc = null; status = null; tell() }

    /** Finds the PC, or asks a connected one how the session is doing (Pause and Stop can be pressed there). */
    private suspend fun connect() {
        val target = pc
        if (target != null) {
            if (status == null) return open().also { tell() }
            val st = io { link.status(target) }.getOrNull()
            if (pc !== target) return
            if (st == null) { if (queue.isEmpty() || halted) lose() } else { status = st; tell() }       // a busy sender finds out by itself
            return
        }
        val typed = host
        val found = io {
            if (typed.isNotEmpty()) {
                val h = typed.substringBefore(':'); val port = typed.substringAfter(':', "").toIntOrNull() ?: 8770
                link.hello(h, port)?.let { PcLink.Pc(h, port, it) }
            } else link.discover()?.let { d -> link.hello(d.host, d.port)?.let { d.copy(name = it) } }
        }.getOrNull()
        if (typed != host) return
        if (found == null) { misses++; return tell() }
        misses = 0; pc = found
        open(); tell()
    }

    /** Joins the session that's open on the PC, or starts one. */
    private suspend fun open() {
        val target = pc ?: return
        val r = io {
            val cur = link.status(target)
            val running = cur.active && !cur.stop
            (if (running && cur.paused) link.resumeSession(target) else if (running) cur else link.startSession(target)) to !running
        }
        if (pc !== target) return
        val (st, started) = r.getOrNull() ?: return lose()
        status = st
        if (started) ours = true
    }

    /** Sends the first waiting picture; false when there's nothing to do yet. It stays first until the PC has answered. */
    private suspend fun sendNext(): Boolean {
        val target = pc ?: return false
        val st = status ?: return false
        if (!st.active || st.paused || st.stop) return false
        val p = queue.firstOrNull() ?: return false
        val options = listOf("same=" + if (p.hold) "hold" else "add", p.options).filter { it.isNotEmpty() }.joinToString("&")
        val jpeg = p.jpeg.await()
        if (jpeg.isEmpty()) { queue.remove(p); tell(); return true }
        var r = io { link.send(target, jpeg, options) }.getOrNull() ?: run { if (pc === target) lose(); return false }
        if (r.stop || r.paused && !r.ok && !r.noCard && !r.held) { status = st.copy(paused = r.paused, stop = r.stop); tell(); return false }
        if (p.hold && r.ok && r.sameAsLast) {           // a PC app from before "hold" has added it: take it back off
            val scan = r.scan
            if (io { link.undo(target, scan) }.let { it.isSuccess && it.getOrNull() == null }) r = r.copy(ok = false, held = true, count = r.count - 1)
        }
        if (queue.firstOrNull() !== p) return true      // stopped meanwhile
        queue.removeFirst()
        if (r.ok) scans.addLast(r.scan) else if (r.held) heldBack = p
        status = status?.let { it.copy(count = if (r.ok || r.held) r.count else it.count, session = r.session ?: it.session) }
        tell()
        ui.pcReply(r)
        return true
    }

    private fun tell() {
        if (jobs.isEmpty()) return
        val p = pc; val st = status
        val text = when {
            p == null && misses < 2 -> "Looking for your PC…"
            p == null && host.isNotEmpty() -> "Can't reach the PC at $host. Tap to change it."
            p == null -> "PC not found. In the PC app, turn on Phone link in Settings. Same Wi-Fi? Tap to type its address."
            st == null -> "Connecting to ${p.name}…"
            st.stop || !st.active -> "Stopped on ${p.name}. Tap to start again."
            st.paused -> "Paused on ${p.name}. Tap to carry on."
            else -> "${p.name} · ${st.count} card${if (st.count == 1) "" else "s"}" + if (queue.isEmpty()) "" else " · sending ${queue.size}"
        }
        ui.pcState(text, ready)
    }

    companion object {
        const val MAX_WAITING = 6       // a picture is about half a MB and the PC takes a second or two for each
    }
}
