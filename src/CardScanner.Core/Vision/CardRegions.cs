using CardScanner.Core.Catalog;
using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>
/// Where the telling parts of a card are printed, as fractions of the straightened card: the set symbol and the small
/// print along the bottom. The review screen shows close-ups of these. Measured on catalog images of each frame.
/// </summary>
public static class CardRegions
{
    /// <summary>The set symbol at the end of the type line; null when the card is printed sideways (split, planes,
    /// battles), where it has no usual place.</summary>
    public static Rect2d? Symbol(CardInfo c)
    {
        if (c.Layout is "split" or "planar" or "battle") return null;
        double middle =
            c.Layout is "flip" && c.TypeLine.StartsWith("Token") ? 0.14               // role tokens: two small cards on one
            : c.Layout is "saga" or "class" or "case" ? 0.875
            : c.FullArt && c.TypeLine.StartsWith("Basic Land") ? 0.875
            : c.Layout is "token" or "double_faced_token" or "emblem" ? 0.705
            : c.Frame == "2015" && c.TypeLine.Contains("Planeswalker") ? 0.525
            : 0.59;
        return new Rect2d(0.78, middle - 0.04, 0.18, 0.08);
    }

    /// <summary>
    /// The small print. Since 2015 the number, set code, ★/• and the List symbol are all in the left half, so only that
    /// half is shown, larger. Older frames run the artist, copyright year and number across most of the card.
    /// </summary>
    public static Rect2d BottomLine(CardInfo c) => c.Frame switch
    {
        "2015" or "" => new Rect2d(0, 0.915, 0.55, 0.075),
        "future" => new Rect2d(0.38, 0.90, 0.60, 0.085),
        _ => new Rect2d(0, 0.90, 0.78, 0.09),
    };
}
