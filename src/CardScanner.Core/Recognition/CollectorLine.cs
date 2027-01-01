using System.Text.RegularExpressions;

namespace CardScanner.Core.Recognition;

/// <summary>
/// What we could read from the small print at the bottom-left of a card, e.g.
/// "R 0381 DSK • EN" or "147/269 R ELD EN". Older cards have no collector line.
/// </summary>
public sealed partial record CollectorLine(string Raw, HashSet<string> Numbers, HashSet<string> SetCodes, bool? Foil, int? CopyrightYear = null)
{
    /// <summary>The language code printed after the set code ("EN", "JP", "KL" Klingon, "PH" Phyrexian...), or null.</summary>
    public string? Language { get; init; }

    /// <summary>The mark before "EN" was read as a "." or a letter: probably the • of a non-foil, but a smeared ★ reads the same way, and
    /// "until end of turn" can look like a set code and "EN" too. The picture of the mark has to agree (<see cref="Vision.StarMark"/>).</summary>
    public bool MaybeDot { get; init; }
    /// <summary>The mark was read as "+": a small ★ nearly always, once a • (Flusterstorm SOA #18), so the picture has to agree.</summary>
    public bool MaybeStar { get; init; }

    /// <summary>Set sizes read from "124/280" (the number after the slash).</summary>
    public HashSet<int> SetTotals { get; init; } = [];

    /// <summary>Numbers that were read with a letter in them ("P 090S" is 0905 or 0908): also in <see cref="Numbers"/>, but two printings
    /// of one card that both fit such a guess are not told apart by it.</summary>
    public HashSet<string> Guesses { get; init; } = [];

    /// <summary>A language other than English was printed on the card.</summary>
    public bool ForeignLanguage => Language is { } l && l != "EN";

    public static readonly CollectorLine Empty = new("", [], [], null);

    public bool HasAny => Numbers.Count > 0 || SetCodes.Count > 0;

    /// <summary>True if a copyright line was read ("Wizards of the Coast", "All rights reserved"). Cards
    /// printed before 1995 (Alpha to Revised, Arabian Nights to Fallen Empires) have none.</summary>
    public bool HasCopyrightText => CopyrightText().IsMatch(Raw.ToUpperInvariant());

    /// <summary>"Illus. Rob Alexander": only the old frames (up to 8th Edition, and today's retro-frame reprints) put that word before the
    /// artist's name; newer ones have a paintbrush there.</summary>
    public bool OldFrameArtist => Illus().IsMatch(Raw);

    [GeneratedRegex(@"(?<![A-Za-z])[Il1|]{1,3}us(?:[.,]|\s(?=[A-Z]))")]
    private static partial Regex Illus();

    [GeneratedRegex(@"WIZARD|RIGHTS\s?RESERV|ALL\s?RIGHTS")]
    private static partial Regex CopyrightText();

    /// <summary>The OCR often reads the "©1995" on 1995-1997 cards as "Agg5" or "lgg5" (9 read as g/q).
    /// Only trusted on a line that also reads as a copyright line.</summary>
    private static int? FuzzyYear(string up)
    {
        if (!CopyrightText().IsMatch(up)) return null;
        int? year = null;
        foreach (Match m in FuzzyYearRx().Matches(up))
        {
            int y = 1990 + (m.Groups[1].Value[0] - '0');
            if (y is >= 1993 and <= 1999) year = Math.Max(year ?? 0, y);
        }
        return year;
    }

    [GeneratedRegex(@"(?<![A-Z0-9])[A-Z1|©]?[9GQ][9GQ]([0-9])(?![0-9])")]
    private static partial Regex FuzzyYearRx();

    /// <summary>
    /// Every digit read after "Wizards of the Coast" (older and retro frames print the number there), run
    /// together: "…Coasr 16672145" → "16672145". The OCR often mashes "72/145" into a longer run, so a
    /// candidate printing counts as matching if its number appears anywhere in here.
    /// </summary>
    public string CopyrightDigits
    {
        get
        {
            var up = Raw.ToUpperInvariant();
            var ms = AfterCoastAnchor().Matches(up);
            if (ms.Count == 0) return "";
            var tail = up[(ms[^1].Index + ms[^1].Length)..];
            int bar = tail.IndexOf('|');               // a second read of the same line follows "|"
            if (bar >= 0) tail = tail[..bar];
            return new string(tail.Replace('O', '0').Where(char.IsDigit).ToArray());
        }
    }

