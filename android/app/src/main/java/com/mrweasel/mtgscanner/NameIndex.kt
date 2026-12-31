package com.mrweasel.mtgscanner

import java.text.Normalizer
import kotlin.math.abs

/** Finds a card's name in what the text reader made of the card, misread letters and mana symbols included. */
class NameIndex {
    private val names = HashMap<String, String>()            // normalized name or face -> the card's full name
    private val byLength = HashMap<Int, MutableList<String>>()
    val size get() = names.size

    fun add(face: String, full: String) {
        val k = norm(face); if (k.length < 2) return
        if (names.putIfAbsent(k, full) == null) byLength.getOrPut(k.length) { mutableListOf() }.add(k)
    }

    /** lines: the card's text, top to bottom. titles: how many of them are up where the name is. */
    fun find(lines: List<String>, titles: Int): String? {
        val top = lines.take(titles)
        for (l in top) for (k in ways(l)) names[k]?.let { return it }
        for (l in top) close(ways(l))?.let { return it }
        // the name is somewhere else, or couldn't be read: only a line that's exactly a name counts
        for (l in lines.drop(titles).take(8)) { val k = norm(l); if (k.length >= 5 && k !in TYPES) names[k]?.let { return it } }
        return null
    }

    /** The line as it is, and without the mana cost, which comes out as stray letters and numbers at the end. */
    private fun ways(line: String): List<String> {
        val all = norm(line).split(' ').filter { it.isNotEmpty() }
        val out = mutableListOf(all.joinToString(" ")); var w = all
        while (w.size > 1 && (w.last().length <= 2 || w.last().any(Char::isDigit))) { w = w.dropLast(1); out += w.joinToString(" ") }
        return out.filter { it.length >= 3 }.distinct()
    }

    /** The name with the fewest letters off. Two different cards equally close: neither. */
    private fun close(ways: List<String>): String? {
        var best: String? = null; var bestD = 99; var tie = false
        for (k in ways) {
            val max = minOf(3, k.length / 5); if (max == 0) continue
            for (n in k.length - max..k.length + max) for (cand in byLength[n] ?: continue) {
                val d = lev(k, cand, minOf(max, bestD)); if (d > max || d > bestD) continue
                val full = names[cand]
                if (d < bestD) { best = full; bestD = d; tie = false } else if (full != best) tie = true
            }
        }
        return if (tie) null else best
    }

    companion object {
        private val TYPES = setOf("artifact", "creature", "enchantment", "instant", "sorcery", "legendary artifact", "island", "forest", "swamp", "mountain", "plains")
        private val ACCENTS = Regex("\\p{M}")
        /** Lower case letters without accents, digits and ' , - with single spaces between. Done for every card name at the start, so no patterns here. */
        fun norm(s: String): String {
            val t = if (s.all { it.code < 128 }) s else Normalizer.normalize(s, Normalizer.Form.NFD).replace(ACCENTS, "").lowercase().replace("æ", "ae")
            val out = StringBuilder(t.length); var gap = false
            for (c0 in t) {
                val c = if (c0 in 'A'..'Z') c0 + 32 else c0
                if (c in 'a'..'z' || c in '0'..'9' || c == '\'' || c == ',' || c == '-') { if (gap && out.isNotEmpty()) out.append(' '); gap = false; out.append(c) } else gap = true
            }
            return out.toString()
        }
        /** Levenshtein distance, giving up once it's over max. */
        fun lev(a: String, b: String, max: Int): Int {
            if (abs(a.length - b.length) > max) return max + 1
            var prev = IntArray(b.length + 1) { it }; var cur = IntArray(b.length + 1)
            for (i in 1..a.length) {
                cur[0] = i; var rowMin = i
                for (j in 1..b.length) {
                    cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
                    rowMin = minOf(rowMin, cur[j])
                }
                if (rowMin > max) return max + 1
                val t = prev; prev = cur; cur = t
            }
            return prev[b.length]
        }
    }
}
