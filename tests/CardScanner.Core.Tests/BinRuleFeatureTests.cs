using System.Text.Json;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>The advanced bin rules (AND / OR / NOT, priority, lot size, the newer kinds). Mirrors the bin-logic
/// checks in machine/sorter/test_features.py, so a setup sorts the same on the PC and on the machine.</summary>
public class BinRuleFeatureTests
{
    private static BinSetup Setup(int bins, params BinRule[] rules) => new() { BinsInUse = bins, Rules = [.. rules] };

    private static CardFacts C(string name = "A", decimal? price = null, string rarity = "common", string colors = "",
                               string type = "", string set = "M10") =>
        new(name, price, colors, type, rarity, set, "1", false);

    private static int Bin(BinSetup s, CardFacts c, SortContext? ctx = null) => BinSorter.Choose(s, c, null, ctx).Bin;

    private static BinCondition Cond(RuleKind k, decimal? min = null, decimal? max = null) => new() { Kind = k, Min = min, Max = max };
    private static readonly BinRule Everything = new() { Kind = RuleKind.Anything };

    [Fact]
    public void AndGroups()
    {
        var s = Setup(3, new BinRule { Kind = RuleKind.Rarity, Rarities = ["rare"], Also = [Cond(RuleKind.Price, min: 10)] }, Everything);
        Assert.Equal(1, Bin(s, C(rarity: "rare", price: 20)));
        Assert.Equal(2, Bin(s, C(rarity: "rare", price: 2)));          // rare but cheap: not bin 1
        Assert.Equal(2, Bin(s, C(rarity: "common", price: 20)));
    }

    [Fact]
    public void OrGroupsAndNot()
    {
        var s = Setup(3, new BinRule
        {
            Kind = RuleKind.Color, Colors = ["R"],
            OrGroups = [[new BinCondition { Kind = RuleKind.Color, Colors = ["G"] }, Cond(RuleKind.Price, min: 5)]],
        }, Everything);
        Assert.Equal(1, Bin(s, C(colors: "R", price: 1)));
        Assert.Equal(1, Bin(s, C(colors: "G", price: 9)));              // the OR group: green AND $5+
        Assert.Equal(2, Bin(s, C(colors: "G", price: 1)));
        // "must not match": every card that is NOT a land
        s = Setup(3, new BinRule { Kind = RuleKind.Type, Types = ["Land"], Not = true }, Everything);
        Assert.Equal(1, Bin(s, C(type: "Instant")));
        Assert.Equal(2, Bin(s, C(type: "Basic Land — Forest")));
    }

    [Fact]
    public void NotNeverMatchesAnUnknownFact()
    {
        var s = Setup(3, new BinRule { Kind = RuleKind.ManaValue, Min = 3, Not = true }, Everything);
        Assert.Equal(1, Bin(s, C() with { ManaValue = 1 }));
        Assert.Equal(2, Bin(s, C() with { ManaValue = 5 }));
        Assert.Equal(2, Bin(s, C()));                                    // an old catalog without mana value: not a "not 3+"
        s = Setup(3, new BinRule { Kind = RuleKind.Price, Max = 1, Not = true }, Everything);
        Assert.Equal(2, Bin(s, C(price: null)));
    }

    [Fact]
    public void TrumpGoesFirst()
    {
        var s = Setup(4, new BinRule { Kind = RuleKind.Color, Colors = ["R"] }, new BinRule { Kind = RuleKind.Price, Min = 10, Trump = true }, Everything);
        Assert.Equal(2, Bin(s, C(colors: "R", price: 50)));
        Assert.Equal(1, Bin(s, C(colors: "R", price: 5)));
    }

