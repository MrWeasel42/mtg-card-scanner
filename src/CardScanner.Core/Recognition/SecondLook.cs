using CardScanner.Core.Catalog;
using CardScanner.Core.Vision;

namespace CardScanner.Core.Recognition;

/// <summary>
/// The small print read again from the properly lined-up card. It settles the printing only when the set code and the
/// number both match one of the candidates. The sorter has the same rule in machine/sorter/engine/recognizer.py.
/// </summary>
public sealed record SecondLook(CardInfo Card, CollectorLine Collector)
{
    public const string PinReason = "name + set + number agree (second look)";
    public const string PinReasonNoName = "set + number + picture (second look)";
    /// <summary>Why it's pinned: the name was read too, or the picture stands in for it.</summary>
    public string Reason { get; init; } = PinReason;

    /// <summary>Not needed when the printed set code and number already settled it; not allowed to overrule a set lock.</summary>
    public static bool Wanted(RecognitionResult r) =>
        r.Best is not null && !(r.Pinned && r.PinReason?.StartsWith("name + set + number") == true)
        && r.FlagReason?.StartsWith("Not from the locked sets") != true;

    public static SecondLook? Decide(RecognitionResult r, CollectorLine read, double listScore)
    {
        if (!Wanted(r)) return null;
        var name = r.Best!.Card.Name;
        var hits = r.Candidates.Where(c => c.Card.Name == name && !c.Card.IsListReprint
            && read.SetCodes.Contains(c.Card.SetCode.ToLowerInvariant())
            && read.Numbers.Contains(c.Card.CollectorNumber.ToLowerInvariant().TrimStart('0'))).ToList();
        if (hits is not [var hit]) return null;
        // A List reprint prints the original's set code and number: only its symbol tells them apart.
        if (listScore >= ListSymbol.AbsentBelow && r.Candidates.Any(c => c.Card.IsListReprint && c.Card.Name == name)) return null;
        if (!hit.NameMatched && hit.ImageSimilarity < Recognizer.MinPinSimilarity) return null;
        return new SecondLook(hit.Card, read) { Reason = hit.NameMatched ? PinReason : PinReasonNoName };
    }
}
