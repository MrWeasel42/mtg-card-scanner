using System.Text.Json;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>Run options, alerts, "Mark pinned correct" and the collection: the C# side of machine/sorter/test_features.py.</summary>
public class CollectionTests
{
    private static CardInfo Card(string name = "Lightning Bolt", decimal? price = 2, string rarity = "common", string set = "M10",
                                 string colors = "R", string type = "Instant") =>
        new(name.ToLowerInvariant().Replace(' ', '-') + "-" + set.ToLowerInvariant(), name, set, set, "1", "2009-07-17", "2003", "nonfoil,foil",
            "", "", price, price * 3, null, "https://img.example/x.jpg", rarity, colors, type) { ManaValue = 1, SetType = "core" };

    private static SessionCard Scan(CardInfo? c, bool flagged = false) => new() { Card = c, Price = c?.PriceUsd, Flagged = flagged };

    private static List<SessionCard> Session() =>
    [
        Scan(Card()), Scan(Card()), Scan(Card("Sol Ring", 30, "uncommon", "CMM", "", "Artifact")),
        Scan(Card("Maybe", 1), flagged: true), Scan(null, flagged: true),
    ];

    private static CardFacts Facts(string name, decimal? price, bool flagged = false) => new(name, price, "R", "Instant", "common", "M10", "1", flagged);

    private static string TempDir() => Directory.CreateTempSubdirectory("mtg-collection-test-").FullName;

    // ---------------------------------------------------------------- run options
    [Fact]
    public void A_back_face_isnt_the_card_with_that_name()
    {
        const string lore = "Naktamun Lorespinner // Wheel of Fortune";
        Assert.False(DeckList.SameCard("Wheel of Fortune", lore) || DeckList.SameCard(lore, "Wheel of Fortune"));
        Assert.True(DeckList.SameCard("Naktamun Lorespinner", lore) && DeckList.SameCard(lore, lore));
    }

    [Fact]
    public void Search_puts_the_closest_name_first()
    {
        Assert.Equal([0, 1, 2, 3, 4, 5, 6, 7], new[] { "Fear", "Fire // Fear", "Fear of the Dark", "Fearless Skald", "Primal Fear", "Akiri, Fearless Voyager", "Unfeared", "Opt" }
            .Select(n => NameSearch.Rank(n, "fear")));
        Assert.Equal((2, 0, 7), (NameSearch.Rank("Witch-king, Sky Scourge", "witch king"), NameSearch.Rank("Lim-Dûl", "lim dul"), NameSearch.Rank("Opt", "!")));
        var dir = Directory.CreateTempSubdirectory("mtg-rank-test-").FullName;
        using (var inv = new Inventory(Path.Combine(dir, "i.sqlite")))
        {
            inv.Commit([.. new[] { ("Akiri, Fearless Voyager", 9m), ("Fearless Skald", 8m), ("Fear", 1m), ("Opt", 5m) }
                .Select(x => new SessionCard { Card = Card(x.Item1, x.Item2), Price = x.Item2 })], "s", "S", "", "");
            List<string> Find(string q, string sort = "price") => [.. inv.Query(new InventoryFilter { Text = q }, sort, descending: true).Items.Select(x => x.Name)];
            Assert.Equal(["Fear", "Fearless Skald", "Akiri, Fearless Voyager"], Find("fear"));
            Assert.Equal(["Akiri, Fearless Voyager"], Find("akiri fearless"));       // punctuation doesn't matter
            Assert.Equal(["Fearless Skald", "Akiri, Fearless Voyager"], Find("feerless"));      // misspelled: the closest names
            Assert.True(inv.Query(new InventoryFilter { Text = "feerless" }).IsClose);
            Assert.False(inv.Query(new InventoryFilter { Text = "fearless" }).IsClose);
            Assert.Empty(Find("zzzz"));
            Assert.Equal(["Akiri, Fearless Voyager", "Fearless Skald", "Opt", "Fear"], Find("m10"));   // found by its set: the chosen sort
        }
        Directory.Delete(dir, true);
    }

    [Fact]
    public void Scan_only_sends_everything_to_the_end_bin()
    {
        var s = new BinSetup { BinsInUse = 3, ScanOnly = true, Rules = [new BinRule { Kind = RuleKind.Price, Max = 1 }, new BinRule { Kind = RuleKind.Anything }] };
        var c = BinSorter.Choose(s, Facts("A", 0.2m));
        Assert.Equal((3, 3, "Scan only"), (c.Bin, c.WantedBin, c.Label));
        Assert.Equal(0, BinSorter.Choose(s, Facts("A", 0.2m, flagged: true)).WantedBin);
    }

