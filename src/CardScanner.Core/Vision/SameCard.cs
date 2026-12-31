using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>Do two photos show the same print? Compares the photos with each other, so it also works for half a card, a card
/// on its side, or one that was read as the wrong printing. Two copies of one printing look the same too.</summary>
public static class SameCard
{
    /// <summary>On 31 pairs of real phone photos with the same name: the same print gave 296 or more matching points over 0.61 or more of the
    /// width squared; other art gave at most 112, or 328 on one small patch (the same rules text).</summary>
    private const int MinPoints = 200;
    private const double MinSpread = .4;
    private const int Side = 600;

    /// <summary>Null when a photo is missing or can't be compared.</summary>
    public static bool? Of(byte[] a, byte[] b)
    {
        if (a.Length == 0 || b.Length == 0) return null;
        using var ma = Gray(a);
        using var mb = Gray(b);
        if (ma is null || mb is null) return null;
        using var sift = OpenCvSharp.Features2D.SIFT.Create(1500);
        using Mat da = new(), db = new();
        sift.DetectAndCompute(ma, null, out var ka, da);
        sift.DetectAndCompute(mb, null, out var kb, db);
        if (ka.Length < MinPoints || kb.Length < MinPoints) return null;                     // too blurry to say
        using var matcher = new BFMatcher(NormTypes.L2);
        var good = matcher.KnnMatch(da, db, 2).Where(p => p.Length == 2 && p[0].Distance < 0.75 * p[1].Distance).Select(p => p[0]).ToList();
        if (good.Count < MinPoints) return false;
        using var inliers = new Mat();
        using var m = Cv2.FindHomography(good.Select(g => new Point2d(ka[g.QueryIdx].Pt.X, ka[g.QueryIdx].Pt.Y)),
            good.Select(g => new Point2d(kb[g.TrainIdx].Pt.X, kb[g.TrainIdx].Pt.Y)), HomographyMethods.Ransac, 6, inliers);
        if (m.Empty()) return false;
        inliers.GetArray(out byte[] fits);
        var at = good.Where((_, i) => fits[i] != 0).Select(g => ka[g.QueryIdx].Pt).ToList();
        if (at.Count < MinPoints) return false;
        double w = at.Max(p => p.X) - at.Min(p => p.X), h = at.Max(p => p.Y) - at.Min(p => p.Y);
        return w * h / (Side * Side) >= MinSpread;
    }

    private static Mat? Gray(byte[] jpeg)
    {
        using var full = Cv2.ImDecode(jpeg, ImreadModes.Grayscale);
        if (full.Empty()) return null;
        double s = Side / (double)Math.Min(full.Width, full.Height);
        using var small = new Mat();
        Cv2.Resize(full, small, new Size(), s, s, InterpolationFlags.Area);
        var even = new Mat();
        using var clahe = Cv2.CreateCLAHE(2, new Size(8, 8));
        clahe.Apply(small, even);
        return even;
    }
}