    /// <summary>True if this printing's number shows up in <see cref="CopyrightDigits"/> (2+ digits only).</summary>
    public bool CopyrightDigitsContain(string number)
    {
        var digits = new string(number.Where(char.IsDigit).ToArray()).TrimStart('0');
        if (digits.Length < 2 || digits.Length != number.TrimStart('0').TrimEnd('★', 's', 'a', 'b').Length) return false;
        var all = string.Join("|", Raw.Split('|').Select(part => (this with { Raw = part }).CopyrightDigitsOne()));
        return all.Contains(digits);
    }

    private string CopyrightDigitsOne()
    {
        var up = Raw.ToUpperInvariant();
        var ms = AfterCoastAnchor().Matches(up);
        if (ms.Count == 0) return "";
        var tail = up[(ms[^1].Index + ms[^1].Length)..];
        return new string(tail.Replace('O', '0').Where(char.IsDigit).ToArray());
    }

    // "COAST", "C0AST", "COASR" (not followed by more letters), then optionally ", INC." / "LLC" read as "L1C", "LTO"
    [GeneratedRegex(@"C[O0][A-Z]{1,3}[TRS](?![A-Z])|INC\b|LLC|L1C|LT[O0]")]
    private static partial Regex AfterCoastAnchor();

    public static CollectorLine Parse(string raw)
    {
        var up = raw.ToUpperInvariant();
        var numbers = new HashSet<string>();
        foreach (Match m in Number().Matches(up))
        {
            var n = m.Groups[1].Value.Replace('O', '0').TrimStart('0');
            if (n.Length > 0) numbers.Add(n);
        }
        var guesses = Misread(up).Where(n => !numbers.Contains(n)).ToHashSet();
        numbers.UnionWith(guesses);
        var sets = new HashSet<string>();
        if (SecretLair().IsMatch(up)) sets.Add("sld");
        bool? foil = null;
        bool maybeDot = false, maybeStar = false;
        foreach (Match m in SetAndLanguage().Matches(up))
        {
            var s = m.Groups[1].Value;
            if (s.Length >= 3 && !s.All(char.IsDigit)) sets.Add(s.ToLowerInvariant());
            var mark = m.Groups[2].Value;
            if (mark is "★" or "*") foil = true;
            else if (mark is "+") maybeStar = true;
            else if (mark is "·" or "•" && foil is null) foil = false;
            else if (mark is ".") maybeDot = true;
            // The dot is often read as a letter ("THBIEN", "SOSTEN"): the set might be "THB" (dot read as
            // I) or a 4-letter code ending in that letter. Keep both; a wrong code just matches nothing.
            if (mark is "I" or "T" or "1" or "L" or "|")
            {
                if (s.Length + 1 <= 5) sets.Add((s + mark).ToLowerInvariant());
                maybeDot = true;
            }
        }
        // Old cards print a copyright year ("©1995", "1993-2005"): the latest year is the print year.
        int? year = null;
        foreach (Match m in Year().Matches(up))
            if (int.TryParse(m.Value, out var y) && y is >= 1993 and <= 2030) year = Math.Max(year ?? 0, y);
        year ??= FuzzyYear(up);
        // Language: the first code after a set code. Anything but EN means a foreign printing.
        string? lang = null;
        foreach (Match m in SetAndLanguage().Matches(up)) { lang ??= m.Groups[3].Value; }
        foreach (Match m in ForeignSetAndLanguage().Matches(up))
        {
            lang ??= m.Groups[3].Value;
            var s = m.Groups[1].Value;
            if (!s.All(char.IsDigit)) sets.Add(s.ToLowerInvariant());
            if (m.Groups[2].Value is "+") maybeStar = true;
            else if (m.Groups[2].Value is "★" or "*") foil = true;
            else if (foil is null) foil = false;
        }
        if (lang == "JA") lang = "JP";
        var totals = new HashSet<int>();
        foreach (Match m in Total().Matches(up))
            if (int.TryParse(m.Groups[1].Value.Replace('O', '0'), out var t) && t is >= 20 and <= 999) totals.Add(t);
        return new CollectorLine(raw, numbers, sets, foil, year) { Language = lang, SetTotals = totals, MaybeDot = maybeDot, MaybeStar = maybeStar, Guesses = guesses };
    }

