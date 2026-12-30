package com.mrweasel.mtgscanner

import android.content.Context
import org.json.JSONObject
import java.net.URLEncoder
import java.text.Normalizer

/**
 * Turns the text the camera read on a card into a printing. The name (top of the card) picks the card; the collector
 * line at the bottom ("0381 R MH3 • EN", "123/281 R", "XLN★EN") picks the printing. Works from the offline catalog;
 * without it, it asks Scryfall (needs signal).
 */
class CardMatcher private constructor(private val ctx: Context) {
    data class Match(val id: String, val name: String, val set: String, val number: String, val prices: Map<String, Double>, val finishes: List<String>, val sure: Boolean) {
        /** The price in that finish, or in whichever finish has one. */
        fun price(finish: String): Double? = prices[finish] ?: prices["nonfoil"] ?: prices.values.firstOrNull()
    }

    private val catalog = Catalog.get(ctx)
    private val names = HashMap<String, String>()            // normalized name or face -> the card's full name
    private val byPrefix = HashMap<String, MutableList<String>>()
    private var loaded = false

    private fun load() {
        if (loaded || !catalog.ready()) return
        val db = catalog.open() ?: return
        db.rawQuery("SELECT DISTINCT name FROM cards WHERE lang = 'en' AND (layout IS NULL OR layout NOT IN ('art_series','token_back'))", null).use { c ->
            while (c.moveToNext()) {
                val full = c.getString(0)
                for (face in (full.split(" // ") + full).distinct()) {
                    val k = norm(face); if (k.length < 2) continue
                    names.putIfAbsent(k, full)
                    byPrefix.getOrPut(k.take(2)) { mutableListOf() }.add(k)
                }
            }
        }
        loaded = true
    }

    /** lines: the card's text lines, top to bottom. small: the bottom left corner, read again bigger. */
    fun match(lines: List<String>, small: List<String> = emptyList()): Match? {
        if (lines.isEmpty()) return null
        load()
        val co = CollectorLine.read(small + lines.takeLast(6))
        return if (loaded) matchOffline(lines, co) else matchOnline(lines, co)
    }

    private fun findName(lines: List<String>): String? {
        val top = lines.take(8)
        for (l in top) names[norm(l)]?.let { return it }
        var best: String? = null; var bestD = 99
        for (l in top) {
            val k = norm(l); if (k.length < 4) continue
            val max = minOf(3, maxOf(1, k.length / 6))
            for (cand in byPrefix[k.take(2)] ?: continue) {
                if (kotlin.math.abs(cand.length - k.length) > max) continue
                val d = lev(k, cand, max); if (d <= max && d < bestD) { bestD = d; best = names[cand] }
            }
            if (best != null) return best
        }
        return null
    }

    private fun matchOffline(lines: List<String>, co: CollectorLine.Read): Match? {
        val name = findName(lines) ?: return null
        val rows = catalog.query("SELECT id, name, set_code, collector_number, price_usd, price_usd_foil, price_usd_etched, finishes, promo_types FROM cards WHERE (name = ? OR name LIKE ?) AND lang = 'en' AND (layout IS NULL OR layout NOT IN ('art_series','token_back')) ORDER BY released_at DESC",
            arrayOf(name, "$name // %"))
        if (rows.length() == 0) return null
        val all = (0 until rows.length()).map { rows.getJSONObject(it) }
        val pick = CollectorLine.pick(all.map { o ->
            CollectorLine.Printing(o.getString("set_code"), o.getString("collector_number"), o.optString("promo_types").isEmpty() && "nonfoil" in o.optString("finishes"))
        }, co)
        val o = all[pick.first]
        return Match(o.getString("id"), o.getString("name"), o.getString("set_code").uppercase(), o.getString("collector_number"),
            listOf("nonfoil" to "price_usd", "foil" to "price_usd_foil", "etched" to "price_usd_etched").filter { !o.isNull(it.second) }.associate { it.first to o.getDouble(it.second) },
            o.optString("finishes").split(",").map { it.trim() }.filter { it.isNotEmpty() }, pick.second)
    }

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
        fun norm(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase()
            .replace("æ", "ae").replace(Regex("[^a-z0-9' ,\\-]"), " ").replace(Regex("\\s+"), " ").trim()
        /** Levenshtein distance, giving up once it's over max. */
        fun lev(a: String, b: String, max: Int): Int {
            var prev = IntArray(b.length + 1) { it }
            for (i in 1..a.length) {
                val cur = IntArray(b.length + 1); cur[0] = i; var rowMin = i
                for (j in 1..b.length) {
                    cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
                    rowMin = minOf(rowMin, cur[j])
                }
                if (rowMin > max) return max + 1
                prev = cur
            }
            return prev[b.length]
        }
    }
}
