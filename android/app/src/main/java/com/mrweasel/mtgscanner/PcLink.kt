package com.mrweasel.mtgscanner

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URL

/**
 * Talks to the desktop app's phone link: finds the PC with a UDP broadcast on port 8771, then HTTP on port 8770:
 *   GET /api/hello · POST /api/session/start|resume|stop · GET /api/status · POST /api/scan (one JPEG) · POST /api/undo
 * All calls block: run them off the main thread.
 */
class PcLink(private val context: Context) {

    /** queues: it takes the next picture while it's still reading the last one. keeps: it shows the cards it didn't add, with their pictures. */
    data class Pc(val host: String, val port: Int, val name: String, val queues: Boolean = false, val keeps: Boolean = false)

    data class ScanReply(
        val ok: Boolean, val scan: String, val name: String?, val set: String?, val setCode: String?,
        val number: String?, val finish: String?, val finishUnsure: Boolean, val pinned: Boolean,
        val pinReason: String?, val price: Double?, val error: String?, val noCard: Boolean,
        val sameAsLast: Boolean, val count: Int, val paused: Boolean, val stop: Boolean,
        /** Where the machine would drop it: bin 1 is the first door from the feeder, the last bin in use takes Flagged. */
        val bin: Int = 0, val binLabel: String? = null, val binWanted: Int = 0, val binReason: String? = null,
        val flagged: Boolean = false, val session: String? = null, val rarity: String? = null,
        /** The same card as the last scan, not added: the PC is waiting for "add another copy". */
        val held: Boolean = false,
        /** How many it has that aren't on its list, because they were the same card again. */
        val leftOut: Int = 0,
    )

    data class Status(val active: Boolean, val paused: Boolean, val stop: Boolean, val count: Int,
                      val session: String = "", val mode: String = "", val binsInUse: Int = 0, val leftOut: Int = 0)

    private val cm get() = context.getSystemService(ConnectivityManager::class.java)
    /** The way to the PC that worked: null = however Android sends it, else straight over this Wi-Fi. */
    @Volatile private var via: Network? = null

    /** A VPN is on. Many send everything through their own tunnel, where the PC at home can't be seen. */
    fun vpn(): Boolean = try { cm.getNetworkCapabilities(cm.activeNetwork)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true } catch (_: Exception) { false }

    /** The Wi-Fi (or cable) itself, when Android would send things another way: a VPN, or mobile data because the Wi-Fi has no internet. */
    @Suppress("DEPRECATION")
    private fun aroundVpn(): Network? = try {
        fun home(n: Network?) = cm.getNetworkCapabilities(n)?.let {
            !it.hasTransport(NetworkCapabilities.TRANSPORT_VPN) && (it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
        } == true
        if (home(cm.activeNetwork)) null else cm.allNetworks.firstOrNull { home(it) }
    } catch (_: Exception) { null }

    /** The PC's address when it was typed in ("host" or "host:port"); "" = look for it. The scan page and the camera screen share it. */
    var typed: String
        get() = prefs.getString("host", "") ?: ""
        set(v) { prefs.edit().putString("host", v.trim()).apply() }
    /** Where the Windows app says it is, from the account both are signed in to (comma separated, newest first). */
    var known: String
        get() = prefs.getString("known", "") ?: ""
        set(v) { prefs.edit().putString("known", v.trim()).apply() }
    private val prefs get() = context.getSharedPreferences("scanner", Context.MODE_PRIVATE)

    /** Finds the PC: at the typed address, where the account says it is, else by looking around. The router can give the PC a new address, so one that
     *  no longer answers is dropped once the PC turns up somewhere else. */
    fun find(): Pc? {
        val at = typed
        val ways = listOfNotNull(aroundVpn()) + null            // a strict VPN refuses the first way
        for (a in (listOf(at) + known.split(',')).map { it.trim() }.filter { it.isNotEmpty() }.distinct()) {
            val there = Pc(a.substringBefore(':'), a.substringAfter(':', "").toIntOrNull() ?: 8770, "")
            for (way in ways) { via = way; hello(there)?.let { if (a != at && typed == at) typed = ""; return it } }
        }
        for (way in ways) {
            via = way
            val pc = discover(way) ?: continue
            val there = hello(pc) ?: continue
            if (at.isNotEmpty() && typed == at) typed = ""
            return there
        }
        return null
    }

    private fun discover(way: Network?, timeoutMs: Int = 1500): Pc? = try {
        DatagramSocket().use { sock ->
            way?.bindSocket(sock)
            sock.broadcast = true
            sock.soTimeout = timeoutMs
            val msg = "MTGSCAN?".toByteArray()
            for (addr in broadcastAddresses(way)) {
                try { sock.send(DatagramPacket(msg, msg.size, addr, 8771)) } catch (_: Exception) {}
            }
            val buf = ByteArray(256)
            val pkt = DatagramPacket(buf, buf.size)
            sock.receive(pkt)
            val parts = String(pkt.data, 0, pkt.length).trim().split(" ", limit = 3)
            val from = pkt.address.hostAddress
            if (from != null && parts.size >= 2 && parts[0] == "MTGSCAN") Pc(from, parts[1].toIntOrNull() ?: 8770, parts.getOrElse(2) { "PC" }) else null
        }
    } catch (_: Exception) { null }

    /** Everyone on this network: 255.255.255.255, and the network's own address for it (some routers only pass that one on). */
    private fun broadcastAddresses(way: Network?): List<InetAddress> {
        val list = mutableListOf(InetAddress.getByName("255.255.255.255"))
        testAddress?.let { list += it }
        try {
            for (a in cm.getLinkProperties(way ?: cm.activeNetwork)?.linkAddresses.orEmpty()) {
                val ip = (a.address as? Inet4Address)?.address ?: continue
                if (a.prefixLength !in 8..30) continue
                val host = -1 ushr a.prefixLength
                list += InetAddress.getByAddress(ByteArray(4) { k -> (ip[k].toInt() or (host shr (24 - 8 * k))).toByte() })
            }
        } catch (_: Exception) {}
        return list
    }

    private fun call(pc: Pc, method: String, path: String, body: ByteArray? = null, type: String = "text/plain",
                     readTimeout: Int = 8000, connectTimeout: Int = 3000, sent: () -> Unit = {}): JSONObject {
        val url = URL("http://${pc.host}:${pc.port}$path")
        val c = ((via?.openConnection(url) ?: url.openConnection()) as HttpURLConnection).apply {
            requestMethod = method
            this.connectTimeout = connectTimeout
            this.readTimeout = readTimeout
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", type)
                setFixedLengthStreamingMode(body.size)
            }
        }
        if (body != null) { c.outputStream.use { it.write(body) }; sent() }
        val stream = if (c.responseCode in 200..299) c.inputStream else c.errorStream
        return JSONObject(stream.bufferedReader().use { it.readText() })
    }