    /// <summary>Since 2023 the number is printed with four digits and zeros in front. With a letter in place of a digit it can still
    /// be worked out: "P 090SSECRETLAIR" (Cryptic Command SLD #905), "R001S" (Retrofitter Foundry SLC #18).</summary>
    private static IEnumerable<string> Misread(string up)
    {
        foreach (Match m in MisreadNumber().Matches(up))
        {
            var read = m.Groups[1].Value;
            if (read.Count(char.IsDigit) < 2 || read.All(ch => char.IsDigit(ch) || ch == 'O')) continue;       // mostly letters, or read fine
            var all = new List<string> { "" };
            foreach (var ch in read)
            {
                string digits = ch switch { 'O' or 'Q' => "0", 'S' => "58", 'G' => "69", 'B' => "8", 'I' or 'L' => "1", 'Z' => "2", _ => ch.ToString() };
                all = [.. all.SelectMany(a => digits.Select(d => a + d))];
            }
            foreach (var n in all.Select(a => a.TrimStart('0')).Where(n => n.Length > 0)) yield return n;
        }
    }

    [GeneratedRegex(@"(?<![A-Z0-9])[CURMLSTP]\s?(0[0-9OQSGBILZ]{3})(?![0-9])")]
    private static partial Regex MisreadNumber();

    // "Secret Lair Promo", "Secret Lair x ..." next to the number, often read "SecretLarPromo"
    [GeneratedRegex(@"SECRET\s?L[A-Z1|]{1,2}R")]
    private static partial Regex SecretLair();

    /// <summary>Adds the number printed after "Wizards of the Coast" on older and retro frames.</summary>
    public CollectorLine WithCopyrightNumbers(string copyrightLine)
    {
        var nums = new HashSet<string>(Numbers);
        foreach (Match m in AfterCoast().Matches(copyrightLine.ToUpperInvariant()))
        {
            var n = m.Groups[1].Value.Replace('O', '0').TrimStart('0');
            if (n.Length > 0) nums.Add(n);
            // "Inc. 179/301" read as "17930" (slash lost): the number is one of the leading digits.
            for (int len = 2; len < n.Length && len <= 3; len++) nums.Add(n[..len]);
        }
        int? year = CopyrightYear;
        foreach (Match m in Year().Matches(copyrightLine))
            if (int.TryParse(m.Value, out var y) && y is >= 1993 and <= 2030) year = Math.Max(year ?? 0, y);
        year ??= FuzzyYear(copyrightLine.ToUpperInvariant());
        var totals = new HashSet<int>(SetTotals);
        foreach (Match m in Total().Matches(copyrightLine.ToUpperInvariant()))
            if (int.TryParse(m.Groups[1].Value.Replace('O', '0'), out var t) && t is >= 20 and <= 999) totals.Add(t);
        return this with { Raw = (Raw + " | " + copyrightLine).Trim(' ', '|'), Numbers = nums, CopyrightYear = year, SetTotals = totals };
    }

    // "COAST, INC. 128/350", "COAST 14", "C0AST LLC 72/145"
    [GeneratedRegex(@"C[O0][A-Z]{1,3}T[^0-9]{0,12}?([0-9O]{1,4})(?:\s*/\s*[0-9O]{1,4})?")]
    private static partial Regex AfterCoast();

    // "R0381", "RO325", "0015", "147/269R", "C 0198", "MC360" (OCR noise before the number)
    [GeneratedRegex(@"(?<![A-Z0-9])[A-Z]{0,2}[.,\-]?\s?([0-9O]*[0-9][0-9O]*)(?:\s*/\s*[0-9O]{1,4})?\s?[CURMLSTPB]?(?![0-9])")]
    private static partial Regex Number();

    // "DSK • EN", "ECL★EN", "SLDEN", "LTR·EN", "LTCENCALDER" (artist name glued on), "SOA*JP" (Japanese
    // showcase printings found in English boosters)
    [GeneratedRegex(@"(?<![A-Z0-9])([A-Z0-9]{3,5}?)\s*[\-–]?\s*([·•★*+.|]|[IT1L](?=EN|JP)|)\s*[\-–]?\s*(EN|JP)(?![A-Z0-9]*[·•★])")]
    private static partial Regex SetAndLanguage();

    // Other languages, only when the dot / star is there ("TRK★KL", "ONE•PH", "WOE·DE"): two capital letters
    // on their own are too easy to find in an artist's name.
    [GeneratedRegex(@"(?<![A-Z0-9])([A-Z0-9]{3,5})\s*([·•★*+])\s*(KL|PH|DE|FR|IT|ES|SP|PT|RU|KO|CS|CT|JA|LA|QY)(?![A-Z])")]
    private static partial Regex ForeignSetAndLanguage();

    // "124/280", "066/249C": the number after the slash is the set's size.
    [GeneratedRegex(@"(?<![0-9])[0-9O]{1,4}\s*/\s*([0-9O]{2,4})(?![0-9])")]
    private static partial Regex Total();

    [GeneratedRegex(@"(?<![0-9])(19|20)[0-9]{2}(?![0-9])")]
    private static partial Regex Year();
}
