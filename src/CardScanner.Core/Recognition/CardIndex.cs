using System.Text;
using System.Text.RegularExpressions;
using CardScanner.Core.Catalog;
using Microsoft.Data.Sqlite;

namespace CardScanner.Core.Recognition;

/// <summary>Lightweight in-memory facts about every printing, for fast lookups while scanning.</summary>
public sealed record PrintingKey(string Id, string Name, string SetCode, string Number, string Layout,
    string SetType = "", string BorderColor = "", int ReleaseYear = 0, string Lang = "en")
{
    /// <summary>The promo pack version of a regular card: prints the same, plus the planeswalker stamp (see PromoTwin).</summary>
    public bool Stamped { get; init; }
    /// <summary>The frame's year ("1993", "1997", "2003", "2015", "future").</summary>
    public string Frame { get; init; } = "";
    public bool OldFrame => Frame is "1993" or "1997" or "";
    /// <summary>One of a few hundred, with its own number stamped on it: looks like the regular one otherwise.</summary>
    public bool Serialized { get; init; }

    /// <summary>Printings that are rarely what's being scanned: collector-only reprints (Collectors'
    /// Edition, World Championship decks, Pro Tour collector sets, oversized cards), the tiny Summer
    /// Magic print run (looks just like Revised) and the 1990s boxed reprints that copy core-set cards
    /// exactly (Anthologies, Battle Royale, Beatdown, Deckmasters), and serialized cards.</summary>
    public bool IsUnlikely => Serialized || SetType == "memorabilia" || UnlikelySets.Contains(SetCode);

    private static readonly HashSet<string> UnlikelySets = ["sum", "ath", "brb", "btd", "dkm"];
}

/// <summary>
/// In-memory index of every printing: by (normalised) card name, and by set code + collector number.
/// Name lookups tolerate OCR mistakes (fuzzy matching).
/// </summary>
public sealed partial class CardIndex
{
    private static readonly HashSet<string> NotRealCards = ["token", "double_faced_token", "emblem", "art_series"];

    private readonly Dictionary<string, List<PrintingKey>> _byName = new();
    private readonly Dictionary<string, List<PrintingKey>> _byCollector = new();
    private readonly Dictionary<string, PrintingKey> _byId = new();
    private readonly Dictionary<string, List<PrintingKey>> _bySet = new(StringComparer.OrdinalIgnoreCase);
    private readonly string[] _names;
    private readonly Dictionary<int, List<int>> _namesByLength = new();

    public int Count { get; }

    public CardIndex(string dbPath)
    {
        using var con = new SqliteConnection($"Data Source={dbPath};Mode=ReadOnly;Pooling=False");
        con.Open();
        bool hasLang;
        using (var info = con.CreateCommand())
        {
            info.CommandText = "SELECT 1 FROM pragma_table_info('cards') WHERE name = 'lang'";
            hasLang = info.ExecuteScalar() is not null;   // catalogs before Nov 2026 have no lang column
        }
        using var cmd = con.CreateCommand();
        cmd.CommandText = "SELECT id, name, set_code, collector_number, layout, set_type, border_color, released_at"
            + (hasLang ? ", lang" : ", 'en'") + ", promo_types, frame FROM cards";
        using var r = cmd.ExecuteReader();
        int n = 0;
        // The same few set codes, layouts, years and names come back 106,000 times: one copy of each in memory is enough
        var once = new Dictionary<string, string>();
        string Text(int col) { if (r.IsDBNull(col)) return ""; var s = r.GetString(col); return once.TryGetValue(s, out var had) ? had : once[s] = s; }
        while (r.Read())
        {
            var released = r.IsDBNull(7) ? "" : r.GetString(7);
            var p = new PrintingKey(r.GetString(0), Text(1), Text(2), Text(3), Text(4), Text(5), Text(6),
                released.Length >= 4 && int.TryParse(released[..4], out var y) ? y : 0,
                r.IsDBNull(8) ? "en" : Text(8))
            { Stamped = !r.IsDBNull(9) && r.GetString(9).Contains("stamped") && r.GetString(3).EndsWith('p') && PromoTwin.Printed(r.GetString(2), r.GetString(3)).Set != r.GetString(2),
              Serialized = !r.IsDBNull(9) && r.GetString(9).Contains("serialized"), Frame = Text(10) };
            n++;
            _byId[p.Id] = p;
            // Japanese printings carry their English name, but what's printed on them is Japanese: they're
            // found by collector line and picture, never by reading the name.
            if (!NotRealCards.Contains(p.Layout) && p.Lang == "en")
            {
                // A card can be found by its full name or by any of its faces ("A // B").
                foreach (var face in p.Name.Split(" // ").Append(p.Name).Distinct())
                {
                    var key = Normalize(face);
                    if (key.Length == 0) continue;
                    if (!_byName.TryGetValue(key, out var list)) _byName[key] = list = [];
                    list.Add(p);
                }
            }
            if (!_bySet.TryGetValue(p.SetCode, out var sl)) _bySet[p.SetCode] = sl = [];
            sl.Add(p);
            var ck = CollectorKey(p.SetCode, p.Number);
            if (!_byCollector.TryGetValue(ck, out var cl)) _byCollector[ck] = cl = [];
            cl.Add(p);
        }
        Count = n;
        _names = [.. _byName.Keys];
        for (int i = 0; i < _names.Length; i++)
        {
            int len = _names[i].Length;
            if (!_namesByLength.TryGetValue(len, out var l)) _namesByLength[len] = l = [];
            l.Add(i);
        }
    }

