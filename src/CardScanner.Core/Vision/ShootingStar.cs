using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>
/// Foils from Urza's Legacy through Scourge (1999–2003) have a "shooting star" printed at the bottom-left of
/// the text box; non-foils never do. Template cut from a real foil Seedtime.
/// Measured: real foils 0.81–0.91 (raw, sleeved, and a 400 px eBay photo), everything else in 336 photos
/// ≤ 0.53 except one modern card at 0.77, which is why it's only used for 1999–2003 printings. A foil Turbulent Dreams under
/// strong shimmer gave 0.62 (raw) and 0.63 (lined up).
/// </summary>
public static class ShootingStar
{
    public const double FoilAt = 0.58, NonFoilBelow = 0.50;
    private static readonly PrintedMark Mark = new("shooting_star.png", new Rect2d(0, 0.80, 0.45, 0.17), 25, 0.85, 0.95, 1.05, 1.15);
    public static double Score(Mat card) => Mark.Score(card);
    /// <summary>The same for a saved picture of the card.</summary>
    public static double Score(byte[] cardJpeg) => PrintedMark.ScoreJpeg(cardJpeg, Score);

    // Newer foils in the old frame (Mesmeric Orb BRR, Nulldrifter MH3...) have a bigger star, always in the same place: across the bottom
    // edge of the text box. Its upper half is lost in the pale box, so this looks for the lower half, drawn here.
    // On 407 photos: the two real ones 0.86 and 0.90, everything else 0.59 or less. Some of these foils (the Ravnica Remastered dual
    // lands) have no star, so not seeing one says nothing.
    public const double NewerFoilAt = 0.72;
    private const int NewerX = 215, NewerY = 1214, Slack = 14;
    private static readonly Mat Lower = DrawLower();

    public static double NewerScore(byte[] cardJpeg) => PrintedMark.ScoreJpeg(cardJpeg, NewerScore);

    /// <summary>The newer star on a straightened 976x1360 card.</summary>
    public static double NewerScore(Mat card)
    {
        using var gray = new Mat();
        Cv2.CvtColor(card, gray, ColorConversionCodes.BGR2GRAY);
        using var k = Cv2.GetStructuringElement(MorphShapes.Ellipse, new Size(21, 21));
        double best = -1;
        foreach (var scale in new[] { .9, 1, 1.1 })
        {
            using var t = new Mat();
            Cv2.Resize(Lower, t, new Size(0, 0), scale, scale);
            var area = new Rect((int)(NewerX - 36 * scale) - Slack, (int)(NewerY + 6 * scale) - Slack, t.Cols + 2 * Slack, t.Rows + 2 * Slack);
            using var part = new Mat(gray, area).Clone();      // (its own copy: the filter must not see past the area's edge)
            using var top = new Mat(); using var f = new Mat(); using var r = new Mat();
            Cv2.MorphologyEx(part, top, MorphTypes.TopHat, k);
            top.ConvertTo(f, MatType.CV_32F);
            Cv2.MatchTemplate(f, t, r, TemplateMatchModes.CCoeffNormed);
            Cv2.MinMaxLoc(r, out _, out double max);
            if (!double.IsNaN(max)) best = Math.Max(best, max);
        }
        return best;
    }

    /// <summary>Eight points, long ones straight and short ones slanted: only the part below its middle.</summary>
    private static Mat DrawLower()
    {
        const int size = 160, up = 4, c = size * up / 2;
        using var big = new Mat(size * up, size * up, MatType.CV_8U, Scalar.All(0));
        foreach (var (angle, length) in new[] { (0, 60), (45, 38), (90, 58), (135, 38), (180, 60) })
        {
            double a = angle * Math.PI / 180, dx = Math.Cos(a), dy = Math.Sin(a), l = length * up, w = 4 * up;
            Cv2.FillConvexPoly(big, new[] { new Point((int)(c + dx * l), (int)(c + dy * l)), new Point((int)(c - dy * w), (int)(c + dx * w)), new Point((int)(c + dy * w), (int)(c - dx * w)) }, Scalar.All(255));
        }
        using var small = new Mat(); using var soft = new Mat();
        Cv2.Resize(big, small, new Size(size, size), 0, 0, InterpolationFlags.Area);
        Cv2.GaussianBlur(small, soft, new Size(0, 0), 1.3);
        using var part = new Mat(soft, new Rect(size / 2 - 36, size / 2 + 6, 72, 56));
        var t = new Mat();
        part.ConvertTo(t, MatType.CV_32F);
        return t;
    }
}
