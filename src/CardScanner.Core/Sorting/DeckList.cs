using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace CardScanner.Core.Sorting;

/// <summary>One line of a deck list: how many copies of a card, and (if the list says) which printing.</summary>
public sealed record DeckEntry(string Name, int Qty, string? SetCode = null, string? Number = null)
{
    /// <summary>Does this card (as scanned) fill this line? Name always has to fit (a double-faced card matches
    /// on either face or the full name). With <paramref name="exact"/> the printing has to fit too, for the lines
    /// that name one: set code, and collector number when the list gives it.</summary>
    public bool Matches(CardFacts c, bool exact)
    {
        if (!DeckList.SameCard(Name, c.Name)) return false;
        if (!exact || SetCode is null) return true;
        if (!SetCode.Equals(c.SetCode, StringComparison.OrdinalIgnoreCase)) return false;
        return Number is null || DeckList.SameNumber(Number, c.CollectorNumber);
    }
}

/// <summary>Reads a pasted deck list: "4 Lightning Bolt", "4x Lightning Bolt (M11) 149", "1 Sol Ring *F*", a bare
/// card name (= 1 copy), MTG Arena / Moxfield / ManaBox / MTGO text exports. Section headers (Deck, Commander,
/// Sideboard) are skipped; everything is counted, sideboard and commander included. A "Maybeboard" header ends the
/// list. Lines starting with // or # are comments.</summary>
public static class DeckList
{
    private static readonly Regex Line = new(
        @"^\s*(?:(?<qty>\d+)\s*[xX]?\s+)?(?<name>.+?)\s*(?:\((?<set>[A-Za-z0-9]{2,6})\)\s*(?<num>[A-Za-z0-9\-★]+)?)?\s*(?:\*[A-Za-z]\*)?\s*$",
        RegexOptions.Compiled);
    private static readonly HashSet<string> Headers = new(StringComparer.OrdinalIgnoreCase)
        { "deck", "main", "maindeck", "mainboard", "commander", "companion", "sideboard", "side", "about", "name" };

    public static List<DeckEntry> Parse(string? text)
    {
        var merged = new List<DeckEntry>();
        if (string.IsNullOrWhiteSpace(text)) return merged;
        foreach (var raw in text.Split('\n'))
        {
            var s = raw.Trim().TrimEnd('\r');
            if (s.Length == 0 || s.StartsWith("//") || s.StartsWith('#')) continue;
            if (s.TrimEnd(':').Equals("maybeboard", StringComparison.OrdinalIgnoreCase) || s.StartsWith("Maybeboard", StringComparison.OrdinalIgnoreCase)) break;
            if (s.StartsWith("SB:", StringComparison.OrdinalIgnoreCase)) s = s[3..].Trim();
            if (Headers.Contains(s.TrimEnd(':').Trim())) continue;
            var m = Line.Match(s);
            if (!m.Success) continue;
            var name = m.Groups["name"].Value.Trim().Replace(" / ", " // ");
            if (name.Length == 0 || Headers.Contains(name)) continue;
            int qty = m.Groups["qty"].Success ? int.Parse(m.Groups["qty"].Value, CultureInfo.InvariantCulture) : 1;
            if (qty <= 0) continue;
            string? set = m.Groups["set"].Success ? m.Groups["set"].Value.ToUpperInvariant() : null;
            string? num = m.Groups["num"].Success && m.Groups["num"].Value.Length > 0 ? m.Groups["num"].Value : null;
            // same card and printing listed twice: one line with both counts
            int i = merged.FindIndex(e => e.Name.Equals(name, StringComparison.OrdinalIgnoreCase) && e.SetCode == set && e.Number == num);
            if (i >= 0) merged[i] = merged[i] with { Qty = merged[i].Qty + qty };
            else merged.Add(new DeckEntry(name, qty, set, num));
        }
        return merged;
    }

    public static int TotalCards(IEnumerable<DeckEntry> d) => d.Sum(e => e.Qty);

    public static string Norm(string s)
    {
        var sb = new StringBuilder();
        foreach (var ch in s.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
            if (char.IsLetterOrDigit(ch)) sb.Append(char.ToLowerInvariant(ch));
            else if (ch == '/') sb.Append('/');
        }
        return sb.ToString().Replace("æ", "ae");
    }

    /// <summary>Same card by name; a two-faced card matches its full name or its front. Not its back: that can be
    /// another card's whole name (Naktamun Lorespinner // Wheel of Fortune isn't a Wheel of Fortune).</summary>
    public static bool SameCard(string deckName, string cardName)
    {
        var d = Norm(deckName); var c = Norm(cardName);
        if (d == c) return true;
        var dFaces = d.Split("//", StringSplitOptions.RemoveEmptyEntries);
        var cFaces = c.Split("//", StringSplitOptions.RemoveEmptyEntries);
        if (dFaces.Length == 1 && cFaces.Length > 1) return cFaces[0] == d;
        if (cFaces.Length == 1 && dFaces.Length > 1) return dFaces[0] == c;
        return false;
    }

    public static bool SameNumber(string a, string b) =>
        a.TrimStart('0').Equals(b.TrimStart('0'), StringComparison.OrdinalIgnoreCase);
}

/// <summary>How many of each deck line have gone to a deck bin so far this session (a deck takes only as many
/// copies as it needs; extras go on through the other bins).</summary>
public sealed class DeckProgress
{
    private readonly Dictionary<(int Bin, int Line), int> _found = [];
    public int Found(int bin, int line) => _found.GetValueOrDefault((bin, line));
    public void Add(int bin, int line) => _found[(bin, line)] = Found(bin, line) + 1;
    public void Remove(int bin, int line) { if (Found(bin, line) > 0) _found[(bin, line)]--; }
    public int Total(int bin) => _found.Where(kv => kv.Key.Bin == bin).Sum(kv => kv.Value);
    public void Clear() => _found.Clear();
}
