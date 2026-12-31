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
    public const string PinReasonStamp = "name + set + number agree, planeswalker stamp checked (second look)";
    public const string PinReasonDate = "name + set + number agree, date stamp found (second look)";
    /// <summary>Why it's pinned: the name was read too, or the picture stands in for it.</summary>
    public string Reason { get; init; } = PinReason;

    /// <summary>Not needed when the printed set code and number already settled it; not allowed to overrule a set lock.</summary>
    public static bool Wanted(RecognitionResult r) =>
        r.Best is not null && !(r.Pinned && r.PinReason?.StartsWith("name + set + number") == true)
        && r.FlagReason?.StartsWith("Not from the locked sets") != true;

    private static bool PrintsLike(CardInfo c, CollectorLine read)
    {
        var (set, number) = PromoTwin.IsStamped(c) ? PromoTwin.Printed(c.SetCode, c.CollectorNumber) : (c.SetCode, c.CollectorNumber);
        return read.SetCodes.Contains(set.ToLowerInvariant()) && read.Numbers.Contains(number.ToLowerInvariant().TrimStart('0'));
    }

    /// <summary>The printing was settled, or only waited for the promo pack stamp, and the lined-up card shows whether it's there.</summary>
    public static SecondLook? ByStamp(RecognitionResult r, bool? stamp)
    {
        if (stamp is not { } s || r.Best is not { } best || !(r.Pinned || r.StampDoubt)) return null;
        if (r.Pinned && PromoTwin.IsStamped(best.Card) == s) return null;
        return PromoTwin.Version(best.Card, s, r.Candidates.Select(c => c.Card)) is { } card ? new SecondLook(card, r.Collector) { Reason = PinReasonStamp } : null;
    }

    /// <summary>The whole card identified again from where it really is: counts when that settles it, for the same card.</summary>
    public static SecondLook? Again(RecognitionResult r, RecognitionResult again) =>
        again is { Pinned: true, Best: { } b } && b.Card.Name == r.Best?.Card.Name && r.Candidates.Any(c => c.Card.Id == b.Card.Id)
            ? new SecondLook(b.Card, again.Collector) { Reason = again.PinReason + " (second look)" } : null;

    public static SecondLook? Decide(RecognitionResult r, CollectorLine read, double listScore, bool? stamp = null)
    {
        if (!Wanted(r)) return null;
        var name = r.Best!.Card.Name;
        var hits = r.Candidates.Where(c => c.Card.Name == name && !c.Card.IsListReprint
            && PrintsLike(c.Card, read)).ToList();
        // The promo pack version prints the same: only its planeswalker stamp tells them apart.
        if (hits.Any(c => PromoTwin.IsStamped(c.Card)))
        {
            if (stamp is not { } s) return null;
            hits = [.. hits.Where(c => PromoTwin.IsStamped(c.Card) == s)];
        }
        if (hits is not [var hit]) return null;
        // A List reprint prints the original's set code and number: only its symbol tells them apart.
        if (listScore >= ListSymbol.AbsentBelow && r.Candidates.Any(c => c.Card.IsListReprint && c.Card.Name == name)) return null;
        if (!hit.NameMatched && hit.ImageSimilarity < Recognizer.MinPinSimilarity) return null;
        return new SecondLook(hit.Card, read) { Reason = hit.NameMatched ? PinReason : PinReasonNoName };
    }
}
