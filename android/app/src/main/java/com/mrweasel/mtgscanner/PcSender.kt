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
        /** What the PC made of a picture ([about]: as given to [send]). [ScanReply.held]: the same card again, wait for the person to ask for another copy, which is a new picture. */
        fun pcReply(r: PcLink.ScanReply, about: Any?)
        /** A picture has been sent; the PC reads it while the next one is taken. */
        fun pcSent(about: Any?)
    }

    private class Picture(val jpeg: Deferred<ByteArray>, val options: String, val hold: Boolean, val about: Any?) {
        val id = java.util.UUID.randomUUID().toString().take(8)      // sent again after a lost answer: the PC knows it has it
        var onIt = false                // being sent, or waiting for the answer
        var gone = false                // sent
        var told = false                // and the person knows
        var unwanted = false            // undone before the PC had read it
        var reply: PcLink.ScanReply? = null
    }

    private val link = PcLink(ctx)
    private val queue = ArrayDeque<Picture>()       // until the PC has answered
    private val jobs = mutableListOf<Job>()
    private var pc: PcLink.Pc? = null
    private var status: PcLink.Status? = null       // null: no session yet
    private var ours = false                        // this phone started the session, so Done ends it
    private var misses = 0
    private var vpn = false                         // not found, and a VPN is on
    private val scans = ArrayDeque<String>()        // what the PC calls the cards it listed, for undo

    /** Pictures the PC hasn't answered yet, and those of them it doesn't even have. */
    val waiting get() = queue.size
    val unsent get() = queue.count { !it.gone }
    /** Cards on the PC's list for this session. */
    val count get() = status?.count ?: 0
    val ready get() = pc != null && status?.let { it.active && !it.paused && !it.stop } == true && queue.size < MAX_WAITING

    var host: String
        get() = link.typed
        set(v) { link.typed = v; lose() }

    fun start() {
        if (jobs.isNotEmpty()) return
        jobs += scope.launch { while (isActive) { if (!away || queue.isNotEmpty()) connect(); delay(if (pc == null) 3000 else 2000) } }
        jobs += scope.launch { while (isActive) { if (!sendNext()) delay(if (queue.isEmpty()) 100 else 40) } }
        tell()
    }

    /** Stops talking to the PC. Pictures that weren't sent are dropped. */
    fun stop() { jobs.forEach { it.cancel() }; jobs.clear(); queue.clear(); lose(); scans.clear(); ours = false }

    /** The screen isn't showing: once everything is sent, it stops asking after the PC. */
    var away = false
    val connected get() = pc != null
    /** The PC keeps a card it doesn't add, with its picture: then it also decides whether it really is the same one. */
    val keepsRepeats get() = pc?.keeps == true
    /** Paused or stopped on the PC: [resume] carries on. */
    val halted get() = pc != null && status?.let { !it.active || it.paused || it.stop } == true

    /** Sends one card. [options]: finish / condition picked on the phone; [jpeg] makes the picture, off the main thread.
     * [hold]: false for a copy the person asked for; otherwise the PC asks first when it's the last card again. */
    fun send(options: String = "", hold: Boolean = true, about: Any? = null, jpeg: () -> ByteArray) {
        queue.addLast(Picture(scope.async(Dispatchers.Default) { try { jpeg() } catch (_: Exception) { ByteArray(0) } }, options, hold, about)); tell()
    }

    /** Takes the last card back off the PC's list. Returns what went wrong, or null. */
    suspend fun undo(): String? {
        queue.lastOrNull { !it.unwanted }?.let { if (it.onIt) it.unwanted = true else queue.remove(it); tell(); return null }
        val target = pc ?: return "Not connected to the PC"
        val scan = scans.lastOrNull() ?: return "Nothing to undo"
        val error = io { link.undo(target, scan) }
        if (error.isFailure) return "The PC didn't answer"
        if (error.getOrNull() == null) { scans.removeLast(); status = status?.let { it.copy(count = maxOf(0, it.count - 1)) }; tell() }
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
        val found = io { link.find() }.getOrNull()
        vpn = found == null && link.vpn()
        if (host != typed && host.isNotEmpty()) return          // another address was typed meanwhile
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

    /**
     * Sends the next picture; false when there's nothing to do yet. A PC that queues them gets the next one while it's still
     * reading the last; an older one gets them one by one. Each stays in the queue until the PC has answered.
     */
    private suspend fun sendNext(): Boolean {
        val target = pc ?: return false
        val st = status ?: return false
        if (!st.active || st.paused || st.stop) return false
        val p = queue.firstOrNull { !it.onIt } ?: return false
        if (queue.any { it.onIt && (!target.queues || !it.gone) }) return false       // one at a time on the way, so they arrive in order
        p.onIt = true
        val jpeg = p.jpeg.await()
        if (jpeg.isEmpty()) {               // never quietly: that card has to be shown again
            queue.remove(p); tell()
            if (!p.unwanted) ui.pcReply(PcLink.ScanReply(false, "", null, null, null, null, null, false, false, null, null, "The picture was lost", false, false, count, false, false), p.about)
            return true
        }
        val options = listOf("same=" + if (p.hold) "hold" else "add", "id=" + p.id, p.options).filter { it.isNotEmpty() }.joinToString("&")
        scope.launch {
            var r = io { link.send(target, jpeg, options) { scope.launch { if (p.onIt && p in queue) { p.gone = true; told(p); tell() } } } }.getOrNull()
            if (r == null) { p.onIt = false; p.gone = false; if (pc === target) lose(); return@launch }
            if (r.stop || r.paused && !r.ok && !r.noCard && !r.held) { p.onIt = false; p.gone = false; status = status?.copy(paused = r.paused, stop = r.stop); tell(); return@launch }
            val scan = r.scan
            if (p.hold && r.ok && r.sameAsLast && io { link.undo(target, scan) }.let { it.isSuccess && it.getOrNull() == null })
                r = r.copy(ok = false, held = true, count = r.count - 1)              // a PC app from before "hold" had added it
            p.gone = true; told(p); p.reply = r             // an answer is proof enough, should it get here first
            while (true) {                      // answers in the order the pictures were taken
                val first = queue.firstOrNull() ?: break; val answer = first.reply ?: break
                queue.removeFirst(); answered(target, first, answer)
            }
        }
        return true
    }

    private fun told(p: Picture) { if (!p.told) { p.told = true; ui.pcSent(p.about) } }

    private suspend fun answered(target: PcLink.Pc, p: Picture, r: PcLink.ScanReply) {
        if (r.ok && p.unwanted && io { link.undo(target, r.scan) }.let { it.isSuccess && it.getOrNull() == null }) {
            status = status?.let { it.copy(count = maxOf(0, r.count - 1), session = r.session ?: it.session) }
            return tell()
        }
        if (r.ok) scans.addLast(r.scan)
        status = status?.let { it.copy(count = if (r.ok || r.held) r.count else it.count, leftOut = if (r.held) r.leftOut else it.leftOut, session = r.session ?: it.session) }
        tell()
        if (!p.unwanted) ui.pcReply(r, p.about)
    }

    private fun tell() {
        if (jobs.isEmpty()) return
        val p = pc; val st = status
        val text = when {
            p == null && misses < 2 -> "Looking for your PC…"
            p == null && vpn -> "Can't reach the PC. Your VPN may be blocking it: turn it off. Tap to type the PC's address."
            p == null && host.isNotEmpty() -> "Can't reach the PC at $host. Tap to change it."
            p == null -> "PC not found. In the PC app, turn on Phone link in Settings. Same Wi-Fi? Tap to type its address."
            st == null -> "Connecting to ${p.name}…"
            st.stop || !st.active -> "Stopped on ${p.name}. Tap to start again."
            st.paused -> "Paused on ${p.name}. Tap to carry on."
            else -> "${p.name} · ${st.count} card${if (st.count == 1) "" else "s"}" + (if (st.leftOut > 0) " · ${st.leftOut} not added" else "") +
                (if (unsent > 0) " · sending $unsent" else "") + if (waiting > unsent) " · reading ${waiting - unsent}" else ""
        }
        ui.pcState(text, ready)
    }

    companion object {
        const val MAX_WAITING = 20      // a picture is about a quarter MB and the PC takes a second or two for each
    }
}
