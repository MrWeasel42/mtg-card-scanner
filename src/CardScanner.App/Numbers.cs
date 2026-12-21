using System.Globalization;

namespace CardScanner.App;

/// <summary>Numbers typed into boxes: "5", "$5", "0.25".</summary>
internal static class Numbers
{
    /// <summary>False when something was typed that isn't a number of 0 or more. Blank is fine (null).</summary>
    public static bool TryMoney(string? text, out decimal? value)
    {
        value = null;
        var t = (text ?? "").Trim().TrimStart('$').Trim();
        if (t.Length == 0) return true;
        if (!decimal.TryParse(t, NumberStyles.Number, CultureInfo.InvariantCulture, out var d) || d < 0) return false;
        value = d;
        return true;
    }

    public static decimal? Money(string? text) => TryMoney(text, out var v) ? v : null;
    public static string Text(decimal? d) => d?.ToString("0.##", CultureInfo.InvariantCulture) ?? "";
    public static string Dollars(decimal? d) => d is null ? "no price" : "$" + d.Value.ToString("#,0.00", CultureInfo.InvariantCulture);
}
