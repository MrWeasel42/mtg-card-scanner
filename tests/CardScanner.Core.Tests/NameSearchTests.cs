using System.Runtime.CompilerServices;
using System.Text.Json;
using CardScanner.Core.Catalog;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>The search cases the web app and the sorter run too (tools/app-check/typo_cases.json).</summary>
public class NameSearchTests
{
    private static JsonElement Cases([CallerFilePath] string here = "") =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "tools", "app-check", "typo_cases.json"))).RootElement;

    [Fact]
    public void Apostrophes_accents_and_spaces_dont_matter()
    {
        foreach (var c in Cases().GetProperty("ranks").EnumerateArray())
            Assert.True(NameSearch.Rank(c[1].GetString()!, c[0].GetString()!) == c[2].GetInt32(), $"{c[0]} / {c[1]}: {NameSearch.Rank(c[1].GetString()!, c[0].GetString()!)}");
    }

    /// <summary>Barrow-Downs is the name printed on the LTC Bojuka Bog. Same as test_alternate_names (sorter).</summary>
    [Fact]
    public void Alternate_names_find_their_printings()
    {
        var path = Path.Combine(Path.GetTempPath(), $"alt_{Guid.NewGuid():N}.sqlite");
        using (var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path};Pooling=False"))
        {
            con.Open();
            using var cmd = con.CreateCommand();
            string Row(string id, string name, string set, string no, string alt) =>
                $"INSERT INTO cards VALUES ('{id}', '{name}', '{set}', '{set}', '{no}', '2023-06-23', '2015', 'nonfoil', '', '', 1, 2, NULL, '', 'rare', '', 'Land', 'en', {(alt == "" ? "NULL" : $"'{alt}'")});";
            cmd.CommandText = "CREATE TABLE cards (id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, special_foil, " +
                "price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line, lang, flavor_name);" +
                Row("p358", "Bojuka Bog", "ltc", "358", "Barrow-Downs") + Row("p388", "Bojuka Bog", "ltc", "388", "Barrow-Downs") +
                Row("std", "Bojuka Bog", "fdc", "296", "") + Row("fog", "Fog on the Barrow-Downs", "ltr", "16", "");
            cmd.ExecuteNonQuery();
        }
        var before = NameSearch.AltNames;
        try
        {
            using var cat = new CardCatalog(path);
            foreach (var q in new[] { "barrow dow", "Barrow-Downs", "barow downs" })
                Assert.Equal(["fog", "p358", "p388"], cat.SearchNames(q).Select(c => c.Id).Order());
            Assert.Equal(["p358", "p388"], cat.SearchNames("barrow downs").Take(2).Select(c => c.Id).Order());
            Assert.Single(cat.SearchNames("bojuka"));
            Assert.Equal(0, NameSearch.CardRank("Bojuka Bog", "LTC", "358", "barrow downs"));
            Assert.Equal(NameSearch.NotInName, NameSearch.CardRank("Bojuka Bog", "FDC", "296", "barrow downs"));
            using var inv = new Collection.Inventory(":memory:");
            inv.Commit([.. cat.PrintingsOf("Bojuka Bog").Select(c => new Collection.SessionCard { Card = c, Price = 1 })], "s", "S", "", "");
            foreach (var q in new[] { "barrow dow", "barow downs" })
                Assert.Equal(["358", "388"], inv.Query(new Collection.InventoryFilter { Text = q }).Items.Select(x => x.Number).Order());
            Assert.Equal(3, inv.Query(new Collection.InventoryFilter { Text = "bojuka" }).Items.Count);
        }
        finally { NameSearch.AltNames = before; File.Delete(path); }
    }

    [Fact]
    public void Misspelled_names_find_the_closest_cards()
    {
        string[] names = [.. Cases().GetProperty("names").EnumerateArray().Select(x => x.GetString()!)];
        foreach (var c in Cases().GetProperty("close").EnumerateArray())
        {
            string[] want = [.. c[1].EnumerateArray().Select(x => x.GetString()!)];
            Assert.Equal(want, NameSearch.Close(c[0].GetString()!, names).Take(Math.Max(1, want.Length)));
        }
    }
}