    [Fact]
    public void NewKinds()
    {
        var s = Setup(8,
            new BinRule { Kind = RuleKind.ManaValue, Min = 0, Max = 1 }, new BinRule { Kind = RuleKind.Foil, Finishes = ["foil", "etched"] },
            new BinRule { Kind = RuleKind.Released, Max = 2003 }, new BinRule { Kind = RuleKind.SetType, SetTypes = ["masters"] },
            new BinRule { Kind = RuleKind.Legal, Formats = ["standard"] }, new BinRule { Kind = RuleKind.Reserved }, Everything);
        var b = C() with { ManaValue = 4, Finish = "nonfoil", ReleasedYear = 2015, SetType = "core", Legal = ["modern"], Reserved = false };
        Assert.Equal(1, Bin(s, b with { ManaValue = 1 }));
        Assert.Equal(2, Bin(s, b with { Finish = "foil" }));
        Assert.Equal(3, Bin(s, b with { ReleasedYear = 1999 }));
        Assert.Equal(4, Bin(s, b with { SetType = "masters" }));
        Assert.Equal(5, Bin(s, b with { Legal = ["standard", "modern"] }));
        Assert.Equal(6, Bin(s, b with { Reserved = true }));
        Assert.Equal(7, Bin(s, b));
    }

    [Fact]
    public void LanguageGameChangerBannedTreatmentRotation()
    {
        var s = Setup(8,
            new BinRule { Kind = RuleKind.Language, Languages = ["ja", "other"] }, new BinRule { Kind = RuleKind.GameChanger },
            new BinRule { Kind = RuleKind.Banned, Formats = ["commander"] }, new BinRule { Kind = RuleKind.Treatment, Treatments = ["borderless", "retro"] },
            new BinRule { Kind = RuleKind.Rotation }, Everything);
        var b = C() with { Layout = "normal", BorderColor = "black", Frame = "2015", RotatesNext = false, GameChanger = false };
        Assert.Equal(1, Bin(s, b with { Lang = "ja" }));
        Assert.Equal(1, Bin(s, b with { Lang = "la" }));                // Latin counts as Other
        Assert.Equal(2, Bin(s, b with { GameChanger = true }));
        Assert.Equal(3, Bin(s, b with { Banned = ["commander"] }));
        Assert.Equal(4, Bin(s, b with { BorderColor = "borderless" }));
        Assert.Equal(4, Bin(s, b with { Frame = "1997" }));
        Assert.Equal(5, Bin(s, b with { RotatesNext = true }));
        Assert.Equal(6, Bin(s, b));
        // an old catalog (no layout / frame data): these never fit, even turned around
        var old = Setup(3, new BinRule { Kind = RuleKind.GameChanger, Not = true }, Everything);
        Assert.Equal(2, Bin(old, C()));
    }

    [Fact]
    public void TypeMatchesSubtypesAndSupertypes()
    {
        var s = Setup(3, new BinRule { Kind = RuleKind.Type, Types = ["Goblin", "Legendary"] }, Everything);
        Assert.Equal(1, Bin(s, C(type: "Creature — Goblin Warrior")));
        Assert.Equal(1, Bin(s, C(type: "Legendary Artifact")));
        Assert.Equal(2, Bin(s, C(type: "Creature — Elf")));
    }

    [Fact]
    public void CardListRuleAndDescribe()
    {
        var s = Setup(3, new BinRule { Kind = RuleKind.List, DeckList = "Lightning Bolt\nCounterspell" }, Everything);
        Assert.Equal(1, Bin(s, C(name: "Counterspell")));
        Assert.Equal(2, Bin(s, C(name: "Shock")));
        var r = new BinRule { Kind = RuleKind.Rarity, Rarities = ["rare"], Also = [Cond(RuleKind.Price, min: 10)], Limit = 20 };
        Assert.Equal("Rare and Over $10 · lot of 20", r.Label);
        var n = new BinRule { Kind = RuleKind.Type, Types = ["Land"], Not = true, OrGroups = [[new BinCondition { Kind = RuleKind.Color, Colors = ["G"] }]] };
        Assert.Equal("Not Land or Green", n.Label);
    }

