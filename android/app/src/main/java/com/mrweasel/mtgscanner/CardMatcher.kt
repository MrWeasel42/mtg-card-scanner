package com.mrweasel.mtgscanner

import android.content.Context
import android.graphics.BitmapFactory
import android.net.ConnectivityManager
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/**
 * Turns the text the camera read on a card into a printing. The name (top of the card) picks the card; the collector
 * line at the bottom ("0381 R MH3 • EN", "123/281 R", "XLN★EN") picks the printing. Works from the offline catalog;
 * without it, it asks Scryfall (needs signal).
 */
class CardMatcher private constructor(private val ctx: Context) {
    data class Match(val id: String, val name: String, val set: String, val number: String, val prices: Map<String, Double>, val finishes: List<String>, val sure: Boolean,
                     /** the small print it was read from, when it isn't sure */ val read: CollectorLine.Read? = null) {
        /** The price in that finish, or in whichever finish has one. */
        fun price(finish: String): Double? = prices[finish] ?: prices["nonfoil"] ?: prices.values.firstOrNull()
    }

    private val catalog = Catalog.get(ctx)
    private val names = NameIndex()
    private var loaded = false

    private fun load() {
        if (loaded || !catalog.ready()) return
        val db = catalog.open() ?: return
        db.rawQuery("SELECT DISTINCT name FROM cards WHERE lang = 'en' AND (layout IS NULL OR layout NOT IN ('art_series','token_back'))", null).use { c ->
            while (c.moveToNext()) {
                val full = c.getString(0)
                for (face in (full.split(" // ") + full).distinct()) names.add(face, full)
            }
        }
        loaded = true
    }

    /** lines: the card's text lines, top to bottom, [titles] of them up where the name is. small: the bottom left corner, read again bigger. */
    fun match(lines: List<String>, small: List<String> = emptyList(), titles: Int = 3): Match? {
        if (lines.isEmpty()) return null
        load()
        val co = CollectorLine.read(small + lines.takeLast(6))
        return if (loaded) matchOffline(lines, co, titles) else matchOnline(lines, co)
    }

    private fun matchOffline(lines: List<String>, co: CollectorLine.Read, titles: Int): Match? {
        val all = printings(names.find(lines, titles) ?: return null)
        if (all.isEmpty()) return null
        val pick = CollectorLine.pick(all.map { CollectorLine.Printing(it.getString("set_code"), it.getString("collector_number"), it.optString("promo_types").isEmpty() && "nonfoil" in it.optString("finishes")) }, co)
        return match(all[pick.first], pick.second, co)
    }

    /** The card's printings, newest first. */
    private fun printings(name: String): List<JSONObject> {
        val rows = catalog.query("SELECT id, name, set_code, collector_number, price_usd, price_usd_foil, price_usd_etched, finishes, promo_types, image_url FROM cards WHERE (name = ? OR (name >= ? AND name < ?)) AND lang = 'en' AND (layout IS NULL OR layout NOT IN ('art_series','token_back')) ORDER BY released_at DESC",
            arrayOf(name, "$name // ", "$name //!"))           // a range, as LIKE goes through all 100,000 rows
        return (0 until rows.length()).map { rows.getJSONObject(it) }
    }

    private fun match(o: JSONObject, sure: Boolean, co: CollectorLine.Read?) =
        Match(o.getString("id"), o.getString("name"), o.getString("set_code").uppercase(), o.getString("collector_number"),
            listOf("nonfoil" to "price_usd", "foil" to "price_usd_foil", "etched" to "price_usd_etched").filter { !o.isNull(it.second) }.associate { it.first to o.getDouble(it.second) },
            o.optString("finishes").split(",").map { it.trim() }.filter { it.isNotEmpty() }, sure, if (sure) null else co)

    private val cm get() = ctx.getSystemService(ConnectivityManager::class.java)
    /** The printing can be settled with Scryfall's pictures ([closer]). */
    fun canLook() = loaded && try { cm.activeNetwork != null } catch (_: Exception) { false }

