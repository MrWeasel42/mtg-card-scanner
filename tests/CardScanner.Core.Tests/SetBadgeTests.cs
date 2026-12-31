using System.Runtime.CompilerServices;
using System.Text.Json;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>Set badges count the same as in the web app: both run tools/app-check/badge_cases.json.</summary>
public class SetBadgeTests
{
    private static JsonElement Cases([CallerFilePath] string here = "") =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "tools", "app-check", "badge_cases.json"))).RootElement;
    private static List<string> Words(JsonElement c, string name) => [.. c.GetProperty(name).EnumerateArray().Select(x => x.GetString()!)];

    private static SessionCard Card(string set, string number, string finish) => new()
        { Card = new CardInfo(set + number, set + number, set, "Set " + set, number, "2020-01-01", "2015", "nonfoil,foil", "", "", 1m, null, null, "", "common", "", "Creature"), Finish = finish, Price = 1m };

    [Fact]
    public void Same_as_the_web_app()
    {
        var c = Cases();
        var file = Path.Combine(Path.GetTempPath(), "badges-" + Guid.NewGuid().ToString("N") + ".sqlite");
        using var inv = new Inventory(file);
        inv.Commit([.. c.GetProperty("own").EnumerateArray().Select(o => Card(o[0].GetString()!, o[1].GetString()!, o[2].GetString()!))], "s", "S", "", "", "");
        var rules = new SetBadges(c.GetProperty("data").GetRawText());
        var own = inv.OwnedPrints();
        var all = rules.All(own, "2026-12-31");
        Assert.Equal(Words(c, "want").Order(StringComparer.Ordinal), all.Select(b => $"{b.Code} {b.Key} {b.Have}/{b.Need}{(b.Done ? " done" : "")}").Order(StringComparer.Ordinal));
        Assert.Equal(Words(c, "earned"), SetBadges.Earned(all).Select(b => b.Code + " " + b.Key));
        Assert.Equal(Words(c, "next"), SetBadges.Next(all, 12).Select(b => b.Code + " " + b.Key));
        Assert.Equal("Set STAR", inv.SetNames()["STAR"]);
    }

    [Fact]
    public void Want_lists_do_not_count()
    {
        using var inv = new Inventory(Path.Combine(Path.GetTempPath(), "badges-" + Guid.NewGuid().ToString("N") + ".sqlite"));
        inv.SaveCloudFolders([new CloudFolder("1", "Wants", "list", false), new CloudFolder("2", "Red box", "box", false)]);
        inv.Commit([Card("AAA", "1", "nonfoil")], "s", "S", "", "Wants", "");
        inv.Commit([Card("AAA", "2", "nonfoil")], "t", "T", "", "Red box", "");
        Assert.Equal(["2"], inv.OwnedPrints()["AAA"].Keys);
    }

    [Fact]
    public void The_list_in_the_app_has_every_set()
    {
        var rules = SetBadges.BuiltIn();
        Assert.True(rules.Sets > 300);
        Assert.Equal(["main", "mainf", "art", "artf", "show", "special", "serial"], rules.Of("LTR", new Dictionary<string, bool>(), "2026-12-31").Select(b => b.Key));
        Assert.Equal(281, rules.Of("LTR", new Dictionary<string, bool>(), "2026-12-31")[0].Need);
    }
}
