using System.Collections.Concurrent;
using System.Globalization;
using System.Text;

namespace CardScanner.Core.Catalog;

/// <summary>Finding cards by a typed name, forgiving about apostrophes, accents, spaces and small typing mistakes. The same
/// rules as machine/sorter/namesearch.py and nameRank / closeNames in app/js/cards.js: change them together. All three run
/// the cases in tools/app-check/typo_cases.json.</summary>
public static class NameSearch
{
    public const int NotInName = 7;

    /// <summary>A name's searchable forms. Norm: punctuation as spaces ("gaea s touch"). Tight: apostrophes dropped
    /// ("gaeas touch"). Runs: each face without spaces. Starts: the whole name without spaces, from each word on.</summary>
    private sealed record Forms(string Norm, string[] NormFaces, string Tight, string[] TightFaces, string[] Words, string[] Runs, string[] Starts);

    private static readonly ConcurrentDictionary<string, Forms> Known = new();

    private static Forms Of(string name) => Known.GetOrAdd(name, static n =>
    {
        var faces = n.Split(" // ");
        var tight = Tight(n);
        var words = tight.Split(' ');
        return new(Norm(n), [.. faces.Select(Norm)], tight, [.. faces.Select(Tight)], words, [.. faces.Select(f => Tight(f).Replace(" ", ""))],
            [.. words.Select((_, i) => string.Concat(words[i..]))]);
    });

