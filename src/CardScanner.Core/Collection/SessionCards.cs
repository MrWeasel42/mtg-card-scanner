using System.Text.Json;
using System.Text.Json.Serialization;
using CardScanner.Core.Catalog;

namespace CardScanner.Core.Collection;

/// <summary>One scanned card of a session, as kept in its folder (cards.json) so a past session can still be reviewed,
/// searched and added to the collection.</summary>
public sealed class SessionCard
{
    public int Scan { get; set; }
    /// <summary>The printing it stands for: the one you picked, else the top match. Null = not identified.</summary>
    public CardInfo? Card { get; set; }
    public string Finish { get; set; } = "nonfoil";
    public string Condition { get; set; } = "Near Mint";
    public bool Altered { get; set; }
    public bool Misprint { get; set; }
    /// <summary>A proxy, not the real card: it goes on the list of proxies in the cloud, never into the collection.</summary>
    public bool Proxy { get; set; }
    public bool Signed { get; set; }
    /// <summary>Who signed it: the artist or anyone else. Empty = not known.</summary>
    public string SignedBy { get; set; } = "";
    public decimal? Price { get; set; }
    /// <summary>Your answer: "" (none yet), ok, picked, notlisted (right card, printing not listed) or wrong. The
    /// machine app's words.</summary>
    public string Verdict { get; set; } = "";
    /// <summary>Needs a look: not sure of the printing or the finish.</summary>
    public bool Flagged { get; set; }
    public int Bin { get; set; }
    /// <summary>The deck bin and line of its list this card filled, so scanning can go on later without filling it again. -1 = none.</summary>
    public int DeckBin { get; set; }
    public int DeckLine { get; set; } = -1;
    /// <summary>In a combined session: the session (its folder's name) and scan number it came from.</summary>
    public string FromSession { get; set; } = "";
    public int FromScan { get; set; }
    /// <summary>You asked for this one on the phone ("another copy"), so it's no double. Null = from before the app kept that.</summary>
    public bool? Copy { get; set; }
    /// <summary>Already added to the collection (so adding the session again skips it).</summary>
    public bool Committed { get; set; }
    /// <summary>The picture of the card (inside the session's folder), so the session can be opened again to check it.</summary>
    public string Photo { get; set; } = "";
    /// <summary>The photo it was cut from.</summary>
    public string File { get; set; } = "";
    /// <summary>Why it is flagged, in the app's words.</summary>
    public string Why { get; set; } = "";
    /// <summary>The other printings it could have been (their ids), best first.</summary>
    public List<string> Others { get; set; } = [];
    /// <summary>Which version of the scanner's rules last looked at its photo (0 = before that was kept).</summary>
    public int Looked { get; set; }
    /// <summary>What was read off the card. Null = from before the app kept that.</summary>
    public CardScanner.Core.Recognition.CardRead? Read { get; set; }

    [JsonIgnore] public bool LeftOut => Verdict is "wrong" or "notlisted";
    [JsonIgnore] public bool WaitsForReview => Flagged && Verdict.Length == 0;
    /// <summary>Sure, and nobody has checked it.</summary>
    [JsonIgnore] public bool IsUncheckedPin => Card is not null && !Flagged && Verdict.Length == 0;
}

public static class SessionCards
{
    public const string FileName = "cards.json";
    private static readonly JsonSerializerOptions Json = new() { IgnoreReadOnlyProperties = true };

    public static bool Exists(string folder) => File.Exists(Path.Combine(folder, FileName));

    /// <summary>The session's cards; null when the folder has none (sessions from before cards were kept).</summary>
    public static List<SessionCard>? Load(string folder)
    {
        var path = Path.Combine(folder, FileName);
        return File.Exists(path) ? JsonSerializer.Deserialize<List<SessionCard>>(File.ReadAllText(path), Json) ?? [] : null;
    }

