using System.Reflection;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace CardScanner.Core.Collection;

/// <summary>One badge of a set with the progress on it. Key: main, mainf (all foil), art, artf, show, special, serial.</summary>
public sealed record SetBadge(string Code, string Key, int Need, int Have, bool Done, bool Soon)
{
    public int Missing => Need - Have;
    private bool Rings => Key == "special" && Code == "LTR";
    public string Name => Rings ? "Posters & surge foils" : Key switch
    {
        "main" => "Main set", "mainf" => "Main set, foil", "art" => "Extended & full art", "artf" => "Extended & full art, foil",
        "show" => "Showcase", "special" => "Special foils", _ => "Serialized",
    };
    public string What => Rings ? "Every movie poster and surge foil card" : Key switch
    {
        "main" => "Every main numbered card", "mainf" => "Every main numbered card, in foil", "art" => "Every extended, borderless and full art card",
        "artf" => "Every extended, borderless and full art card, in foil", "show" => "Every showcase card", "special" => "Every card that only comes in a special foil", _ => "Every serialized card",
    };
}

/// <summary>
/// Set badges, counted exactly as the web app does (Badges in app/js/badges.js, change together; both run the cases in
/// tools/app-check/badge_cases.json) from the same list of what each badge needs (app/data/setbadges.json).
/// </summary>
public sealed partial class SetBadges
{
    private static readonly string[] Order = ["main", "mainf", "art", "artf", "show", "special", "serial"];
    private static readonly string[] Best = ["serial", "artf", "mainf", "special", "show", "art", "main"];

    /// <param name="Never">For a foil badge, the numbers that have no foil version (a normal one counts); null for the others.</param>
    private sealed record Level(string Key, List<string> Need, HashSet<string>? Never);
    private sealed record Plan(string Released, List<Level> Levels, HashSet<string> All);
    private readonly Dictionary<string, JsonElement> _data;
    private readonly Dictionary<string, Plan?> _plans = [];

    public SetBadges(string json)
    {
        using var d = JsonDocument.Parse(json);
        _data = d.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.Clone());
    }

    /// <summary>The list this version came with, for before the first download.</summary>
    public static SetBadges BuiltIn()
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("setbadges.json")!;
        return new SetBadges(new StreamReader(s).ReadToEnd());
    }

    public int Sets => _data.Count;

    [GeneratedRegex(@"^(\d+)-(\d+)$")] private static partial Regex Range();

    /// <summary>"1-3,7a" → 1, 2, 3, 7a. A few promos are really numbered "2027-10": never a range, it counts down.</summary>
    internal static List<string> Numbers(string text)
    {
        var list = new List<string>();
        foreach (var x in text.Split(',', StringSplitOptions.RemoveEmptyEntries))
            if (Range().Match(x) is { Success: true } m && int.Parse(m.Groups[1].Value) is var a && int.Parse(m.Groups[2].Value) is var b && b > a)
                for (int n = a; n <= b; n++) list.Add(n.ToString());
            else list.Add(x);
        return list;
    }

    private Plan? PlanOf(string code)
    {
        if (_plans.TryGetValue(code, out var known)) return known;
        Plan? plan = null;
        if (_data.TryGetValue(code, out var d))
        {
            plan = new Plan(d[0].GetString() ?? "", [], []);
            foreach (var p in d[1].EnumerateObject())
            {
                var need = Numbers(p.Value[0].GetString() ?? "");
                plan.All.UnionWith(need);
                plan.Levels.Add(new Level(p.Name, need, null));
                if (p.Value[2].GetInt32() != 0) plan.Levels.Add(new Level(p.Name + "f", need, [.. Numbers(p.Value[1].GetString() ?? "")]));
            }
            plan.Levels.Sort((a, b) => Array.IndexOf(Order, a.Key) - Array.IndexOf(Order, b.Key));
        }
        return _plans[code] = plan;
    }

    /// <summary>A set's badges. own: number (lower case) → whether one of them is foil. today: yyyy-MM-dd.</summary>
    public List<SetBadge> Of(string code, IReadOnlyDictionary<string, bool> own, string today)
    {
        if (PlanOf(code) is not { } plan) return [];
        bool soon = plan.Released.Length > 0 && string.CompareOrdinal(plan.Released, today) > 0;       // not out yet: can't be finished
        var have = new Dictionary<string, bool>(own);
        // foils that older sets numbered with a star (7ED 1★) are the foil of the plain number
        foreach (var n in own.Keys) if (n.EndsWith('★') && !plan.All.Contains(n)) have[n[..^1]] = true;
        return [.. plan.Levels.Select(l =>
        {
            int got = l.Need.Count(n => have.TryGetValue(n, out var foil) && (l.Never is null || foil || l.Never.Contains(n)));
            return new SetBadge(code, l.Key, l.Need.Count, got, got == l.Need.Count && !soon, soon);
        })];
    }

    /// <summary>Every badge of every set with a card in the collection.</summary>
    public List<SetBadge> All(IReadOnlyDictionary<string, Dictionary<string, bool>> own, string today) => [.. own.SelectMany(s => Of(s.Key, s.Value, today))];

    /// <summary>The finished ones, best first.</summary>
    public static List<SetBadge> Earned(IEnumerable<SetBadge> all) => [.. all.Where(b => b.Done).OrderBy(b => Array.IndexOf(Best, b.Key)).ThenByDescending(b => b.Need).ThenBy(b => b.Code, StringComparer.Ordinal)];

    /// <summary>The ones nearest to done, one per set.</summary>
    public static List<SetBadge> Next(IEnumerable<SetBadge> all, int count) =>
        [.. all.Where(b => b is { Done: false, Soon: false, Have: > 0 }).OrderByDescending(b => (double)b.Have / b.Need).ThenBy(b => b.Missing).ThenBy(b => b.Code, StringComparer.Ordinal).ThenBy(b => Array.IndexOf(Order, b.Key)).DistinctBy(b => b.Code).Take(count)];
}

public sealed partial class Inventory
{
    /// <summary>What is owned, for set badges: set (upper case) → number (lower case) → whether one is foil. Cards on want lists don't count.</summary>
    public Dictionary<string, Dictionary<string, bool>> OwnedPrints()
    {
        var wanted = Binders().GroupBy(b => b.Name.Trim(), StringComparer.OrdinalIgnoreCase).Where(g => g.All(b => b.Kind is "list" or "wishlist")).Select(g => g.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var own = new Dictionary<string, Dictionary<string, bool>>();
        using var c = Command("SELECT set_code, number, location, finish FROM items WHERE set_code != '' AND number != ''", []);
        using var r = c.ExecuteReader();
        while (r.Read())
        {
            if (wanted.Contains(Str(r, 2).Trim())) continue;
            string code = Str(r, 0).ToUpperInvariant(), n = Str(r, 1).ToLowerInvariant();
            if (!own.TryGetValue(code, out var set)) own[code] = set = [];
            set[n] = set.GetValueOrDefault(n) || Str(r, 3) is not ("" or "nonfoil");
        }
        return own;
    }

    /// <summary>Set code (upper case) → its name, for the sets in the collection.</summary>
    public Dictionary<string, string> SetNames()
    {
        var names = new Dictionary<string, string>();
        using var c = Command("SELECT upper(set_code), max(set_name) FROM items WHERE set_name != '' GROUP BY 1", []);
        using var r = c.ExecuteReader();
        while (r.Read()) names[Str(r, 0)] = Str(r, 1);
        return names;
    }
}
