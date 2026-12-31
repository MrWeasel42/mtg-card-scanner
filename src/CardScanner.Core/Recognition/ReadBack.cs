using CardScanner.Core.Catalog;

namespace CardScanner.Core.Recognition;

/// <summary>What the scanner read off a card, as it's kept with a scanned card: the name, the small print at the bottom, and the ★ / • mark
/// (also when only its picture showed it).</summary>
public sealed record CardRead(string Name, string Line, bool? Mark)
{
    public static readonly CardRead None = new("", "", null);
    public bool HasAny => Name.Length > 0 || Line.Length > 0 || Mark is not null;
}

/// <summary>That reading laid out like the printing next to it: name, set and number, foil mark. Only what was really read is shown;
/// the printing only decides which lines agree with it (and which of several guesses at the small print is meant).</summary>
public sealed record ReadBack(ReadBack.Part Name, ReadBack.Part Print, ReadBack.Part Mark)
{
    public enum State { Same, Differs, Unread }
    public sealed record Part(string Text, State State)
    {
        public bool Differs => State == State.Differs;
        public bool Unread => State == State.Unread;
    }

    public bool AnyDiffers => Name.Differs || Print.Differs || Mark.Differs;

    /// <param name="isSet">Whether a set code exists: letters of the rules text can look like one.</param>
    public static ReadBack? Of(CardRead read, CardInfo shown, string finish, Func<string, bool> isSet)
    {
        if (!read.HasAny) return null;
        return new(NamePart(read.Name.Trim(), shown), PrintPart(CollectorLine.Parse(read.Line), shown, isSet), MarkPart(read.Mark, shown, finish));
    }

    private static Part NamePart(string name, CardInfo shown)
    {
        if (name.Length == 0) return new("Name not read", State.Unread);
        var read = CardIndex.Normalize(name);
        var names = shown.Name.Split(" // ").Append(shown.Name).Append(NameSearch.AltOf(shown.SetCode, shown.CollectorNumber)).Where(n => n.Length > 0);
        return new(name, names.Select(CardIndex.Normalize).Any(n => (n.Length > 3 && read.Contains(n)) || CardIndex.Similarity(read, n) >= .8) ? State.Same : State.Differs);
    }

    private static Part PrintPart(CollectorLine line, CardInfo shown, Func<string, bool> isSet)
    {
        var (set, number) = PromoTwin.Printed(shown.SetCode, shown.CollectorNumber);
        if (shown.IsListReprint && number.LastIndexOf('-') is > 0 and var dash) (set, number) = (number[..dash], number[(dash + 1)..]);    // prints its first set's line
        set = set.ToLowerInvariant();
        number = number.ToLowerInvariant().TrimStart('0').TrimEnd('★');
        bool setSame = line.SetCodes.Contains(set), numberSame = line.Numbers.Contains(number) || line.CopyrightDigitsContain(number);
        var readSet = setSame ? set : line.SetCodes.FirstOrDefault(isSet);
        // Years and set sizes are numbers too: another number only counts when it's the only one left.
        var others = line.Numbers.Where(n => !(n.Length == 4 && n[0] is '1' or '2') && !line.SetTotals.Any(t => t.ToString() == n)).ToList();
        var readNumber = numberSame ? number : others.Count == 1 && readSet is not null ? others[0] : null;
        if (readSet is null && readNumber is null) return new("Set and number not read", State.Unread);
        var text = readSet is null ? $"Set not read, #{readNumber}" : readNumber is null ? $"{readSet.ToUpperInvariant()}, number not read" : $"{readSet.ToUpperInvariant()} #{readNumber}";
        return new(text, (readSet is not null && !setSame) || (readNumber is not null && !numberSame) ? State.Differs : State.Same);
    }

    private static Part MarkPart(bool? mark, CardInfo shown, string finish) => mark is { } foil
        ? new(foil ? "★ foil" : "• non-foil", foil == (finish != "nonfoil") ? State.Same : State.Differs)
        : new(string.CompareOrdinal(shown.ReleasedAt, "2014-07") < 0 ? "No foil mark on cards this old" : "Foil mark not read", State.Unread);
}
