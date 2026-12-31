using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>
/// The foil planeswalker symbol stamped on promo pack cards, in the picture's bottom right corner. It is the only thing that
/// tells them from the regular card: name, set code and number are printed the same. The foil looks lighter or darker than the
/// picture depending on the light, so the symbol's outline is matched by the direction of its edges, not by brightness.
///
/// Measured on 120 phone scans (6 stamped) and 146 pairs of catalog pictures: at the usual spot the stamped scans get 0.48 to
/// 0.84, the others 0.34 or less, but one with pillars in its picture (0.52): between the two limits it stays undecided.
/// Same as promo_stamp in machine/sorter/engine/vision.py.
/// </summary>
public static class PromoStamp
{
    /// <summary>At the usual spot, and anywhere it can be on odd frames (planeswalkers, sagas, classes, rooms).</summary>
    public const double SeenAt = 0.58, AbsentBelow = 0.40, SeenAnywhereAt = 0.68, AbsentAnywhereBelow = 0.48;
    private const int W = 976, H = 1360;
    private static readonly Rect Usual = new(765, 555, 140, 195), RightSide = new(765, 250, 140, 860), Whole = new(280, 60, 625, 1050);
    private static readonly Mat Template = Load();
    private static readonly double[] Scales = [0.94, 1.0, 1.06];

    /// <summary>Layouts whose picture ends somewhere else on the card.</summary>
    public static bool IsOddLayout(string? layout) => layout is "split" or "class" or "case";

    /// <summary>true = stamped, false = not, null = can't tell.</summary>
    public static bool? Read(Mat card, bool oddLayout = false) => Decide(Score(card, oddLayout));

    public static bool? Read(byte[] cardJpeg, bool oddLayout = false)
    {
        using var img = Cv2.ImDecode(cardJpeg, ImreadModes.Color);
        return img.Empty() ? null : Read(img, oddLayout);
    }

    public static bool? Decide((double Usual, double Anywhere) s) =>
        s.Usual >= SeenAt || s.Anywhere >= SeenAnywhereAt ? true
        : s.Usual < AbsentBelow && s.Anywhere < AbsentAnywhereBelow ? false
        : null;

    /// <summary>The same, compared with the clean picture of the version without a stamp: a picture that looks like the symbol by itself
    /// (0.52 on Emeritus of Conflict) does so there too, and a faint stamp doesn't. Of 138 cards Eric checked (Dec 31, 2026) the stamped
    /// ones score 0.42 or more higher on the photo, the others 0.03 at most.</summary>
    public static bool? Decide((double Usual, double Anywhere) s, (double Usual, double Anywhere) unstamped)
    {
        double usual = s.Usual - unstamped.Usual, anywhere = s.Anywhere - unstamped.Anywhere;
        return s.Usual >= AbsentBelow && usual >= 0.25 ? true
            : usual < 0.12 && anywhere < 0.12 ? false
            : Decide(s);
    }

    public static bool? Read(Mat card, Mat unstampedPicture, bool oddLayout = false) => Decide(Score(card, oddLayout), Score(unstampedPicture, oddLayout));

    public static (double Usual, double Anywhere) Score(Mat card, bool oddLayout = false)
    {
        using var gray = new Mat();
        Cv2.CvtColor(card, gray, ColorConversionCodes.BGR2GRAY);
        using var sized = new Mat();
        Cv2.Resize(gray, sized, new Size(W, H), 0, 0, gray.Cols > W ? InterpolationFlags.Area : InterpolationFlags.Cubic);
        return (Best(sized, Usual), Best(sized, oddLayout ? Whole : RightSide));
    }

    private static double Best(Mat gray, Rect area)
    {
        using var region = new Mat(gray, area);
        using var f = new Mat();
        region.ConvertTo(f, MatType.CV_32F);
        var (a, b) = Directions(f, 5, null);
        double best = -1;
        foreach (var scale in Scales)
        {
            using var t = new Mat();
            Cv2.Resize(Template, t, new Size(0, 0), scale, scale);
            using var weight = new Mat();
            var (c, d) = Directions(t, 0.001, weight);
            using var ra = new Mat(); using var rb = new Mat(); using var sum = new Mat();
            Cv2.MatchTemplate(a, c, ra, TemplateMatchModes.CCorr);
            Cv2.MatchTemplate(b, d, rb, TemplateMatchModes.CCorr);
            Cv2.Add(ra, rb, sum);
            Cv2.MinMaxLoc(sum, out _, out double max);
            best = Math.Max(best, max / Cv2.Sum(weight).Val0);
            c.Dispose(); d.Dispose();
        }
        a.Dispose(); b.Dispose();
        return best;
    }

    /// <summary>Each edge's direction (its angle doubled, so light on dark and dark on light are the same), faint ones counting
    /// less. With weight: also times how strong the edge is there, which weight then holds.</summary>
    private static (Mat Cos, Mat Sin) Directions(Mat gray, double faint, Mat? weight)
    {
        using var soft = new Mat(); using var gx = new Mat(); using var gy = new Mat();
        Cv2.GaussianBlur(gray, soft, new Size(0, 0), 1.2);
        Cv2.Sobel(soft, gx, MatType.CV_32F, 1, 0);
        Cv2.Sobel(soft, gy, MatType.CV_32F, 0, 1);
        using var xx = new Mat(); using var yy = new Mat(); using var xy = new Mat(); using var len = new Mat(); using var diff = new Mat();
        Cv2.Multiply(gx, gx, xx);
        Cv2.Multiply(gy, gy, yy);
        Cv2.Multiply(gx, gy, xy, 2);
        Cv2.Add(xx, yy, len);
        Cv2.Subtract(xx, yy, diff);
        using var div = new Mat();
        Cv2.Add(len, Scalar.All(faint * faint), div);
        var cos = new Mat(); var sin = new Mat();
        Cv2.Divide(diff, div, cos);
        Cv2.Divide(xy, div, sin);
        if (weight is null) return (cos, sin);
        using var strong = new Mat();
        Cv2.Sqrt(len, strong);
        Cv2.MinMaxLoc(strong, out _, out double most);
        strong.ConvertTo(weight, MatType.CV_32F, 1 / most);
        Cv2.Multiply(cos, weight, cos);
        Cv2.Multiply(sin, weight, sin);
        return (cos, sin);
    }

    private static Mat Load()
    {
        using var s = typeof(PromoStamp).Assembly.GetManifestResourceStream("promo_stamp.png")
            ?? throw new InvalidOperationException("promo_stamp.png resource missing");
        using var ms = new MemoryStream();
        s.CopyTo(ms);
        using var t = Cv2.ImDecode(ms.ToArray(), ImreadModes.Grayscale);
        var f = new Mat();
        t.ConvertTo(f, MatType.CV_32F);
        return f;
    }
}
