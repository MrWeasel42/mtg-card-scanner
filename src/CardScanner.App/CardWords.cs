using CardScanner.Core.Catalog;

namespace CardScanner.App;

/// <summary>
/// Card names and card types for the type-ahead boxes (<see cref="Views.SuggestBox"/>). Loaded once when the catalog
/// loads. Matching works like the machine app's: what starts with the text first (shortest first), then what contains it.
/// </summary>
public static class CardWords
{
    public static IReadOnlyList<string> Names { get; private set; } = [];
    public static IReadOnlyList<string> Types { get; private set; } = [];

    public static void Load(CardCatalog catalog)
    {
        try { Use(catalog.AllNames(), catalog.TypeWords()); }
        catch (Exception ex) { Log.Error("Card names", ex); }
    }

    public static void Use(IReadOnlyList<string> names, IReadOnlyList<string> types) => (Names, Types) = (names, types);

    /// <summary>Names need two letters typed: one letter would match half the game.</summary>
    public static List<string> FindNames(string text, int limit = 10) => text.Trim().Length < 2 ? []
        : Find(Names, text, limit) is { Count: > 0 } hits ? hits
        : NameSearch.Find(text, Names, limit) is { Count: > 0 } loose ? loose      // typed without its apostrophe or accents
        : NameSearch.Close(text, Names, limit);                                   // or misspelled
    public static List<string> FindTypes(string text, int limit = 10) => Find(Types, text, limit);

    private static List<string> Find(IReadOnlyList<string> all, string text, int limit)
    {
        var q = text.Trim();
        if (q.Length == 0) return [];
        return [.. all.Where(w => w.Contains(q, StringComparison.OrdinalIgnoreCase))
                      .OrderBy(w => w.StartsWith(q, StringComparison.OrdinalIgnoreCase) ? 0 : 1).ThenBy(w => w.Length).ThenBy(w => w, StringComparer.Ordinal)
                      .Take(limit)];
    }
}
