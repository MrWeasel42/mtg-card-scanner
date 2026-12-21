using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using Xunit;

namespace CardScanner.Core.Tests;

public class PacksAndLockTests
{
    [Fact]
    public void List_reprints_belong_to_a_locked_list()          // same cases as machine/sorter/test_identify.py
    {
        var real = new HashSet<(string, string)> { ("mh2", "12"), ("mh2", "267"), ("plst", "mh2-12"), ("ltr", "5") };
        string? Outside(string[] locked, string set, string number) =>
            Recognizer.SetOutsideLock(new HashSet<string>(locked), [set], [number], (s, n) => real.Contains((s, n)));
        Assert.Null(Outside(["ltr", "plst"], "mh2", "12"));                 // its List reprint is locked
        Assert.Equal("mh2", Outside(["ltr", "plst"], "mh2", "267"));        // not on The List
        Assert.Equal("mh2", Outside(["ltr"], "mh2", "12"));                 // The List isn't locked
        Assert.Null(Outside(["ltr"], "ltr", "5"));
    }

    [Fact]
    public void Packs_use_each_copy_once_and_share_out_the_rares()
    {
        static (PackCard, int) Line(string name, string rarity, decimal price, int qty) => (new PackCard(name, "tst", "1", rarity, price, ""), qty);
        var made = PackBuilder.Build([Line("Big", "mythic", 40, 1), Line("Mid", "rare", 10, 2), Line("Low", "rare", 1, 1),
                                      Line("Common", "common", 0.1m, 5), Line("Unc", "uncommon", 0.2m, 1)],
                                     2, new PackRecipe(2, 1, 2, 1), new Random(1));
        Assert.Equal([["Big", "Low"], ["Mid", "Mid"]], made.Packs.Select(p => p.Cards.Take(2).Select(c => c.Name).ToArray()).ToArray());
        var all = made.Packs.SelectMany(p => p.Cards).GroupBy(c => c.Name).ToDictionary(g => g.Key, g => g.Count());
        Assert.Equal((5, 1), (all["Common"], all["Unc"]));
        Assert.Equal(new Dictionary<string, int> { ["uncommon"] = 1, ["any"] = 1 }, made.Short);
    }

    [Fact]
    public void Packs_leave_deck_boxes_alone_unless_asked()
    {
        var path = Path.Combine(Path.GetTempPath(), "packs-" + Guid.NewGuid().ToString("N") + ".sqlite");
        using var inv = new Inventory(path);
        foreach (var box in new[] { "Shelf", "My deck" })
            inv.Commit([new SessionCard { Scan = 1, Verdict = "ok", Price = 1, Card = new CardInfo($"id {box}", $"In {box}", "tst", "Test", "1", "2009-07-17", "2003",
                "nonfoil", "", "", 1, 2, null, "", "common", "R", "Instant") }], "s " + box, "Box", "", box, "");
        inv.SaveCloudFolders([new CloudFolder("1", "My deck", "deckbox", false), new CloudFolder("2", "Shelf", "box", false)]);
        Assert.Equal(["In Shelf"], inv.PackLines(new InventoryFilter()).Select(l => l.Card.Name));
        Assert.Equal(["In My deck"], inv.PackLines(new InventoryFilter { Location = "My deck" }).Select(l => l.Card.Name));
    }
}
