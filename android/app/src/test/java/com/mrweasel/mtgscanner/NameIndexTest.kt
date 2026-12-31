package com.mrweasel.mtgscanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Card names out of what the text reader makes of a card. */
class NameIndexTest {
    private val index = NameIndex().apply {
        for (n in listOf("Sol Ring", "Forest", "Fog", "Flusterstorm", "Lightning Bolt", "Lightning Helix", "Bonesplitter", "Séance", "Fireball", "Firebolt", "Counterspell", "Fire // Ice", "+2 Mace", "Sacrifice"))
            for (f in (n.split(" // ") + n).distinct()) add(f, n)
    }
    private fun name(vararg lines: String, titles: Int = 1) = index.find(lines.toList(), titles)

    @Test fun manaSymbolsAfterTheName() {
        assertEquals("Sol Ring", name("Sol Ring 1")); assertEquals("Lightning Bolt", name("Lightning Bolt R")); assertEquals("Flusterstorm", name("Flusterstorm @ 0"))
    }
    @Test fun wrongLettersAlsoTheFirst() {
        assertEquals("Flusterstorm", name("PIusterstorm")); assertEquals("Lightning Bolt", name("Ughtning Bolt")); assertEquals("Séance", name("Seance"))
    }
    @Test fun twoNamesAsCloseIsNeither() = assertNull(name("Firebalt"))
    @Test fun halfOfASplitCard() = assertEquals("Fire // Ice", name("Ice"))
    @Test fun theTextOfACardIsNotItsName() {
        assertNull(name("xxxxxxxxxxx", "Forest", "Sorcery"))                               // a type line
        assertNull(name("Xqwzzkpv", "Lightning Bolf deals 3 damage"))
        assertEquals("the name wins over a word below it", "Fog", name("Fog", "Sacrifice"))
        assertEquals("the name is lower down on some cards", "Counterspell", name("Xqwzzkpv", "Counterspell"))
    }
}
