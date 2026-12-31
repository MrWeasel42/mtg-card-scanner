namespace CardScanner.Core.Catalog;

/// <summary>
/// Promo pack and prerelease versions of a card print the regular card's set code and number; the catalog lists them as
/// PTDM #118p and #118s next to TDM #118. Only a stamp in the picture tells them apart: the planeswalker symbol (promo pack)
/// or the date (prerelease).
/// </summary>
public static class PromoTwin
{
    public const string Doubt = "Might be the promo pack version — check the picture's bottom right corner for the planeswalker stamp.";

    /// <summary>The set code and number printed on the card: PTDM #118p prints TDM 118. Anything else prints its own.</summary>
    public static (string Set, string Number) Printed(string setCode, string number) =>
        setCode.Length > 3 && setCode[0] is ('p' or 'P') && number.Length > 1 && number[^1] is ('p' or 's') && char.IsDigit(number[0])
            ? (setCode[1..], number[..^1]) : (setCode, number);

    public static bool IsStamped(CardInfo c) =>
        Printed(c.SetCode, c.CollectorNumber).Set != c.SetCode && c.CollectorNumber[^1] == 'p' && c.PromoTypes.Contains("stamped");
    /// <summary>The prerelease version, with the date stamped on it.</summary>
    public static bool IsDated(CardInfo c) => Printed(c.SetCode, c.CollectorNumber).Set != c.SetCode && c.CollectorNumber[^1] == 's';

    /// <summary>Two versions of one card that print the same name, set code and number.</summary>
    public static bool Same(CardInfo a, CardInfo b)
    {
        var (x, y) = (Printed(a.SetCode, a.CollectorNumber), Printed(b.SetCode, b.CollectorNumber));
        return a.Name == b.Name && x.Set.Equals(y.Set, StringComparison.OrdinalIgnoreCase) && x.Number.Equals(y.Number, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Of the versions that print the same as this card, the one with (or without) the planeswalker stamp.</summary>
    public static CardInfo? Version(CardInfo card, bool stamped, IEnumerable<CardInfo> among) =>
        among.Prepend(card).FirstOrDefault(c => Same(c, card) && IsStamped(c) == stamped && !IsDated(c));

    /// <summary>Of these, the prerelease version of a regular card. Null for the promo pack and prerelease versions themselves.</summary>
    public static CardInfo? Dated(CardInfo card, IEnumerable<CardInfo> among) =>
        IsStamped(card) || IsDated(card) ? null : among.FirstOrDefault(c => IsDated(c) && Same(c, card));

    /// <summary>There is a stamped and a plain version among these, so the stamp decides.</summary>
    public static bool Matters(CardInfo card, IReadOnlyCollection<CardInfo> among) =>
        Version(card, true, among) is not null && Version(card, false, among) is not null;
}
