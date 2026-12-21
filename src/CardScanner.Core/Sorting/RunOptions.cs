using System.Globalization;

namespace CardScanner.Core.Sorting;

/// <summary>Something worth a beep: a valuable card, a watch-list card, a finished lot.</summary>
public sealed record CardAlert(string Kind, string Text);

/// <summary>
/// What a setup's run options do to each card: its price (a stand-in when it has none, less for a worn card) and the
/// alerts it sets off. The same steps as the machine app's sessions.py (_decide and alerts_for).
/// </summary>
public static class RunOptions
{
    public static readonly string[] Conditions = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];

    public static Dictionary<string, decimal> DefaultMultipliers() => new()
    {
        ["Near Mint"] = 1.0m, ["Lightly Played"] = 0.85m, ["Moderately Played"] = 0.7m, ["Heavily Played"] = 0.5m, ["Damaged"] = 0.35m,
    };

    /// <summary>The setup's factor for a condition; anything missing or out of range (0 to 2) is the default.</summary>
    public static decimal Multiplier(BinSetup s, string condition) =>
        s.ConditionMultipliers?.TryGetValue(condition, out var m) == true && m is > 0 and <= 2 ? m
        : DefaultMultipliers().GetValueOrDefault(condition, 1m);

    public static string DefaultCondition(BinSetup s) => Conditions.Contains(s.DefaultCondition) ? s.DefaultCondition : Conditions[0];

    /// <summary>The price a card is sorted, totaled and exported with. Assumed = the stand-in price (never multiplied).</summary>
    public static (decimal? Price, bool Assumed) Price(BinSetup? s, decimal? market, string condition)
    {
        if (s is null) return (market, false);
        if (market is not { } p) return s.MissingPrice is { } stand ? (stand, true) : (null, false);
        return (s.ConditionPricing ? Math.Round(p * Multiplier(s, condition), 2) : p, false);
    }

    /// <summary>Alerts for a card that was just given a bin. <paramref name="counts"/> = cards in each bin before it.</summary>
    public static List<CardAlert> Alerts(BinSetup s, string name, decimal? price, BinChoice bin, IReadOnlyDictionary<int, int> counts)
    {
        var list = new List<CardAlert>();
        if (s.AlertAbove is { } above && price is { } p && p >= above)
            list.Add(new("valuable", $"{name} is worth ${p.ToString("0.00", CultureInfo.InvariantCulture)}"));
        if (DeckList.Parse(s.Watch).Any(e => DeckList.SameCard(e.Name, name)))
            list.Add(new("watch", $"Found {name} (on your watch list)"));
        var rules = s.EffectiveRules();
        if (bin.Bin == bin.WantedBin && bin.Bin <= rules.Count && rules[bin.Bin - 1]?.Limit is int lot and > 0
            && counts.GetValueOrDefault(bin.Bin) + 1 == lot)
            list.Add(new("lot", $"Bin {bin.Bin} is full: lot of {lot} done"));
        return list;
    }
}