    /** The PC with its name, if it answers. */
    private fun hello(pc: Pc): Pc? = try {
        val j = call(pc, "GET", "/api/hello", readTimeout = 3000, connectTimeout = 1500); val can = j.optJSONArray("features")
        fun does(what: String) = can != null && (0 until can.length()).any { can.optString(it) == what }
        pc.copy(name = j.optString("pc", "PC"), queues = does("scan-queue"), keeps = does("left-out"))
    } catch (_: Exception) { null } catch (_: LinkageError) { null }

    private fun status(j: JSONObject) = Status(j.optBoolean("active"), j.optBoolean("paused"), j.optBoolean("stop"), j.optInt("count"),
        j.optString("session", ""), j.optString("mode", ""), j.optInt("binsInUse"), j.optInt("leftOut"))

    fun status(pc: Pc): Status = status(call(pc, "GET", "/api/status"))
    fun startSession(pc: Pc): Status = status(call(pc, "POST", "/api/session/start", ByteArray(0)))
    fun resumeSession(pc: Pc): Status = status(call(pc, "POST", "/api/session/resume", ByteArray(0)))
    fun stopSession(pc: Pc) { call(pc, "POST", "/api/session/stop", ByteArray(0)) }

    fun undo(pc: Pc, scan: String): String? {
        val j = call(pc, "POST", "/api/undo", scan.toByteArray())
        return if (j.optBoolean("ok")) null else j.optString("error", "Couldn't undo")
    }

    /** @param options "same=hold&finish=foil&condition=LP" (AddPhoneScanAsync in the Windows app); older PC apps ignore them
     *  @param sent the whole picture is on its way; the answer comes when the PC has read the card */
    fun send(pc: Pc, jpeg: ByteArray, options: String = "", sent: () -> Unit = {}): ScanReply {
        val j = call(pc, "POST", "/api/scan" + (if (options.isEmpty()) "" else "?$options"), jpeg, "image/jpeg", readTimeout = 90000, sent = sent)
        fun s(k: String) = if (j.isNull(k)) null else j.optString(k)
        return ScanReply(
            ok = j.optBoolean("ok"), scan = j.optString("scan", ""), name = s("name"), set = s("set"),
            setCode = s("setCode"), number = s("number"), finish = s("finish"),
            finishUnsure = j.optBoolean("finishUnsure"), pinned = j.optBoolean("pinned"),
            pinReason = s("pinReason"), price = if (j.isNull("price") || !j.has("price")) null else j.optDouble("price"),
            error = s("error"), noCard = j.optBoolean("noCard"), sameAsLast = j.optBoolean("sameAsLast"),
            count = j.optInt("count"), paused = j.optBoolean("paused"), stop = j.optBoolean("stop"),
            bin = j.optInt("bin"), binLabel = s("binLabel"), binWanted = j.optInt("binWanted"), binReason = s("binReason"),
            flagged = j.optBoolean("flagged"), session = s("session"), rarity = s("rarity"),
            held = j.optBoolean("held"), leftOut = j.optInt("leftOut"),
        )
    }

    companion object {
        /** Tests: a stand-in PC on the same machine, which a broadcast doesn't reach. */
        internal var testAddress: InetAddress? = null
    }
}
