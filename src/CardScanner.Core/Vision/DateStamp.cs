using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>
/// The gold date on prerelease cards: "20 / 24" at the picture's lower left since 2021, "21–22 April 2018" at its lower right before that.
/// Everything else is printed like the regular card. What the stamp looks like comes from the clean pictures: the edges the prerelease
/// one has and the regular one doesn't. The photo is searched for those, by their direction (as in <see cref="PromoStamp"/>), a little
/// around the place too, because it isn't stamped at exactly the same spot every time.
/// Measured Dec 31, 2026: 0.73 on both real ones (Hell to Pay; Ajani, Nacatl Pariah), 0.78 or more on 144 clean pictures made blurry and dim, 0.51 at most on
/// 99 photos of regular cards, and there the clean picture gives nearly the same. sorter: engine/vision.py date_stamp_seen, change together.
/// </summary>
public static class DateStamp
{
    public const double SeenAt = 0.60, Lead = 0.30;
    private const int W = 976, H = 1360, Slack = 36;

    private static Rect Area(int year) => year >= 2021 ? new Rect(90, 630, 104, 94) : new Rect(480, 680, 404, 58);

    public static bool Seen(byte[] cardJpeg, string regularPicture, string datedPicture, int year)
    {
        if (cardJpeg.Length == 0) return false;
        using var card = Cv2.ImDecode(cardJpeg, ImreadModes.Color);
        using var regular = Cv2.ImRead(regularPicture, ImreadModes.Color);
        using var dated = Cv2.ImRead(datedPicture, ImreadModes.Color);
        return !card.Empty() && !regular.Empty() && !dated.Empty() && Score(card, regular, dated, year) is var (photo, clean) && photo >= SeenAt && photo - clean >= Lead;
    }

    /// <summary>How well the stamp's edges are found on the photo, and by chance on the regular card's clean picture. Null when the two
    /// clean pictures don't show a stamp there.</summary>
    public static (double Photo, double Clean)? Score(Mat card, Mat regular, Mat dated, int year)
    {
        var area = Area(year);
        var a = Edges(regular, 5, area); var b = Edges(dated, 1, area);
        try
        {
            using var k = new Mat(11, 11, MatType.CV_8U, Scalar.All(1));
            using var near = new Mat(); using var w = new Mat(); using var only = new Mat();
            Cv2.Dilate(a.Strength, near, k);
            Cv2.ScaleAdd(near, -1.3, b.Strength, w);
            Cv2.Subtract(w, Scalar.All(25), w);
            Cv2.Max(w, 0, w);
            Cv2.Min(w, 150, w);
            using var weight = new Mat(w, new Rect(Slack, Slack, area.Width, area.Height)).Clone();
            double total = Cv2.Sum(weight).Val0;
            if (total < (year >= 2021 ? 4000 : 8000)) return null;
            using var cos = new Mat(b.Cos, new Rect(Slack, Slack, area.Width, area.Height)).Clone();
            using var sin = new Mat(b.Sin, new Rect(Slack, Slack, area.Width, area.Height)).Clone();
            Cv2.Multiply(cos, weight, cos);
            Cv2.Multiply(sin, weight, sin);
            return (Find(card, cos, sin, area) / total, Find(regular, cos, sin, area) / total);
        }
        finally { a.Dispose(); b.Dispose(); }
    }

    private static double Find(Mat picture, Mat cos, Mat sin, Rect area)
    {
        using var e = Edges(picture, 6, area);
        using var x = new Mat(); using var y = new Mat(); using var sum = new Mat();
        Cv2.MatchTemplate(e.Cos, cos, x, TemplateMatchModes.CCorr);
        Cv2.MatchTemplate(e.Sin, sin, y, TemplateMatchModes.CCorr);
        Cv2.Add(x, y, sum);
        Cv2.MinMaxLoc(sum, out _, out double max);
        return max;
    }

    private readonly record struct EdgeMap(Mat Cos, Mat Sin, Mat Strength) : IDisposable
    {
        public void Dispose() { Cos.Dispose(); Sin.Dispose(); Strength.Dispose(); }
    }

    /// <summary>The area plus the slack around it: each edge's direction (its angle doubled) and strength.</summary>
    private static EdgeMap Edges(Mat bgr, double faint, Rect area)
    {
        using var sized = new Mat(); using var gray = new Mat(); using var f = new Mat(); using var soft = new Mat();
        Cv2.Resize(bgr, sized, new Size(W, H), 0, 0, InterpolationFlags.Area);
        Cv2.CvtColor(sized, gray, ColorConversionCodes.BGR2GRAY);
        gray.ConvertTo(f, MatType.CV_32F);
        Cv2.GaussianBlur(f, soft, new Size(0, 0), 1.6);
        using var allX = new Mat(); using var allY = new Mat();
        Cv2.Sobel(soft, allX, MatType.CV_32F, 1, 0);
        Cv2.Sobel(soft, allY, MatType.CV_32F, 0, 1);
        var part = new Rect(area.X - Slack, area.Y - Slack, area.Width + 2 * Slack, area.Height + 2 * Slack);
        using var gx = new Mat(allX, part).Clone(); using var gy = new Mat(allY, part).Clone();
        using var xx = new Mat(); using var yy = new Mat(); using var xy = new Mat(); using var len = new Mat(); using var diff = new Mat(); using var div = new Mat();
        Cv2.Multiply(gx, gx, xx);
        Cv2.Multiply(gy, gy, yy);
        Cv2.Multiply(gx, gy, xy, 2);
        Cv2.Add(xx, yy, len);
        Cv2.Subtract(xx, yy, diff);
        Cv2.Add(len, Scalar.All(faint * faint), div);
        var e = new EdgeMap(new Mat(), new Mat(), new Mat());
        Cv2.Divide(diff, div, e.Cos);
        Cv2.Divide(xy, div, e.Sin);
        Cv2.Sqrt(len, e.Strength);
        return e;
    }
}
