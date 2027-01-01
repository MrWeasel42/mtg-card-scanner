using System.Reflection;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace CardScanner.Core.Collection;

/// <summary>Normal basic lands stay out of the collection: not in its list, count or value, and a session's basics aren't added to it.
/// Full arts and other special printings (not in app/js/basics_list.js), foils, marked ones and anything worth $1 or more are cards like any other.
/// The same rules as plainBasic in app/js/views_library.js and machine/sorter/basics.py: change them together. Cases: tools/app-check/basics_cases.json.</summary>
public static partial class BasicLands
{
    private static readonly string[] Names = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
    private const decimal Worth = 1;
    private static readonly Lazy<Dictionary<string, HashSet<string>>> Sets = new(Read);

    /// <summary>The collection lines that are normal basics (listed_basic: see Inventory).</summary>
    internal const string Sql = "(name IN ('Plains','Island','Swamp','Mountain','Forest') AND COALESCE(finish, 'nonfoil') IN ('', 'nonfoil') AND COALESCE(price, 0) < 1 " +
        "AND grade IS NULL AND COALESCE(altered, 0) = 0 AND COALESCE(misprint, 0) = 0 AND COALESCE(signed, 0) = 0 AND listed_basic(set_code, number))";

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
    public static bool IsPlain(string name, string? set, string? number, string? finish, decimal? price, bool special) =>
        Names.Contains(name) && finish is (null or "" or "nonfoil") && !special && (price ?? 0) < Worth && Listed(set, number);

    public static bool IsPlain(SessionCard c) =>
        c.Card is { } card && IsPlain(card.Name, card.SetCode, card.CollectorNumber, c.Finish, c.Price, c.Signed || c.Altered || c.Misprint);

    /// <summary>"36 basic lands"</summary>
    public static string Text(int n) => $"{n:N0} basic land{(n == 1 ? "" : "s")}";
}