    [Fact]
    public void LotLimitOverflows()
    {
        var s = Setup(5, new BinRule { Kind = RuleKind.Rarity, Rarities = ["common"], Limit = 2 },
                         new BinRule { Kind = RuleKind.Rarity, Rarities = ["common"] }, new BinRule { Kind = RuleKind.Overflow }, Everything);
        var c = C();
        Assert.Equal(1, Bin(s, c, new SortContext { Counts = new Dictionary<int, int> { [1] = 1 } }));
        Assert.Equal(2, Bin(s, c, new SortContext { Counts = new Dictionary<int, int> { [1] = 2 } }));   // bin 1 full: next bin that fits
        var s2 = Setup(4, new BinRule { Kind = RuleKind.Rarity, Rarities = ["common"], Limit = 2 }, new BinRule { Kind = RuleKind.Overflow });
        var r = BinSorter.Choose(s2, c, null, new SortContext { Counts = new Dictionary<int, int> { [1] = 2 } });
        Assert.Equal(2, r.Bin);
        Assert.Contains("full", r.Reason);
        var s3 = Setup(3, new BinRule { Kind = RuleKind.Rarity, Rarities = ["common"], Limit = 2 });
        Assert.Equal(3, Bin(s3, c, new SortContext { Counts = new Dictionary<int, int> { [1] = 2 } }));   // no overflow bin: the end bin
    }

    [Fact]
    public void CopiesCondition()
    {
        var s = Setup(3, new BinRule { Kind = RuleKind.Copies, Min = 1, DupeBy = "exact", Trump = true }, Everything);
        Assert.Equal(2, Bin(s, C(), new SortContext { CopiesExact = 0 }));
        Assert.Equal(1, Bin(s, C(), new SortContext { CopiesExact = 1 }));
        s = Setup(3, new BinRule { Kind = RuleKind.Copies, Min = 3, DupeBy = "name" }, Everything);
        Assert.Equal(2, Bin(s, C(), new SortContext { CopiesName = 2 }));
        Assert.Equal(1, Bin(s, C(), new SortContext { CopiesName = 3 }));
        Assert.Equal("Copy 2+ (same printing)", new BinRule { Kind = RuleKind.Copies, Min = 1 }.Label);
        Assert.Equal("First copy (same name)", new BinRule { Kind = RuleKind.Copies, Max = 0, DupeBy = "name" }.Label);
    }

    [Fact]
    public void PrefixLetterRanges()
    {
        var s = Setup(3, new BinRule { Kind = RuleKind.Letters, Letters = "SA-SH" }, Everything);
        Assert.Equal(1, Bin(s, C(name: "Sakura-Tribe Elder")));
        Assert.Equal(1, Bin(s, C(name: "Shock")));
        Assert.Equal(2, Bin(s, C(name: "Sol Ring")));
        Assert.Equal(2, Bin(s, C(name: "Ancestral Recall")));
    }

    [Fact]
    public void PresetsNewSorts()
    {
        var mv = new BinSetup { BinsInUse = 8 };
        mv.ApplyPreset(SortBy.ManaValue);
        Assert.Equal([1, 2, 3, 4, 5, 6, 7, 7], new decimal[] { 0, 1, 2, 3, 4, 5, 6, 9 }.Select(v => Bin(mv, C() with { ManaValue = v })));
        var fin = new BinSetup { BinsInUse = 8 };
        fin.ApplyPreset(SortBy.Finish);
        Assert.Equal(6, Bin(fin, C() with { Finish = "foil" }));                   // non-foils get bins 1-5 (A-Z)
        var sift = new BinSetup { BinsInUse = 8, SiftMin = 10, ThenBy = SortBy.Rarity };
        sift.ApplyPreset(SortBy.Sift);
        Assert.True(sift.Rules[0]!.Trump);
        Assert.Equal(10, sift.Rules[0]!.Min);
        Assert.Equal(1, Bin(sift, C(price: 30, rarity: "common")));
        Assert.StartsWith("Uncommon", BinSorter.Choose(sift, C(price: 1, rarity: "uncommon")).Label);
        var siftA = new BinSetup { BinsInUse = 4, ThenBy = SortBy.Alphabet };
        siftA.ApplyPreset(SortBy.Sift);
        Assert.NotEqual(1, Bin(siftA, C(name: "Zap", price: 1)));
    }

