package com.mrweasel.mtgscanner

/** The small print at the bottom left of a card ("108/361 U  CMR • EN", "R 0381  MH3 • EN"), and the printing it means. */
object CollectorLine {
    /**
     * sets: codes read right beside the language, so surely the set. words: anything else that could be a set code.
     * numbers: surely collector numbers. maybe: could also be something else, like a 10/10 creature.
     */
    class Read(val sets: List<String>, val words: List<String>, val numbers: List<String>, val maybe: List<String>)
    class Printing(val set: String, val number: String, val plain: Boolean)

    private const val LANG = "EN|ES|FR|DE|IT|PT|JA|JP|KO|RU|CS|CT|PH"
    private val setLang = Regex("""\b([A-Z0-9]{3,5})\s*[^A-Z0-9\s/]{0,2}\s*(?:$LANG)\b""")
    private val joined = Regex("""\b([A-Z0-9]{3})EN\b""")                       // the dot between them missed
    private val word = Regex("""\b[A-Z0-9]{3,5}\b""")
    private val ofTotal = Regex("""(?<![\d/])(\d{1,4})\s*/\s*(\d{2,4})(?!\d)""")   // not a creature's 3/2
    private val rarityFirst = Regex("""\b[CURMLSTPB]\s+(\d{3,4})\b(?!\s*/)""")
    private val rarityLast = Regex("""(?<![/\d])\b(\d{3,4})\s+[CURMLSTPB]\b""")
    private val digitsMixed = Regex("""\b(?=[OIL]*\d)[\dOIL]{2,4}\b""")          // 1O8 for 108

    fun read(lines: List<String>): Read {
        val t = lines.joinToString(" \n ") { it.uppercase() }.replace(digitsMixed) { it.value.replace('O', '0').replace('I', '1').replace('L', '1') }
        val sets = (setLang.findAll(t) + joined.findAll(t)).map { it.groupValues[1] }.filter { !it.all(Char::isDigit) }.distinct().toList()
        val total = ofTotal.findAll(t).toList()
        val sure = total.filter { it.groupValues[2].length >= 3 }.map { it.groupValues[1] } +
            rarityFirst.findAll(t).map { it.groupValues[1] } + rarityLast.findAll(t).map { it.groupValues[1] }
        val numbers = sure.map(::plain).distinct()
        return Read(sets, word.findAll(t).map { it.value }.filter { !it.all(Char::isDigit) && it !in sets }.distinct().toList(),
            numbers, total.map { plain(it.groupValues[1]) }.distinct() - numbers.toSet())
    }

    private fun plain(n: String) = n.trimStart('0').ifEmpty { "0" }

    /**
     * Which of the card's printings (newest first) it is, and whether that's certain. When it isn't, the guess is the
     * ordinary version: not a promo or a foil-only one, and the lowest number in the set.
     */
    fun pick(all: List<Printing>, r: Read): Pair<Int, Boolean> {
        val sets = r.sets + r.words; val numbers = r.numbers + r.maybe
        for (s in sets) for (n in numbers) all.indexOfFirst { it.set.equals(s, true) && plain(it.number) == n }.let { if (it >= 0) return it to true }
        val by = all.indices.toList()
        for (n in r.numbers) by.filter { plain(all[it].number) == n }.let { if (it.size == 1) return it[0] to true }
        for (s in sets) {
            val here = by.filter { all[it].set.equals(s, true) }
            if (here.isNotEmpty()) return here.minWith(compareBy({ !all[it].plain }, { all[it].number.toIntOrNull() ?: 99999 })) to (here.size == 1 && s in r.sets)
        }
        for (n in numbers) by.filter { plain(all[it].number) == n }.minByOrNull { !all[it].plain }?.let { return it to false }
        return (by.firstOrNull { all[it].plain } ?: 0) to (all.size == 1)
    }
}
