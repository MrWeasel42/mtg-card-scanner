using CardScanner.Core.Catalog;
using CardScanner.Core.Recognition;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>What was read off a card, next to the printing it was matched to.</summary>
public class ReadBackTests
{
    private static CardInfo Card(string name, string set, string number, string released = "2024-08-02") =>
        new($"{set}-{number}", name, set, set, number, released, "2015", "nonfoil,foil", "", "", 1, 2, null, "", "rare", "B", "Sorcery");
    private static ReadBack? Of(string name, string line, bool? mark, CardInfo shown, string finish = "nonfoil") =>
        ReadBack.Of(new(name, line, mark), shown, finish, s => s is "blb" or "ecl" or "eld" or "tdm");

    [Fact]
    public void Everything_agrees()
    {
        var r = Of("Coiling Rebirth", "R 0086 BLB•EN ROVINA CAI | 2024 Wizards", false, Card("Coiling Rebirth", "blb", "86"))!;
        Assert.Equal(("Coiling Rebirth", "BLB #86", "• non-foil", false), (r.Name.Text, r.Print.Text, r.Mark.Text, r.AnyDiffers));
    }

    [Fact]
    public void What_differs_is_what_was_read_not_the_match()
    {
        var r = Of("Coiling Rebirth", "R 0344 ECL★EN", true, Card("Coiling Rebirth", "blb", "86"))!;
        Assert.Equal(("ECL #344", true, "★ foil", true), (r.Print.Text, r.Print.Differs, r.Mark.Text, r.Mark.Differs));
        Assert.False(Of("Coiling Rebirth", "R 0086 BLB★EN", true, Card("Coiling Rebirth", "blb", "86"), "foil")!.AnyDiffers);
        Assert.True(Of("Shock", "", null, Card("Coiling Rebirth", "blb", "86"))!.Name.Differs);
        Assert.False(Of("Coilin Rebirth 3", "", null, Card("Coiling Rebirth", "blb", "86"))!.Name.Differs);              // a letter lost isn't another card
    }

    [Fact]
    public void Not_read_says_so_and_warns_of_nothing()
    {
        var r = Of("Coiling Rebirth", "unnlendoturn", null, Card("Coiling Rebirth", "blb", "86"))!;                         // "until end of turn"
        Assert.Equal(("Set and number not read", "Foil mark not read", false), (r.Print.Text, r.Mark.Text, r.AnyDiffers));
        Assert.Null(Of("", "", null, Card("Coiling Rebirth", "blb", "86")));
        Assert.Equal("BLB, number not read", Of("Coiling Rebirth", "BLB•EN", false, Card("Coiling Rebirth", "blb", "86"))!.Print.Text);
    }

    [Theory]
    [InlineData("ptdm", "118p", "R 0118 TDM•EN", "TDM #118")]
    [InlineData("plst", "ELD-157", "157/269 C ELD•EN", "ELD #157")]
    public void Promo_pack_and_List_cards_print_the_regular_line(string set, string number, string line, string text)
    {
        var r = Of("Opt", line, false, Card("Opt", set, number))!;
        Assert.Equal((text, false), (r.Print.Text, r.Print.Differs));
    }
}
