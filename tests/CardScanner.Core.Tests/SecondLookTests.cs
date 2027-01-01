using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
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

    /// <summary>Cryptic Command SLD #905, Retrofitter Foundry SLC #18.</summary>
    [Fact]
    public void A_letter_in_the_four_digit_number_leaves_what_it_can_be()
    {
        var read = CollectorLine.Parse("P 090SSecretLarPromo");
        Assert.Superset(new HashSet<string> { "905", "908" }, read.Numbers);
        Assert.Equal(["905", "908"], read.Guesses.Order());
        Assert.Contains("sld", read.SetCodes);
        Assert.Contains("18", CollectorLine.Parse("R001S SLC★EN").Numbers);
        var plain = CollectorLine.Parse("R 0381 DSK•EN");
        Assert.Equal(["381"], plain.Numbers);
        Assert.Empty(plain.Guesses);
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

    private static Candidate Twin(string set, string number, string promo) =>
        Print(set, number) is var c ? c with { Card = c.Card with { PromoTypes = promo } } : c;

    [Fact]
    public void The_promo_pack_version_prints_the_same_line_so_its_stamp_has_to_be_known()
    {
        var r = Result(null, null, Print("eld", "157"), Twin("peld", "157p", "promopack,stamped"));
        CollectorLine line = CollectorLine.Parse("157/269 C ELD·EN");
        Assert.Null(SecondLook.Decide(r, line, 0.4));
        Assert.Equal("peld-157p", SecondLook.Decide(r, line, 0.4, true)!.Card.Id);
        Assert.Equal("eld-157", SecondLook.Decide(r, line, 0.4, false)!.Card.Id);
        var pinned = Result("name + set + number agree", null, [.. r.Candidates]);
        Assert.Equal("peld-157p", SecondLook.ByStamp(pinned, true)!.Card.Id);
        Assert.Null(SecondLook.ByStamp(pinned, false));                    // it already stands for the plain one
        Assert.Null(SecondLook.ByStamp(pinned, null));
        Assert.Null(SecondLook.ByStamp(r, true));                          // nothing else settled it
    }

    [Fact]
    public void Identified_again_counts_when_it_settles_the_same_card()
    {
        var again = Result("name + number (no set code printed)", null, Print("eld", "157"));
        Assert.Equal("eld-157", SecondLook.Again(Result(null, null, Print("m20", "174"), Print("eld", "157")), again)!.Card.Id);
        Assert.Null(SecondLook.Again(Result(null, null, Print("m20", "174")), again));
        Assert.Null(SecondLook.Again(Result(null, null, Print("eld", "157")), Result(null, null, Print("eld", "157"))));
    }

    [Theory]
    [InlineData("Illus.Rob Alexander vu&c2024WizardsoftheCoal", true)]
    [InlineData("lus. Kaja Foglio 1gys Wizards", true)]
    [InlineData("Illus RobAlexander", true)]
    [InlineData("R 0118 TDM•EN BILLY CHRISTIAN", false)]
    [InlineData("create an illusion. Illusionist", false)]
    public void Only_old_frames_print_Illus(string read, bool old) => Assert.Equal(old, CollectorLine.Parse(read).OldFrameArtist);

    [Fact]
    public void A_serialized_card_is_never_the_likely_one()
    {
        Assert.True(new PrintingKey("a", "x", "rvr", "407z", "") { Serialized = true }.IsUnlikely);
        Assert.False(new PrintingKey("a", "x", "rvr", "407", "").IsUnlikely);
    }

    private static readonly CardInfo Plain = Print("eld", "157").Card, Stamped = Twin("peld", "157p", "promopack,stamped").Card, Dated = Twin("peld", "157s", "prerelease,datestamped").Card;

    [Fact]
    public void Versions_that_print_the_same_are_told_apart_by_the_stamp()
    {
        Assert.Equal(("tdm", "118"), PromoTwin.Printed("ptdm", "118p"));
        Assert.Equal(("pr23", "3"), PromoTwin.Printed("pr23", "3"));
        CardInfo[] all = [Plain, Stamped, Dated];
        Assert.Equal(Stamped, PromoTwin.Version(Plain, true, all));
        Assert.Equal(Plain, PromoTwin.Version(Stamped, false, all));
        Assert.True(PromoTwin.Matters(Plain, all));
        Assert.False(PromoTwin.Matters(Plain, [Plain, Dated]));
        Assert.True(PromoStamp.Decide((.6, .3)));
        Assert.False(PromoStamp.Decide((.3, .4)));
        Assert.Null(PromoStamp.Decide((.5, .5)));
        Assert.True(PromoStamp.Decide((.48, .48), (.06, .2)));         // a faint stamp over busy art
        Assert.False(PromoStamp.Decide((.52, .52), (.52, .52)));       // the picture itself looks like one
        Assert.False(PromoStamp.Decide((.36, .36), (.35, .35)));
    }

    [Fact]
    public void Checking_saved_cards_for_the_stamp_never_changes_an_answer()
    {
        CardInfo[] all = [Plain, Stamped, Dated];
        var c = new SessionCard { Card = Plain };
        Assert.Equal(SessionCards.StampCheck.Changed, SessionCards.CheckStamp(c, true, all, "foil or not?"));
        Assert.Equal((Stamped, Plain.Id), (c.Card, c.Others[0]));
        var answered = new SessionCard { Card = Plain, Verdict = "ok" };
        Assert.Equal(SessionCards.StampCheck.AnswerDiffers, SessionCards.CheckStamp(answered, true, all, "foil or not?"));
        Assert.Equal((Plain, "ok", false), (answered.Card, answered.Verdict, answered.Flagged));
        Assert.Equal([Stamped.Id, Dated.Id], answered.Others);
        var unsure = new SessionCard { Card = Plain };
        Assert.Equal(SessionCards.StampCheck.Unsure, SessionCards.CheckStamp(unsure, null, all, "foil or not?"));
        Assert.True(unsure.Flagged);
        Assert.Equal(SessionCards.StampCheck.Fine, SessionCards.CheckStamp(new SessionCard { Card = Plain, Committed = true }, true, all, "foil or not?"));
    }

    [Fact]
    public void A_new_look_at_a_saved_card_only_replaces_what_was_open()
    {
        var other = Print("m20", "174").Card;
        var elsewhere = other with { Name = "Something else" };
        Assert.Equal(SessionCards.Look.Keep, SessionCards.LookAgain(Plain, true, Plain, true, false));
        Assert.Equal(SessionCards.Look.Keep, SessionCards.LookAgain(Plain, true, Plain, false, false));      // read less well than the first time
        Assert.Equal(SessionCards.Look.Differs, SessionCards.LookAgain(Plain, true, Plain, false, true));    // the stamp isn't clear
        Assert.Equal(SessionCards.Look.Differs, SessionCards.LookAgain(Plain, true, other, true, false));
        Assert.Equal(SessionCards.Look.Replace, SessionCards.LookAgain(Plain, false, other, false, false));
        Assert.Equal(SessionCards.Look.Keep, SessionCards.LookAgain(Plain, false, elsewhere, false, false));
        Assert.Equal(SessionCards.Look.Replace, SessionCards.LookAgain(Plain, false, elsewhere, true, false));
        Assert.Equal(SessionCards.Look.Keep, SessionCards.LookAgain(Plain, true, null, false, false));
    }

    /// <summary>The reader sees a small ★ as "+" (5 of 6 on Dec 31, 2026; the other was a •), so that needs the picture.</summary>
    [Theory]
    [InlineData("Draw a card. R0355 FRA+EN ARIIWITA", "fra", null)]
    [InlineData("R 0001 EOE+EN CHASE STONE", "eoe", null)]
    [InlineData("R 0001 EOE•EN CHASE STONE", "eoe", false)]
    [InlineData("Draw a card. R0355 FRAEN ARIEWIYA", "fra", null)]
    [InlineData("R 0016 SLC.EN", "slc", null)]                                             // a smeared ★ on a foil Phyrexian Altar
    [InlineData("napihen unnlendoturm R0344 ECLEN YASIMAIRRA", "ecl", null)]               // "until end of turn" on a foil Trystan's Command
    public void A_mark_that_is_not_sure_is_left_to_the_picture(string read, string set, bool? foil)
    {
        var line = CollectorLine.Parse(read);
        Assert.Contains(set, line.SetCodes);
        Assert.Equal(foil, line.Foil);
        Assert.Equal(read.Contains('+'), line.MaybeStar);
    }

    [Theory]
    [InlineData(.857, .957, false)]      // a non-foil Flusterstorm whose • was read as "+"
    [InlineData(.919, .903, true)]
    public void A_plus_is_the_star_unless_the_picture_shows_a_dot(double star, double dot, bool foil) =>
        Assert.Equal(foil, StarMark.Read((star, dot), maybeDot: false, maybeStar: true));

    [Theory]
    [InlineData("R 0016 SLC.EN", true)]
    [InlineData("R 0016 SLC•EN", false)]
    [InlineData("R 0016 SLC★EN", false)]
    public void A_full_stop_is_only_maybe_the_dot(string read, bool maybe) => Assert.Equal(maybe, CollectorLine.Parse(read).MaybeDot);

    [Theory]
    [InlineData(.924, .881, true)]                                            // Phyrexian Altar: the picture wins
    [InlineData(.90, .925, false)]                                            // the dot a little ahead: enough together with the text
    [InlineData(.91, .92, null)]
    [InlineData(.547, .711, null)]                                            // Nulldrifter, a retro foil: no mark there at all
    public void Text_and_picture_of_the_dot_have_to_agree(double star, double dot, bool? foil) => Assert.Equal(foil, CardScanner.Core.Vision.StarMark.Read((star, dot), true));

    [Theory]                                                                  // scores of real cards: High Perfect Morcant, Retrofitter Foundry, Solitary Cell twice
    [InlineData(.934, .881, true)]
    [InlineData(.919, .888, true)]
    [InlineData(.919, .903, null)]
    [InlineData(.89, .99, false)]
    public void The_star_only_has_to_be_a_little_ahead(double star, double dot, bool? foil) => Assert.Equal(foil, CardScanner.Core.Vision.StarMark.Read((star, dot)));
}
