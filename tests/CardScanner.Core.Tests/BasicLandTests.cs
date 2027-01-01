using System.Runtime.CompilerServices;
using System.Text.Json;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>Normal basic lands stay out of the collection the same way in every app: all run tools/app-check/basics_cases.json.</summary>
public class BasicLandTests
{
    private static JsonElement Cases([CallerFilePath] string here = "") =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "tools", "app-check", "basics_cases.json"))).RootElement;

    [Fact]
    public void Same_cases_as_the_web_app()
    {
        foreach (var c in Cases().EnumerateArray())
            Assert.True(c[7].GetBoolean() == BasicLands.IsPlain(c[1].GetString()!, c[2].GetString(), c[3].GetString(), c[4].GetString(),
                c[5].ValueKind == JsonValueKind.Null ? null : c[5].GetDecimal(), c[6].GetBoolean()), c[0].GetString());
    }

    [Fact]
    public void A_sessions_basics_are_left_out_except_in_a_decks_box()
    {
        var file = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".sqlite");
        try
        {
            using var inv = new Inventory(file);
            inv.SaveCloudFolders([new CloudFolder("b", "Eluge", "deckbox", false)]);
            SessionCard Land(string number, decimal price) => new() { Card = new CardInfo("dmu" + number, "Island", "dmu", "Dominaria United", number, "2022-09-09", "2015", "nonfoil,foil", "", "", price, null, null, "", "common", "", "Basic Land — Island"), Finish = "nonfoil", Price = price, Verdict = "ok" };
            List<SessionCard> Scans() => [Land("265", 0.2m), Land("265", 0.2m), Land("9999", 0.2m), Land("266", 2m)];
            var cards = Scans();
            Assert.Equal(new CommitResult(2, 0, 2), inv.Commit(cards, "s", "S"));
            Assert.Equal(new CommitResult(0, 0, 2), inv.Commit(cards, "s", "S"));          // twice is safe
            Assert.Equal(2, inv.Query(new()).Cards);
            Assert.Equal(new CommitResult(4, 0), inv.Commit(Scans(), "t", "T", location: "Eluge"));
            Assert.Equal(4, inv.Query(new() { Location = "Eluge" }).Cards);
            Assert.Equal(4, inv.Query(new()).Cards);
        }
        finally { File.Delete(file); }
    }
}