    [Fact]
    public void Missing_price_and_condition_pricing()
    {
        var s = new BinSetup { MissingPrice = 0.25m, ConditionPricing = true };
        Assert.Equal((0.25m, true), RunOptions.Price(s, null, "Damaged"));             // the stand-in isn't multiplied
        Assert.Equal((8.5m, false), RunOptions.Price(s, 10, "Lightly Played"));
        Assert.Equal((5m, false), RunOptions.Price(s, 10, "Heavily Played"));
        s.ConditionMultipliers = new() { ["Heavily Played"] = 0.4m, ["Damaged"] = 9 };  // 9 is out of range: the default
        Assert.Equal(4m, RunOptions.Price(s, 10, "Heavily Played").Price);
        Assert.Equal(3.5m, RunOptions.Price(s, 10, "Damaged").Price);
        Assert.Equal((10m, false), RunOptions.Price(new BinSetup(), 10, "Damaged"));
        Assert.Null(RunOptions.Price(new BinSetup(), null, "Near Mint").Price);
        Assert.Equal("Near Mint", RunOptions.DefaultCondition(new BinSetup { DefaultCondition = "Chewed" }));
    }

    [Fact]
    public void Alerts_for_valuable_watched_and_lot()
    {
        var s = new BinSetup { BinsInUse = 3, AlertAbove = 20, Watch = "Black Lotus\nSol Ring",
                               Rules = [new BinRule { Kind = RuleKind.Price, Max = 100, Limit = 2 }, new BinRule { Kind = RuleKind.Anything }] };
        List<CardAlert> Of(string name, decimal price, int before)
        {
            var counts = new Dictionary<int, int> { [1] = before };
            return RunOptions.Alerts(s, name, price, BinSorter.Choose(s, Facts(name, price), ctx: new SortContext { Counts = counts }), counts);
        }
        Assert.Equal([new CardAlert("valuable", "Shock is worth $30.00")], Of("Shock", 30, 0));
        Assert.Equal(["watch", "lot"], Of("Sol Ring", 1, 1).Select(a => a.Kind));       // the second card fills the lot of 2
        Assert.Empty(Of("Opt", 0.1m, 2));
    }

    [Fact]
    public void Run_options_survive_a_copy_and_use_the_machine_apps_keys()
    {
        var s = new BinSetup { ScanOnly = true, MissingPrice = 0.1m, ConditionPricing = true, AlertAbove = 25, Watch = "Sol Ring", DefaultCondition = "Damaged" };
        s.ConditionMultipliers["Damaged"] = 0.2m;
        var json = JsonSerializer.Serialize(s.Clone());
        foreach (var key in new[] { "ScanOnly", "MissingPrice", "ConditionPricing", "ConditionMultipliers", "AlertAbove", "Watch", "DefaultCondition" })
            Assert.Contains($"\"{key}\":", json);                                        // rules.normalize lowers the first letter
        Assert.Equal(json, JsonSerializer.Serialize(JsonSerializer.Deserialize<BinSetup>(json)));
        Assert.Equal(0.85m, JsonSerializer.Deserialize<BinSetup>("{\"BinsInUse\":4}")!.ConditionMultipliers["Lightly Played"]);   // older settings
    }

    // ---------------------------------------------------------------- session cards
    [Fact]
    public void Pinned_cards_are_confirmed_up_to_a_price()
    {
        var cards = Session();
        cards.Add(Scan(Card("No price", null)));
        Assert.Equal(2, SessionCards.ConfirmPinned(cards, 5));
        Assert.Equal(["ok", "ok", "", "", "", ""], cards.Select(c => c.Verdict));
        Assert.Equal(2, SessionCards.ConfirmPinned(cards));                              // no ceiling: the rest of the sure ones
        Assert.True(cards[3].WaitsForReview);
    }

    [Fact]
    public void Session_cards_are_saved_whole()
    {
        var dir = TempDir();
        Assert.Null(SessionCards.Load(dir));
        SessionCards.Save(dir, Session());
        var back = SessionCards.Load(dir)!;
        Assert.Equal(Session().Select(c => c.Card), back.Select(c => c.Card));
        Assert.Equal(30m, back[2].Price);
        Assert.Equal([SessionCards.FileName], Directory.GetFiles(dir).Select(Path.GetFileName));
        Directory.Delete(dir, true);
    }

