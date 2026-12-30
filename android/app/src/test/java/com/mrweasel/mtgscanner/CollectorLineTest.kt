package com.mrweasel.mtgscanner

import org.junit.Assert.assertEquals
import org.junit.Test

class CollectorLineTest {
    private fun p(set: String, number: String, plain: Boolean = true) = CollectorLine.Printing(set, number, plain)
    // Armix, Filigree Thrasher, newest first: the foil-etched #563 comes before the ordinary #108
    private val armix = listOf(p("plst", "BRC-103"), p("brc", "103"), p("cmr", "563", false), p("cmr", "108"))
    private fun pick(all: List<CollectorLine.Printing>, vararg lines: String) = CollectorLine.pick(all, CollectorLine.read(lines.toList()))

    @Test fun powerAndToughnessIsNotTheNumber() = assertEquals(3 to true, pick(armix, "both have partner.)", "3/2", "108/361 U", "CMR • EN DANIEL LJUNGGREN", "™ & © 2020 Wizards of the Coast"))
    @Test fun setOnlyGuessesTheOrdinaryVersion() = assertEquals(3 to false, pick(armix, "3/2", "CMR • EN DANIEL LJUNGGREN"))
    @Test fun numberOnly() = assertEquals(3 to true, pick(armix, "108/361 U"))
    @Test fun newerCards() = assertEquals(2 to true, pick(armix, "U 0563", "CMR • EN"))
    @Test fun misreadLetters() = assertEquals(3 to true, pick(armix, "1O8/361 U", "CMREN"))
    @Test fun setWithOnePrintingIsCertain() = assertEquals(1 to true, pick(armix, "BRC • EN"))
    @Test fun aWordThatIsAlsoASetIsNotCertain() = assertEquals(1 to false, pick(listOf(p("mh3", "5"), p("one", "12")), "When one or more creatures"))
    @Test fun bigCreatureIsOnlyAHint() = assertEquals(false, pick(listOf(p("a25", "3"), p("ice", "12")), "12/12").second)
    @Test fun nothingRead() = assertEquals(1 to false, pick(armix.drop(1).let { listOf(it[1], it[0]) }, ""))
}