    public IEnumerable<PrintingKey> All => _byId.Values;
    public PrintingKey? ById(string id) => _byId.GetValueOrDefault(id);

    /// <summary>Every printing in a set (any case of the code).</summary>
    public IReadOnlyList<PrintingKey> PrintingsInSet(string setCode) => _bySet.TryGetValue(setCode, out var l) ? l : [];
    public bool HasSet(string setCode) => _bySet.ContainsKey(setCode);

    public IReadOnlyList<PrintingKey> PrintingsOfName(string normalizedName) =>
        _byName.TryGetValue(normalizedName, out var l) ? l : [];

    public IReadOnlyList<PrintingKey> PrintingsAt(string setCode, string number) =>
        _byCollector.TryGetValue(CollectorKey(setCode, number), out var l) ? l : [];

    /// <summary>Every version of a card that prints the same name, set code and number: the regular one, the promo pack one and
    /// the prerelease one. Only this one when there is no regular version.</summary>
    public IReadOnlyList<PrintingKey> Versions(PrintingKey p)
    {
        var (set, number) = PromoTwin.Printed(p.SetCode, p.Number);
        var plain = PrintingsAt(set, number).Where(x => x.Name == p.Name && x.Lang == p.Lang).ToList();
        if (plain.Count == 0) return [p];
        return [.. plain, .. PrintingsAt("p" + set, number + "p").Concat(PrintingsAt("p" + set, number + "s")).Where(x => x.Name == p.Name && x.Lang == p.Lang)];
    }

    /// <summary>Best-matching card name for some OCR text, with a 0..1 similarity score.</summary>
    public (string Name, double Score)? MatchName(string text, double minScore = 0.8)
    {
        var q = Normalize(text);
        if (q.Length < 3) return null;
        if (_byName.ContainsKey(q)) return (q, 1.0);
        string? best = null;
        double bestScore = minScore;
        // ratio = 2*LCS/(a+b) can only reach the threshold if the lengths are close enough.
        int minLen = (int)Math.Ceiling(q.Length * minScore / (2 - minScore));
        int maxLen = (int)Math.Floor(q.Length * (2 - minScore) / minScore);
        for (int len = minLen; len <= maxLen; len++)
        {
            if (!_namesByLength.TryGetValue(len, out var idxs)) continue;
            double upper = 2.0 * Math.Min(len, q.Length) / (len + q.Length);
            if (upper < bestScore) continue;
            foreach (var i in idxs)
            {
                double s = Similarity(q, _names[i]);
                if (s > bestScore) { bestScore = s; best = _names[i]; }
            }
        }
        return best is null ? null : (best, bestScore);
    }

    /// <summary>Same as rapidfuzz's fuzz.ratio / 100: 2 * LCS / (len a + len b).</summary>
    public static double Similarity(string a, string b)
    {
        if (a.Length == 0 && b.Length == 0) return 1;
        Span<int> prev = stackalloc int[b.Length + 1];
        Span<int> cur = stackalloc int[b.Length + 1];
        for (int i = 1; i <= a.Length; i++)
        {
            cur[0] = 0;
            for (int j = 1; j <= b.Length; j++)
                cur[j] = a[i - 1] == b[j - 1] ? prev[j - 1] + 1 : Math.Max(prev[j], cur[j - 1]);
            cur.CopyTo(prev);
        }
        return 2.0 * prev[b.Length] / (a.Length + b.Length);
    }

    /// <summary>Lowercase, "Æ" → "ae", accents and punctuation removed, single spaces.</summary>
    public static string Normalize(string s)
    {
        s = s.Replace("Æ", "Ae").Replace("æ", "ae").Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(s.Length);
        foreach (var ch in s)
        {
            if (char.GetUnicodeCategory(ch) == System.Globalization.UnicodeCategory.NonSpacingMark) continue;
            char c = char.ToLowerInvariant(ch);
            if (c is >= 'a' and <= 'z' or >= '0' and <= '9' or ' ') sb.Append(c);
        }
        return Spaces().Replace(sb.ToString(), " ").Trim();
    }

    public static string CollectorKey(string setCode, string number) =>
        setCode.ToLowerInvariant() + "|" + number.ToLowerInvariant().TrimStart('0');

    [GeneratedRegex(" {2,}")]
    private static partial Regex Spaces();
}