    // ---------------------------------------------------------------- collection
    [Fact]
    public void Collection_add_filter_edit_export()
    {
        var dir = TempDir();
        using (var inv = new Inventory(Path.Combine(dir, "inventory.sqlite")))
        {
            var cards = Session();
            CommitResult Add(string loc, string tags = "") => inv.Commit(cards, "s1", "Box 1", "Main shop", loc, tags);
            Assert.Equal(new CommitResult(3, 1), Add("Shelf A", "bulk, box1"));          // 2 bolts + sol ring; the unsure one waits
            Assert.Equal(0, Add("Shelf A").Added);                                       // twice is safe
            var all = inv.Query(new());
            Assert.Equal((2, 3, 34m), (all.Lines, all.Cards, all.Value));
            var bolt = all.Items.Single(i => i.Name == "Lightning Bolt");
            Assert.Equal((2, "Main shop", "m10"), (bolt.Qty, bolt.Store, bolt.SetCode));
            Assert.Equal(["bulk", "box1"], bolt.Tags);
            Assert.Equal("https://img.example/x.jpg", bolt.ImageUrl);

            cards[3].Verdict = "ok";                                                     // now the unsure card is reviewed
            Assert.Equal(1, Add("Shelf B").Added);
            int Lines(InventoryFilter f) => inv.Query(f).Lines;
            Assert.Equal(1, Lines(new() { Location = "Shelf B" }));
            Assert.Equal(1, Lines(new() { Text = "sol" }));
            Assert.Equal(1, Lines(new() { Type = "Artifact" }));
            Assert.Equal(1, Lines(new() { MinPrice = 10 }));
            Assert.Equal(2, Lines(new() { Tag = "Box1" }));
            Assert.Equal(1, Lines(new() { Color = "C" }));
            Assert.Equal(2, Lines(new() { Color = "R", Set = "M10" }));
            Assert.Equal("Sol Ring", inv.Query(new(), "price", descending: true).Items[0].Name);
            Assert.NotEqual(inv.Query(new(), limit: 1).Items[0].Name, inv.Query(new(), limit: 1, offset: 1).Items[0].Name);
            var f = inv.Facets();
            Assert.Equal(["Main shop"], f.Stores);
            Assert.Equal(["Shelf A", "Shelf B"], f.Locations);
            Assert.Equal(["box1", "bulk"], f.Tags);

            var one = new InventoryFilter { Ids = [bolt.Id] };
            Assert.Equal(0, inv.Edit(one, new()));
            Assert.Equal(1, inv.Edit(one, new() { Condition = "Lightly Played", Location = "Shelf C", AddTags = "sale", RemoveTags = "BULK", PriceFactor = 0.5m }));
            var b2 = inv.Query(one).Items[0];
            Assert.Equal(("Lightly Played", "Shelf C", 1m), (b2.Condition, b2.Location, b2.Price));
            Assert.Equal(["box1", "sale"], b2.Tags);
            // moving everything out of the filter's own location still tags it
            Assert.Equal(1, inv.Edit(new() { Location = "Shelf C" }, new() { Location = "Shelf D", AddTags = "moved" }));
            Assert.Contains("moved", inv.Query(one).Items[0].Tags);

            // another finish has another price; unknown = blank, never the old finish's; the same finish changes nothing
            decimal? PriceOf(string id, string finish) => finish == "foil" ? 6 : null;
            var was = b2.Finish;
            inv.Edit(one, new() { Finish = was }, PriceOf);
            Assert.Equal(1m, inv.Query(one).Items[0].Price);
            inv.Edit(one, new() { Finish = was == "foil" ? "etched" : "foil" }, PriceOf);
            Assert.Equal(was == "foil" ? null : 6m, inv.Query(one).Items[0].Price);
            inv.Edit(one, new() { Finish = was, PriceSet = 1 }, PriceOf);
            Assert.Equal(1m, inv.Query(one).Items[0].Price);

            var row = inv.ExportRows(one).Single();
            Assert.Equal((2, "Lightly Played", "Lightning Bolt", 6m), (row.Qty, row.Condition, row.Card.Name, row.Card.PriceUsdFoil));
            Assert.Equal(1, inv.Delete(one));
            Assert.Equal(1, inv.Edit(new() { Text = "Maybe" }, new() { Qty = 0 }));      // quantity 0 takes the line out
            Assert.Equal(1, Lines(new()));
        }
        using (var again = new Inventory(Path.Combine(dir, "inventory.sqlite"))) Assert.Equal(1, again.Query(new()).Cards);
        Directory.Delete(dir, true);
    }