    /// <summary>Fill uses every bin but the end one, and the same bins as the machine app (test_features.py).</summary>
    [Fact]
    public void FillUsesEveryBinAndFollowsTheBinCount()
    {
        static List<string> Labels(BinSetup s) => [.. BinSorter.BinLabels(s).Take(s.BinsInUse)];
        var p9 = new BinSetup { BinsInUse = 9 };
        p9.ApplyPreset(SortBy.Price);
        Assert.Equal(["Up to $0.5", "$0.5–1", "$1–5", "$5–10", "$10–25", "$25–50", "$50–100", "Over $100", "Flagged + everything else"], Labels(p9));
        Assert.True(p9.Resize(4));
        Assert.Equal(["Up to $1", "$1–10", "Over $10", "Flagged + everything else"], Labels(p9));
        var r9 = new BinSetup { BinsInUse = 9 };
        r9.ApplyPreset(SortBy.Rarity);
        Assert.Equal(["Common and A–F", "Common and G–Q", "Common and R–Z", "Uncommon and A–L", "Uncommon and M–Z", "Rare", "Mythic", "Special / bonus"],
                     Labels(r9).Take(8));
        Assert.Equal(3, Bin(r9, C(name: "Zap", rarity: "common")));
        Assert.Equal(4, Bin(r9, C(name: "Bolt", rarity: "uncommon")));
        var hand = r9.Clone();
        Assert.True(r9.Resize(5));
        Assert.Equal(["Common", "Uncommon", "Rare", "Mythic + Special / bonus"], Labels(r9).Take(4));
        hand.Rules[0]!.Name = "My commons";
        Assert.False(hand.Resize(5));                                            // edited by hand: left alone
        Assert.Equal("My commons", hand.Rules[0]!.Label);
        foreach (var by in Enum.GetValues<SortBy>().Where(b => b != SortBy.Set))
            for (int n = 2; n <= 9; n++)
            {
                var s = new BinSetup { BinsInUse = n };
                s.ApplyPreset(by);
                Assert.Equal(n - 1, s.EffectiveRules().Take(n - 1).Count(r => r is not null));   // no empty bins
            }
    }

