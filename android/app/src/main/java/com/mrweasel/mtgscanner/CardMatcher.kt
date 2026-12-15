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
    data class Match(val id: String, val name: String, val set: String, val number: String, val price: Double?, val sure: Boolean)

    private val catalog = Catalog.get(ctx)
    private val names = HashMap<String, String>()            // normalized name or face -> the card's full name
    private val byPrefix = HashMap<String, MutableList<String>>()
    private val sets = HashSet<String>()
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
        db.rawQuery("SELECT DISTINCT set_code FROM cards", null).use { c -> while (c.moveToNext()) sets.add(c.getString(0).uppercase()) }
        loaded = true
    }

    /** lines: the card's text lines, top to bottom. */
    fun match(lines: List<String>): Match? {
        if (lines.isEmpty()) return null
        load()
        return if (loaded) matchOffline(lines) else matchOnline(lines)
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

    private data class Coll(val set: String?, val num: String?)
    private fun collector(lines: List<String>): Coll {
        val bottom = lines.takeLast(6).joinToString(" ").uppercase()
        val num = Regex("""(?<!\d)(\d{1,4})\s*/\s*\d{1,4}""").find(bottom)?.groupValues?.get(1)
            ?: Regex("""\b[CURMLSTPB]\s+(\d{3,4})\b""").find(bottom)?.groupValues?.get(1)
            ?: Regex("""\b(\d{3,4})\s+[CURMLSTPB]\b""").find(bottom)?.groupValues?.get(1)
        val set = Regex("""\b([A-Z0-9]{3,5})\b""").findAll(bottom).map { it.value }.firstOrNull { it in sets && it != "EN" && !it.all(Char::isDigit) }
        return Coll(set, num?.trimStart('0')?.ifEmpty { "0" })
    }

    private fun matchOffline(lines: List<String>): Match? {
        val name = findName(lines) ?: return null
        val co = collector(lines)
        val rows = catalog.query("SELECT id, name, set_code, collector_number, price_usd, released_at, promo_types FROM cards WHERE (name = ? OR name LIKE ?) AND lang = 'en' AND (layout IS NULL OR layout NOT IN ('art_series','token_back')) ORDER BY released_at DESC",
            arrayOf(name, "$name // %"))
        if (rows.length() == 0) return null
        val all = (0 until rows.length()).map { rows.getJSONObject(it) }
        fun num(o: JSONObject) = o.getString("collector_number").trimStart('0')
        val pick = all.firstOrNull { co.set != null && co.num != null && it.getString("set_code").equals(co.set, true) && num(it) == co.num }?.let { it to true }
            ?: co.num?.let { n -> all.filter { num(it) == n } }?.takeIf { it.size == 1 }?.let { it[0] to true }
            ?: co.set?.let { s -> all.firstOrNull { it.getString("set_code").equals(s, true) } }?.let { it to false }
            ?: ((all.firstOrNull { it.optString("promo_types").isEmpty() } ?: all[0]) to (all.size == 1))
        val o = pick.first
        return Match(o.getString("id"), o.getString("name"), o.getString("set_code").uppercase(), o.getString("collector_number"),
            if (o.isNull("price_usd")) null else o.getDouble("price_usd"), pick.second)
    }

    private val online = HashMap<String, Match?>()
    private fun matchOnline(lines: List<String>): Match? {
        val cand = lines.take(3).firstOrNull { l -> l.count { it.isLetter() } >= 3 } ?: return null
        val co = collector(lines)
        val key = norm(cand) + "|" + co.set + "|" + co.num
        if (online.containsKey(key)) return online[key]
        val m = try {
            val j = JSONObject(String(NativeBridge.fetch("https://api.scryfall.com/cards/named?fuzzy=" + URLEncoder.encode(cand, "UTF-8"))))
            var card = j
            if (co.set != null && co.num != null) try { card = JSONObject(String(NativeBridge.fetch("https://api.scryfall.com/cards/${co.set.lowercase()}/${co.num}"))).takeIf { it.optString("name") == j.optString("name") } ?: j } catch (_: Exception) {}
            Match(card.getString("id"), card.getString("name"), card.getString("set").uppercase(), card.getString("collector_number"),
                card.optJSONObject("prices")?.optString("usd")?.toDoubleOrNull(), card !== j)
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