    /// <summary>Lower case, accents off, punctuation as spaces: "Witch-king" → "witch king".</summary>
    private static string Norm(string s)
    {
        var sb = new StringBuilder();
        foreach (var ch in s.ToLowerInvariant().Replace("æ", "ae").Normalize(NormalizationForm.FormKD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
            if (ch is >= 'a' and <= 'z' or >= '0' and <= '9') sb.Append(ch);
            else if (sb.Length > 0 && sb[^1] != ' ') sb.Append(' ');
        }
        return sb.ToString().Trim();
    }

    private static string Tight(string s) => Norm(s.Replace("'", "").Replace("’", "").Replace("‘", ""));

    /// <summary>How well a card's name fits a search, best first: 0 the name, 1 one face of it, 2 starts with it as whole
    /// words, 3 starts with it, 4 whole words inside, 5 a word starts with it, 6 anywhere, 7 not in the name.</summary>
    public static int Rank(string name, string q)
    {
        var norm = Norm(q);
        if (norm.Length == 0) return NotInName;
        var tight = Tight(q);
        return Rank(Of(name), norm, tight, tight.Replace(" ", ""));
    }

    private static int Rank(Forms f, string norm, string tight, string run)
    {
        var best = Math.Min(Fit(norm, f.Norm, f.NormFaces), tight.Length == 0 ? NotInName : Fit(tight, f.Tight, f.TightFaces));
        if (best <= 1 || run.Length < 5) return best;
        return Math.Min(best, f.Starts[0] == run ? 0 : f.Runs.Contains(run) ? 1
            : f.Runs.Any(x => x.StartsWith(run, StringComparison.Ordinal)) ? 3
            : f.Starts.Any(x => x.StartsWith(run, StringComparison.Ordinal)) ? 5 : NotInName);
    }

    private static int Fit(string t, string full, string[] faces) =>
        full == t ? 0 : faces.Contains(t) ? 1
        : faces.Any(f => f.StartsWith(t + " ", StringComparison.Ordinal)) ? 2
        : faces.Any(f => f.StartsWith(t, StringComparison.Ordinal)) ? 3
        : $" {full} ".Contains($" {t} ", StringComparison.Ordinal) ? 4
        : $" {full}".Contains($" {t}", StringComparison.Ordinal) ? 5
        : full.Contains(t, StringComparison.Ordinal) ? 6 : NotInName;

    /// <summary>Alternate names printed on special versions, by printing: "ltc|358" → Barrow-Downs (really Bojuka Bog).
    /// Filled in when the card catalog loads; empty with catalogs from before Dec 2026.</summary>
    public static IReadOnlyDictionary<string, string> AltNames { get; set; } = new Dictionary<string, string>();
    public static string AltKey(string? setCode, string? number) => $"{setCode}|{number}".ToLowerInvariant();
    public static string AltOf(string? setCode, string? number) => AltNames.GetValueOrDefault(AltKey(setCode, number), "");

    /// <summary>Rank by the card's real name or the alternate one printed on it, whichever fits better.</summary>
    public static int CardRank(string name, string? setCode, string? number, string q) =>
        AltOf(setCode, number) is { Length: > 0 } alt ? Math.Min(Rank(name, q), Rank(alt, q)) : Rank(name, q);

    /// <summary>The names that have the typed text in them, best match first (then shortest).</summary>
    public static List<string> Find(string q, IEnumerable<string> names, int limit = 30)
    {
        var norm = Norm(q);
        if (norm.Length == 0) return [];
        var tight = Tight(q);
        var run = tight.Replace(" ", "");
        return [.. names.Select(n => (Rank: Rank(Of(n), norm, tight, run), Name: n)).Where(x => x.Rank < NotInName)
            .OrderBy(x => x.Rank).ThenBy(x => x.Name.Length).ThenBy(x => x.Name, StringComparer.Ordinal).Take(limit).Select(x => x.Name)];
    }

    /// <summary>Printings whose alternate name fits the text better than the card's real name does, best first.</summary>
    public static List<AltName> FindAlts(string q, IEnumerable<AltName> alts) =>
        [.. alts.Select(a => (Rank: Rank(a.Alt, q), Alt: a)).Where(x => x.Rank < Rank(x.Alt.Name, q)).OrderBy(x => x.Rank).Select(x => x.Alt)];

    /// <summary>Names that almost match typed text, closest first, for when nothing has it as typed: "gaeas youch" → Gaea's
    /// Touch. Every typed word must be in the name with at most 1 mistake (2 from 8 letters on, none under 3). Empty when
    /// some name does match as typed.</summary>
    public static List<string> Close(string q, IReadOnlyCollection<string> names, int limit = 30)
    {
        var typed = Tight(q);
        var words = typed.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length == 0 || Norm(q).Length < 3 || Find(q, names, 1).Count > 0) return [];
        const double no = 9;
        var known = words.Select(_ => new Dictionary<string, double>()).ToArray();
        double Cost(int i, string x)
        {
            if (known[i].TryGetValue(x, out var c)) return c;
            var w = words[i];
            var max = w.Length >= 8 ? 2 : w.Length >= 4 || (w.Length == 3 && words.Length > 1 && w[0] == x[0]) ? 1 : 0;
            c = x == w ? 0 : x.StartsWith(w, StringComparison.Ordinal) ? 0.1 : max > 0 ? Typos(w, x, max) : no;
            if (c > max && max > 0 && i == words.Length - 1 && x.Length > w.Length) c = Typos(w, x[..w.Length], max) + 0.5;   // still typing the last word
            return known[i][x] = c > max + 0.5 ? no : c;
        }
        var hits = new List<(double Cost, string Name)>();
        foreach (var n in names)
        {
            double sum = 0;
            for (var i = 0; i < words.Length && sum < no; i++) sum += Of(n).Words.Where(x => x.Length > 0).Select(x => Cost(i, x)).DefaultIfEmpty(no).Min();
            if (sum <= (words.Length > 2 ? 3 : 2.5)) hits.Add((sum, n));
        }
        if (hits.Count == 0)                                              // spaces in the wrong place too: "lightnigbolt"
        {
            var run = string.Concat(words);
            var max = run.Length > 8 ? 2 : run.Length > 5 ? 1 : 0;
            if (max > 0)
                foreach (var n in names)
                    if (Of(n).Runs.Min(x => Typos(run, x, max)) is var c && c <= max) hits.Add((c, n));
        }
        if (hits.Count == 0) return [];
        var best = hits.Min(x => x.Cost);
        return [.. hits.Where(x => x.Cost <= best + 1).OrderBy(x => x.Cost).ThenBy(x => Math.Abs(Of(x.Name).Tight.Length - typed.Length))
            .ThenBy(x => x.Name, StringComparer.Ordinal).Take(limit).Select(x => x.Name)];
    }

    /// <summary>Typing mistakes between two words: letters missing, added, wrong, or two swapped. Stops counting past max.</summary>
    private static int Typos(string a, string b, int max)
    {
        if (Math.Abs(a.Length - b.Length) > max) return max + 1;
        int[] before = [], last = [.. Enumerable.Range(0, b.Length + 1)];
        for (var i = 1; i <= a.Length; i++)
        {
            var row = new int[b.Length + 1];
            var low = row[0] = i;
            for (var j = 1; j <= b.Length; j++)
            {
                var v = Math.Min(Math.Min(last[j], row[j - 1]) + 1, last[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) v = Math.Min(v, before[j - 2] + 1);
                row[j] = v;
                low = Math.Min(low, v);
            }
            if (low > max) return max + 1;
            (before, last) = (last, row);
        }
        return last[b.Length];
    }
}
