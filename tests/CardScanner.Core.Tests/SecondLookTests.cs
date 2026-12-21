using CardScanner.Core.Catalog;
using CardScanner.Core.Recognition;
using CardScanner.Core.Vision;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>The small print read again once the card is lined up. Same cases as test_second_look.py on the sorter.</summary>
public class SecondLookTests
{
    private static Candidate Print(string set, string number, bool name = true, float picture = 0.8f) =>
        new(new CardInfo($"{set}-{number}", "Garenbrig Paladin", set, set, number, "2019-10-04", "2015", "nonfoil,foil", "", "", 1, 2, null, ""), 1, picture, name, false, false);

    private static RecognitionResult Result(string? pin, string? flag, params Candidate[] candidates) => new()
    {
        Source = "x", Candidates = [.. candidates], CardImageJpeg = [], CardOutlineFound = true, UpsideDown = false, Elapsed = default,
        Pinned = pin is not null, PinReason = pin, FlagReason = flag,
    };

    private static SecondLook? Look(RecognitionResult r, string read, double list = 0.4) => SecondLook.Decide(r, CollectorLine.Parse(read), list);

    [Fact]
    public void Set_and_number_settle_the_printing_even_when_it_was_not_on_top()
    {
        var look = Look(Result(null, null, Print("m20", "174"), Print("eld", "157")), "157/269 C ELD·EN NICHOLAS GREGORY");
        Assert.Equal(("eld-157", SecondLook.PinReason, false), (look!.Card.Id, look.Reason, look.Collector.Foil));
    }

    [Fact]
    public void Only_a_full_match_counts()
    {
        var r = Result(null, null, Print("eld", "157"));
        Assert.Null(Look(r, "158/269 C ELD·EN"));
        Assert.Null(Look(r, "157/269 C"));
        Assert.Null(Look(r, "can't be blocked by creatures with power 2 or less"));
    }

    [Fact]
    public void Leaves_a_printed_pin_and_a_set_lock_alone()
    {
        Assert.Null(Look(Result("name + set + number agree", null, Print("eld", "157")), "157/269 C ELD·EN"));
        Assert.Null(Look(Result(null, "Not from the locked sets: the set code reads ELD.", Print("eld", "157")), "157/269 C ELD·EN"));
        Assert.NotNull(Look(Result("name + number (no set code printed)", null, Print("eld", "157")), "157/269 C ELD·EN"));
    }

    [Fact]
    public void A_List_reprint_prints_the_same_line_so_its_symbol_must_be_clearly_absent()
    {
        var r = Result(null, null, Print("eld", "157"), Print("plst", "ELD-157"));
        Assert.Null(Look(r, "157/269 C ELD·EN", ListSymbol.AbsentBelow));
        Assert.Equal("eld-157", Look(r, "157/269 C ELD·EN", 0.5)!.Card.Id);
    }

    [Fact]
    public void Without_a_name_the_picture_has_to_agree()
    {
        Assert.Null(Look(Result(null, null, Print("eld", "157", name: false, picture: 0.5f)), "157/269 C ELD·EN"));
        Assert.Equal(SecondLook.PinReasonNoName, Look(Result(null, null, Print("eld", "157", name: false)), "157/269 C ELD·EN")!.Reason);
    }

    [Theory]
    [InlineData("normal", "Creature — Elf", "2015", 0.59)]
    [InlineData("saga", "Enchantment — Saga", "2015", 0.875)]
    [InlineData("token", "Token Creature — Faerie", "2015", 0.705)]
    [InlineData("normal", "Legendary Planeswalker — Chandra", "2015", 0.525)]
    [InlineData("split", "Instant // Instant", "2015", null)]
    public void Symbol_close_up_follows_the_type_line(string layout, string type, string frame, double? middle)
    {
        var card = Print("eld", "1").Card with { Layout = layout, TypeLine = type, Frame = frame };
        var r = CardRegions.Symbol(card);
        Assert.Equal(middle, r is { } s ? Math.Round(s.Y + s.Height / 2, 3) : null);
        var b = CardRegions.BottomLine(card);
        Assert.True(b.X >= 0 && b.X + b.Width <= 1 && b.Y + b.Height <= 1);
    }
}