    /// <summary>Phone sessions from before "another copy" was kept: the PC has always held the same printing and finish right after
    /// itself until it was asked for, so such a pair, read that way from the start, was asked for.</summary>
    public static void FindCopies(IReadOnlyList<SessionCard> cards)
    {
        static bool AsRead(SessionCard c) => c.Verdict is "" or "ok";
        static int Number(SessionCard c) => c.FromScan > 0 ? c.FromScan : c.Scan;
        for (int i = 1; i < cards.Count; i++)
        {
            var (a, b) = (cards[i - 1], cards[i]);
            if (b.Copy is null && a.Card is { } x && b.Card is { } y && x.Id == y.Id && a.Finish == b.Finish && AsRead(a) && AsRead(b)
                && a.FromSession == b.FromSession && Number(b) == Number(a) + 1) b.Copy = true;
        }
    }

    public static void Save(string folder, IReadOnlyList<SessionCard> cards)
    {
        var path = Path.Combine(folder, FileName);
        File.WriteAllText(path + ".tmp", JsonSerializer.Serialize(cards, Json));
        File.Move(path + ".tmp", path, overwrite: true);
    }

    public enum StampCheck { Fine, Changed, Unsure, AnswerDiffers }

    /// <summary>A saved card looked at again for the promo pack stamp (its picture shows it: true, doesn't: false, can't tell: null).
    /// Versions = the ones that print the same set code and number; they are always offered. An answer of yours, or a card that is
    /// in the collection, is never changed.</summary>
    public static StampCheck CheckStamp(SessionCard c, bool? stamp, IReadOnlyCollection<CardInfo> versions, string finishOnly)
    {
        if (c.Card is not { } card) return StampCheck.Fine;
        c.Others = [.. versions.Select(v => v.Id).Concat(c.Others ?? []).Where(id => id != card.Id).Distinct()];
        if (c.Committed || c.LeftOut || PromoTwin.IsDated(card) || !PromoTwin.Matters(card, versions)) return StampCheck.Fine;
        bool mine = PromoTwin.IsStamped(card);
        if (c.Verdict.Length > 0) return stamp is { } seen && seen != mine ? StampCheck.AnswerDiffers : StampCheck.Fine;
        if (stamp is not { } s)
        {
            if (c.Flagged && c.Why != finishOnly) return StampCheck.Fine;
            (c.Flagged, c.Why) = (true, PromoTwin.Doubt);
            return StampCheck.Unsure;
        }
        if (s == mine || PromoTwin.Version(card, s, versions) is not { } right) return StampCheck.Fine;
        c.Card = right;
        c.Others = [card.Id, .. c.Others.Where(id => id != right.Id)];
        return StampCheck.Changed;
    }

    public enum Look { Keep, Replace, Differs }

    /// <summary>A card without an answer was identified again from its photo. Flagged before: the new result takes its place. Pinned before:
    /// it stays, unless the new look points at another printing (or can't tell which version it is), and then you decide.</summary>
    public static Look LookAgain(CardInfo? was, bool wasSure, CardInfo? now, bool sure, bool versionDoubt)
    {
        if (now is null) return Look.Keep;
        if (was is null) return Look.Replace;
        if (was.Name != now.Name && !sure) return Look.Keep;                   // read worse than the first time
        if (!wasSure) return Look.Replace;
        if (was.Id != now.Id) return Look.Differs;
        return versionDoubt ? Look.Differs : Look.Keep;
    }

    /// <summary>May "Mark pinned correct" take this card? With a price ceiling, cards worth more (or with no price)
    /// are left to check by eye.</summary>
    public static bool Within(decimal? price, decimal? maxPrice) => maxPrice is not { } max || (price is { } p && p <= max);

    /// <summary>Marks every sure, unchecked card as the right printing. Returns how many.</summary>
    public static int ConfirmPinned(IEnumerable<SessionCard> cards, decimal? maxPrice = null)
    {
        int n = 0;
        foreach (var c in cards.Where(c => c.IsUncheckedPin && Within(c.Price, maxPrice))) { c.Verdict = "ok"; n++; }
        return n;
    }
}