    /**
     * The printing that looks like the card in the camera, for one whose small print couldn't be read. Gets Scryfall's small
     * pictures of the card's printings (about 10 KB each, kept). Takes a second or so: not on the main thread.
     */
    fun closer(m: Match, photo: PrintingLook): Match {
        val co = m.read; val said = co?.let { (it.sets + it.words).map(String::lowercase).toSet() } ?: emptySet(); val numbers = co?.let { (it.numbers + it.maybe).toSet() } ?: emptySet()
        fun hint(o: JSONObject) = o.getString("set_code").lowercase() in said || o.getString("collector_number") in numbers
        var all = printings(m.name)
        if (all.size > MANY && try { cm.isActiveNetworkMetered } catch (_: Exception) { true }) all = all.filter(::hint).take(MANY)      // basic lands, on mobile data
        if (all.isEmpty()) return m
        val end = System.currentTimeMillis() + if (all.size > MANY) 30_000 else 10_000
        val pool = Executors.newFixedThreadPool(6)
        val looks = try {
            all.map { o -> pool.submit(Callable { if (System.currentTimeMillis() > end) null else look(o.getString("id"), o.optString("image_url")) }) }.map { it.get() }
        } finally { pool.shutdown() }
        val pick = PrintingLook.pick(photo, all.mapIndexed { i, o ->
            PrintingLook.Printing(looks[i], o.optString("promo_types").isEmpty() && "nonfoil" in o.optString("finishes") && o.getString("set_code").lowercase() !in REPRINTS && o.getString("collector_number").all(Char::isDigit), hint(o))
        }) ?: return m
        if (!pick.known) return m
        // the set was read clearly and it's another one: the person decides
        val o = all[pick.at]; val against = !co?.sets.isNullOrEmpty() && o.getString("set_code").uppercase() !in co!!.sets && all.any { it.getString("set_code").uppercase() in co.sets }
        return match(o, pick.sure && !against, co)
    }

    private fun look(id: String, url: String): PrintingLook? = try {
        val f = File(File(ctx.cacheDir, "printings").apply { mkdirs() }, "$id.jpg")
        fun read(b: ByteArray) = BitmapFactory.decodeByteArray(b, 0, b.size)?.let { p -> val px = IntArray(p.width * p.height); p.getPixels(px, 0, p.width, 0, 0, p.width, p.height); PrintingLook.of(px, p.width, p.height) }
        (if (f.exists()) read(f.readBytes()) else null) ?: if (!url.startsWith("https://")) null else {
            val b = pictures(url.replace("/normal/", "/small/").replace("/large/", "/small/")); read(b)?.also { f.writeBytes(b) }
        }
    } catch (_: Exception) { null }

    private val online = HashMap<String, Match?>()
    private fun matchOnline(lines: List<String>, co: CollectorLine.Read): Match? {
        val cand = lines.take(3).firstOrNull { l -> l.count { it.isLetter() } >= 3 } ?: return null
        val set = co.sets.firstOrNull()?.lowercase(); val num = co.numbers.firstOrNull()
        val key = norm(cand) + "|" + set + "|" + num
        if (online.containsKey(key)) return online[key]
        val m = try {
            val j = JSONObject(String(NativeBridge.fetch("https://api.scryfall.com/cards/named?fuzzy=" + URLEncoder.encode(cand, "UTF-8"))))
            var card = j
            if (set != null && num != null) try { card = JSONObject(String(NativeBridge.fetch("https://api.scryfall.com/cards/$set/$num"))).takeIf { it.optString("name") == j.optString("name") } ?: j } catch (_: Exception) {}
            Match(card.getString("id"), card.getString("name"), card.getString("set").uppercase(), card.getString("collector_number"),
                listOf("nonfoil" to "usd", "foil" to "usd_foil", "etched" to "usd_etched").mapNotNull { (f, k) -> card.optJSONObject("prices")?.optString(k)?.toDoubleOrNull()?.let { f to it } }.toMap(),
                card.optJSONArray("finishes")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList(), card !== j)
        } catch (_: Exception) { null }
        online[key] = m
        return m
    }

    companion object {
        @Volatile private var inst: CardMatcher? = null
        fun get(ctx: Context) = inst ?: synchronized(this) { inst ?: CardMatcher(ctx.applicationContext).also { inst = it } }
        fun reset() { inst = null }
        private const val MANY = 120
        private val REPRINTS = setOf("plst", "mb1", "sld")
        internal var pictures: (String) -> ByteArray = NativeBridge::fetch
        fun norm(s: String) = NameIndex.norm(s)
    }
}
