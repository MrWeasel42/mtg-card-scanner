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
