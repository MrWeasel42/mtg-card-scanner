using CardScanner.Core.Catalog;

namespace CardScanner.App;

/// <summary>
/// Every set in the card database, newest first, for the set pickers (bin rules, set lock). Loaded once when the
/// catalog loads. Matching works like the machine app's set picker: type a set code ("hob") or part of a name
/// ("ravni"); exact codes first, then codes that start with it, then names that contain it.
/// </summary>
public static class SetList
{
    private static IReadOnlyList<SetEntry> _all = [];
    private static Dictionary<string, SetEntry> _byCode = new(StringComparer.OrdinalIgnoreCase);

    public static IReadOnlyList<SetEntry> All => _all;

    /// <summary>The kinds of sets "Add every main set from 2025" picks (same list as the machine).</summary>
    public static readonly string[] MainTypes = ["core", "expansion", "masters", "draft_innovation", "commander", ""];

    public static void Load(CardCatalog catalog)
    {
        try { Use(catalog.Sets()); }
        catch (Exception ex) { Log.Error("Set list", ex); }
    }

    public static void Use(IReadOnlyList<SetEntry> sets)
    {
        _all = sets;
        var map = new Dictionary<string, SetEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in sets) map.TryAdd(s.Code, s);
        _byCode = map;
    }

    public static SetEntry? Get(string code) => _byCode.GetValueOrDefault(code.Trim());

    /// <summary>Up to <paramref name="limit"/> sets matching what was typed, skipping the ones already picked.</summary>
    public static List<SetEntry> Find(string text, IEnumerable<string>? skip = null, int limit = 8)
    {
        var q = (text ?? "").Trim();
        if (q.Length == 0) return [];
        var have = new HashSet<string>(skip ?? [], StringComparer.OrdinalIgnoreCase);
        int Rank(SetEntry s) =>
            s.Code.Equals(q, StringComparison.OrdinalIgnoreCase) ? 0
            : s.Code.StartsWith(q, StringComparison.OrdinalIgnoreCase) ? 1
            : s.Name.StartsWith(q, StringComparison.OrdinalIgnoreCase) ? 2 : 3;
        return _all.Where(s => !have.Contains(s.Code) &&
                               (s.Code.StartsWith(q, StringComparison.OrdinalIgnoreCase) ||
                                s.Name.Contains(q, StringComparison.OrdinalIgnoreCase)))
                   .OrderBy(Rank)            // stable: newest first within each rank
                   .Take(limit).ToList();
    }

    /// <summary>The main sets (core, expansion, masters, commander...) released in a year.</summary>
    public static IEnumerable<SetEntry> MainSetsFrom(int year) =>
        _all.Where(s => s.Year == year.ToString() && MainTypes.Contains(s.Type));

    /// <summary>Set codes typed or pasted as a list ("MH3, mh2 / TRK").</summary>
    public static List<string> SplitCodes(string? text) =>
        [.. (text ?? "").Split([',', ' ', ';', '/', '\n', '\r', '\t'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(c => c.ToUpperInvariant()).Distinct()];
}
