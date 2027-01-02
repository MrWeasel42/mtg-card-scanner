using System.Globalization;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace CardScanner.Core.Collection;

/// <summary>The two amounts that decide which basic lands count, set in the web app and synced. 0 counts them all.</summary>
/// <param name="Over">A normal basic counts when it's worth more than this.</param><param name="Art">The same for the other printings: full arts.</param>
public sealed record BasicRule(decimal Over, decimal Art)
{
    public static BasicRule Usual { get; } = new(0.5m, 0);

    /// <summary>From the cloud's row (its "data"); what's missing or odd is the usual amount.</summary>
    internal static BasicRule From(JsonObject? data)
    {
        decimal Amount(string key, decimal usual) => data?[key] is JsonValue v && v.GetValueKind() == JsonValueKind.Number && v.GetValue<JsonElement>().TryGetDecimal(out var d) && d >= 0 ? d : usual;
        return new(Amount("over", Usual.Over), Amount("art", Usual.Art));
    }

    internal string Save() => string.Create(CultureInfo.InvariantCulture, $"{Over}|{Art}");
    internal static BasicRule Load(string saved) =>
        saved.Split('|') is [var o, var a] && decimal.TryParse(o, NumberStyles.Number, CultureInfo.InvariantCulture, out var over) && decimal.TryParse(a, NumberStyles.Number, CultureInfo.InvariantCulture, out var art) ? new(over, art) : Usual;
}

/// <summary>Cheap basic lands stay out of the collection: not in its list, count or value, and a session's cheap basics aren't added to it.
/// A normal basic (in app/js/basics_list.js) goes by BasicRule.Over, any other printing by BasicRule.Art. The art picks the amount, foil or not,
/// and the price is that copy's own. No price known and marked ones always count.
/// The same rules as offBasic in app/js/views_library.js and machine/sorter/basics.py: change them together. Cases: tools/app-check/basics_cases.json.</summary>
public static partial class BasicLands
{
    private static readonly string[] Names = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
    private static readonly Lazy<Dictionary<string, HashSet<string>>> Sets = new(Read);

    /// <summary>The collection lines that stay out (listed_basic: see Inventory). Never NULL: a line without a price isn't one.</summary>
    internal static string Sql(BasicRule r) => string.Create(CultureInfo.InvariantCulture,
        $"(name IN ('Plains','Island','Swamp','Mountain','Forest') AND COALESCE(price, 1e9) <= CASE WHEN listed_basic(set_code, number) THEN {(r.Over > 0 ? r.Over : -1)} ELSE {(r.Art > 0 ? r.Art : -1)} END " +
        $"AND grade IS NULL AND COALESCE(altered, 0) = 0 AND COALESCE(misprint, 0) = 0 AND COALESCE(signed, 0) = 0)");

    private static Dictionary<string, HashSet<string>> Read()
    {
        using var s = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("basics_list.js")!);
        var text = s.ReadToEnd();
        int from = text.IndexOf("= {", StringComparison.Ordinal) + 2;
        using var d = JsonDocument.Parse(text[from..(text.LastIndexOf('}') + 1)]);
        return d.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString()!.Split(',').SelectMany(Numbers).ToHashSet());
    }

    private static IEnumerable<string> Numbers(string part) =>
        Range().Match(part) is { Success: true } m && int.Parse(m.Groups[1].Value) is var a ? Enumerable.Range(a, int.Parse(m.Groups[2].Value) - a + 1).Select(n => n.ToString()) : [part];

    [GeneratedRegex(@"^(\d+)-(\d+)$")] private static partial Regex Range();

    /// <summary>Is this printing on the list of normal basics?</summary>
    public static bool Listed(string? set, string? number) =>
        Sets.Value.TryGetValue((set ?? "").ToUpperInvariant(), out var have) && have.Contains((number ?? "").ToLowerInvariant());

    /// <summary>special: signed, altered, misprint or graded.</summary>
    public static bool StaysOut(string name, string? set, string? number, decimal? price, bool special, BasicRule rule) =>
        Names.Contains(name) && !special && (Listed(set, number) ? rule.Over : rule.Art) is > 0 and var top && price <= top;

    public static bool StaysOut(SessionCard c, BasicRule rule) =>
        c.Card is { } card && StaysOut(card.Name, card.SetCode, card.CollectorNumber, c.Price, c.Signed || c.Altered || c.Misprint, rule);

    /// <summary>"36 basic lands"</summary>
    public static string Text(int n) => $"{n:N0} basic land{(n == 1 ? "" : "s")}";
}