    /// <summary>The machine app's JSON (camelCase, "Mana value") reads back the same, and ours round-trips.</summary>
    [Fact]
    public void JsonMatchesTheMachineApp()
    {
        const string machine = """
            {"binsInUse": 4, "by": "Mana value", "thenBy": "Mana value", "siftMin": 5,
             "rules": [{"kind": "Price", "min": 1, "max": null, "trump": true, "limit": 5, "not": false,
                        "also": [{"kind": "Rarity", "rarities": ["rare"], "not": true}],
                        "orGroups": [[{"kind": "ManaValue", "min": 0, "max": 1}]]}, null, {"kind": "Overflow"}]}
            """;
        var s = JsonSerializer.Deserialize<BinSetup>(machine, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        Assert.Equal(SortBy.ManaValue, s.By);
        var r = s.Rules[0]!;
        Assert.True(r.Trump);
        Assert.Equal(5, r.Limit);
        Assert.True(r.Also[0].Not);
        Assert.Equal(RuleKind.ManaValue, r.OrGroups[0][0].Kind);
        Assert.Equal(RuleKind.Overflow, s.Rules[2]!.Kind);
        var round = JsonSerializer.Deserialize<BinSetup>(JsonSerializer.Serialize(s))!;
        Assert.Equal(r.Label, round.Rules[0]!.Label);
        Assert.Contains("\"Mana value\"", JsonSerializer.Serialize(s));
        Assert.Equal(1, Bin(round, C(price: 3, rarity: "common")));
        Assert.Equal(1, Bin(round, C(price: 0.1m) with { ManaValue = 1 }));  // the OR group
        Assert.Equal(4, Bin(round, C(price: 3, rarity: "rare")));
    }

    /// <summary>A newer catalog feeds the new kinds; an older one (no such columns) leaves the facts unknown.</summary>
    [Fact]
    public void CatalogFeedsTheNewKinds()
    {
        string Make(bool newer)
        {
            var path = Path.Combine(Path.GetTempPath(), $"cat_{Guid.NewGuid():N}.sqlite");
            using var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path};Pooling=False");
            con.Open();
            using var cmd = con.CreateCommand();
            var cols = "id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, special_foil, " +
                       "price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line, lang";
            var extra = ", set_type, cmc, reserved, legal, layout, border_color, full_art, frame_effects, game_changer, banned";
            cmd.CommandText = $"CREATE TABLE cards ({cols}{(newer ? extra : "")});" +
                $"INSERT INTO cards VALUES ('a', 'Sol Ring', 'cmm', 'Commander Masters', '400', '2023-08-04', '2015', 'nonfoil,foil', '', '', " +
                $"1.5, 3.0, NULL, '', 'uncommon', '', 'Artifact', 'en'{(newer ? ", 'masters', 1.0, 0, 'commander,vintage', 'normal', 'borderless', 0, 'showcase', 1, 'legacy'" : "")});";
            cmd.ExecuteNonQuery();
            return path;
        }
        string np = Make(true), op = Make(false);
        try
        {
            using (var cat = new Catalog.CardCatalog(np))
            {
                var f = BinSorter.Facts(cat.Get("a")!, 1.5m, "foil");
                Assert.Equal(1m, f.ManaValue);
                Assert.Equal(2023, f.ReleasedYear);
                Assert.Equal("masters", f.SetType);
                Assert.Contains("commander", f.Legal!);
                Assert.False(f.Reserved);
                Assert.True(f.GameChanger);
                Assert.Contains("legacy", f.Banned!);
                var s = Setup(9, new BinRule { Kind = RuleKind.Treatment, Treatments = ["borderless"], Also = [new BinCondition { Kind = RuleKind.Foil, Finishes = ["foil"] }] }, Everything);
                Assert.Equal(1, Bin(s, f));
                Assert.Equal(2, Bin(s, f with { Finish = "nonfoil" }));
            }
            using (var cat = new Catalog.CardCatalog(op))
            {
                var f = BinSorter.Facts(cat.Get("a")!, 1.5m, "nonfoil");
                Assert.Null(f.ManaValue);
                Assert.Null(f.GameChanger);
                Assert.Null(f.Legal);
                Assert.Equal(2, Bin(Setup(3, new BinRule { Kind = RuleKind.ManaValue, Max = 2 }, Everything), f));
            }
        }
        finally { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); File.Delete(np); File.Delete(op); }
    }

    /// <summary>Eric's setup: 1 = $5–10, 2 = over $10, 3 = LTR + LTC, 4–8 = everything else (shared), 9 = Flagged only.
    /// Same checks as the machine's test_everything_else_over_several_bins_and_flagged_only_end.</summary>
    [Fact]
    public void EverythingElseSharedOverSeveralBins()
    {
        var s = Setup(9, [new BinRule { Kind = RuleKind.Price, Min = 5, Max = 10 }, new BinRule { Kind = RuleKind.Price, Min = 10 },
                          new BinRule { Kind = RuleKind.Set, Sets = ["LTR", "LTC"] }, .. Enumerable.Range(0, 5).Select(_ => Everything.Clone())]);
        var bulk = C(price: 0.5m);
        SortContext Ctx(params (int Bin, int N)[] n) => new() { Counts = n.ToDictionary(x => x.Bin, x => x.N) };
        SortContext Full(params int[] b) => new() { Full = b.ToHashSet() };
        Assert.Equal(1, Bin(s, C(price: 7)));
        Assert.Equal(2, Bin(s, C(price: 25)));
        Assert.Equal(3, Bin(s, C(price: 1) with { SetCode = "ltc" }));
        Assert.Equal(4, Bin(s, bulk));
        Assert.Equal(4, Bin(s, bulk, Ctx((4, 300), (5, 0))));      // fills in order
        Assert.Equal(5, Bin(s, bulk, Full(4)));
        Assert.Equal(6, Bin(s, bulk, Full(4, 5, 7)));
        Assert.Equal(4, Bin(s, bulk, Full(4, 5, 6, 7, 8)));          // all full: the machine waits
        Assert.Contains("bins 4, 5, 6, 7, 8 fill in order", BinSorter.Choose(s, bulk).Reason);
        Assert.Equal(9, Bin(s, bulk with { Flagged = true }));
        Assert.Equal("Flagged", BinSorter.BinLabels(s)[8]);

        Assert.Equal(1, Bin(Setup(5, Everything), bulk, Ctx((1, 50))));
        var named = Setup(5, new BinRule { Kind = RuleKind.Anything, Name = "Bulk A" }, new BinRule { Kind = RuleKind.Anything, Name = "Bulk B" });
        Assert.Equal(2, Bin(named, bulk, Full(1)));
        var lots = Setup(5, new BinRule { Kind = RuleKind.Anything, Limit = 2 }, new BinRule { Kind = RuleKind.Anything, Limit = 2 });
        Assert.Equal(1, Bin(lots, bulk, Ctx((1, 1))));
        Assert.Equal(2, Bin(lots, bulk, Ctx((1, 2))));
        Assert.Equal("Flagged + everything else", BinSorter.BinLabels(lots)[4]);
    }

    /// <summary>The set picker's list: one row per set, newest first, tokens not counted; works on older catalogs too.</summary>
    [Fact]
    public void CatalogListsSetsNewestFirst()
    {
        string Make(bool newer)
        {
            var path = Path.Combine(Path.GetTempPath(), $"sets_{Guid.NewGuid():N}.sqlite");
            using var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path};Pooling=False");
            con.Open();
            using var cmd = con.CreateCommand();
            var cols = "id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, special_foil, " +
                       "price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line, lang";
            string Row(string id, string set, string setName, string date, string type, string layout) =>
                $"('{id}', 'Card {id}', '{set}', '{setName}', '1', '{date}', '2015', 'nonfoil', '', '', NULL, NULL, NULL, '', 'common', '', 'Creature', 'en'" +
                (newer ? $", '{type}', 1.0, 0, '', '{layout}', 'black', 0, '', 0, ''" : "") + ")";
            cmd.CommandText = $"CREATE TABLE cards ({cols}{(newer ? ", set_type, cmc, reserved, legal, layout, border_color, full_art, frame_effects, game_changer, banned" : "")});" +
                "INSERT INTO cards VALUES " + string.Join(", ",
                    Row("a", "ltr", "The Lord of the Rings: Tales of Middle-earth", "2023-06-23", "expansion", "normal"),
                    Row("b", "ltr", "The Lord of the Rings: Tales of Middle-earth", "2023-06-23", "expansion", "normal"),
                    Row("c", "ltr", "The Lord of the Rings: Tales of Middle-earth", "2023-06-23", "expansion", "token"),
                    Row("d", "hob", "The Hobbit", "2026-08-14", "expansion", "normal"),
                    Row("e", "m10", "Magic 2010", "2009-07-17", "core", "normal")) + ";";
            cmd.ExecuteNonQuery();
            return path;
        }
        string np = Make(true), op = Make(false);
        try
        {
            using (var cat = new Catalog.CardCatalog(np))
            {
                var sets = cat.Sets();
                Assert.Equal(["HOB", "LTR", "M10"], sets.Select(x => x.Code));
                Assert.Equal(2, sets[1].Cards);                     // the token doesn't count
                Assert.Equal("expansion", sets[1].Type);
                Assert.Equal("2023", sets[1].Year);
                Assert.Equal("The Hobbit", sets[0].Name);
            }
            using (var cat = new Catalog.CardCatalog(op))
            {
                var sets = cat.Sets();
                Assert.Equal(["HOB", "LTR", "M10"], sets.Select(x => x.Code));
                Assert.Equal("", sets[0].Type);
            }
        }
        finally { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); File.Delete(np); File.Delete(op); }
    }
}