    [Fact]
    public void Collection_filters_are_safe_and_wrong_cards_stay_out()
    {
        var dir = TempDir();
        using (var inv = new Inventory(Path.Combine(dir, "inventory.sqlite")))
        {
            var cards = Session();
            cards[0].Verdict = "wrong";
            cards[1].Verdict = "notlisted";
            Assert.Equal(1, inv.Commit(cards, "s", "n").Added);
            Assert.Equal(0, inv.Query(new() { Text = "'; DROP TABLE items; --" }).Lines);
            Assert.Equal(1, inv.Query(new(), "name; DROP TABLE items").Lines);
            Assert.True(new InventoryFilter().IsEverything);
            Assert.False(new InventoryFilter { Tag = "x" }.IsEverything);
        }
        Directory.Delete(dir, true);
    }

    /// <summary>A signed copy keeps its own line; the signer's name doesn't split it by upper or lower case.</summary>
    /// <summary>The same steps as test_an_edit_can_change_one_copy... in the sorter's test_features.py.</summary>
    [Fact]
    public void An_edit_can_change_one_copy_and_an_added_copy_never_changes_the_others()
    {
        var dir = TempDir();
        using (var inv = new Inventory(Path.Combine(dir, "inventory.sqlite")))
        {
            var card = Session()[0].Card;
            SessionCard Copy() => new() { Card = card, Price = 2, Verdict = "ok" };
            inv.Commit([Copy(), Copy(), Copy()], "s", "n", "", "Red box");
            var one = new InventoryFilter { Ids = [inv.Query(new()).Items[0].Id] };
            List<(int, string, string, decimal?, string)> Look() => inv.Query(new()).Items.Select(i => (i.Qty, i.Finish, i.Condition, i.Price, i.Location)).OrderBy(x => x.Finish).ThenBy(x => x.Qty).ToList();
            var normal = inv.Query(one).Items[0];
            string was = normal.Finish, other = was == "foil" ? "nonfoil" : "foil";
            Assert.Equal(1, inv.Edit(one, new() { Finish = other }, (_, _) => 5m, everyCopy: false));
            Assert.Equal(new[] { (1, other, "Near Mint", (decimal?)5m, "Red box"), (2, was, "Near Mint", normal.Price, "Red box") }.OrderBy(x => x.Item2), Look());
            inv.Edit(one, new() { Finish = was }, everyCopy: false);                         // nothing different: no extra line
            Assert.Equal(2, Look().Count);
            Assert.Equal(1, inv.Delete(one, everyCopy: false));
            Assert.Equal([1, 1], Look().Select(x => x.Item1));
            // the bug: one copy, the count set to 2 and the finish to foil
            foreach (var every in new[] { true, false })
            {
                inv.Edit(one, new() { Qty = 2, Condition = "Damaged" }, everyCopy: every);
                Assert.Equal((1, "Near Mint"), (inv.Query(one).Items[0].Qty, inv.Query(one).Items[0].Condition));
                Assert.Equal(1, inv.Query(new() { Condition = "Damaged" }).Cards);
                inv.Delete(new() { Condition = "Damaged" });
            }
            inv.Edit(one, new() { Qty = 4 });
            Assert.Equal(4, inv.Query(one).Items[0].Qty);
            inv.Edit(one, new() { Condition = "Damaged" });
            Assert.Equal((4, "Damaged"), (inv.Query(one).Items[0].Qty, inv.Query(one).Items[0].Condition));
        }
        Directory.Delete(dir, true);
    }

    [Fact]
    public void Signed_copies_have_their_own_line()
    {
        var dir = TempDir();
        using (var inv = new Inventory(Path.Combine(dir, "inventory.sqlite")))
        {
            var card = Session()[0].Card;
            SessionCard Copy(bool signed = false, string by = "") => new() { Card = card, Price = 2, Verdict = "ok", Signed = signed, SignedBy = by };
            inv.Commit([Copy(), Copy(true, "Elijah Wood"), Copy(), Copy(true, " elijah wood "), Copy(true)], "s", "n");
            Assert.Equal([(1, true, ""), (2, false, ""), (2, true, "Elijah Wood")],
                inv.Query(new()).Items.Select(i => (i.Qty, i.Signed, i.SignedBy)).OrderBy(x => x));
            Assert.Equal(3, inv.Query(new() { Special = "signed" }).Cards);
            Assert.Equal(2, inv.Query(new() { Text = "elijah" }).Cards);
            Assert.Equal("Elijah Wood", inv.ExportRows(new() { Text = "elijah" })[0].SignedBy);
            inv.Edit(new() { Text = "elijah" }, new() { Signed = false });
            Assert.Equal(1, inv.Query(new() { Special = "signed" }).Cards);
            Assert.False(new InventoryFilter { Special = "signed" }.IsEverything);
        }
        Directory.Delete(dir, true);
    }
}
