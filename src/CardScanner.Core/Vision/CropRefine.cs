using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>
/// Straightens the card by lining the photo up against the catalog image of the matched card (like laying
/// one transparency over another), instead of trusting four corners guessed from the photo alone. Rounded
/// corners, sleeves and glare can push a corner off by a few pixels and turn the card into a trapezoid;
/// the printed card itself can't lie about where its frame and text are.
///
/// Measured on 332 photos from the v0.2.8 test (how far the final crop's corners are from the true card
/// edges): one pass limited to 8% left 47 crops more than 2% off, mostly double-sleeved cards it refused
/// to move; two passes allowing 15% leave 9. When it can't lock on, <see cref="Find"/> looks for the card in the whole
/// photo; when that isn't sure either, the normal crop stays.
///
/// Same as crop_refine in the machine app (engine/vision.py): change both together.
/// </summary>
public static class CropRefine
{
    private const int Wd = 244, Hd = 340;

    /// <summary>First pass may move a corner up to this far (fraction of card width): double sleeves
    /// often put the first outline on the outer sleeve, 8-11% off.</summary>
    private const double MaxMove = 0.15, PolishMove = 0.05;
    /// <summary>Moves over 8% must also line up well (ECC correlation), so a bad lock can't distort the card.</summary>
    private const double BigMove = 0.08, BigMoveMinFit = 0.5;

    /// <summary>A crop can settle a little crooked. On 221 photos of Dec 31, 2026: 0.94 is usual, and the 17 under 0.8 were such crops or
    /// had a finger or strong light on them. Looking for the whole card put 9 of them right.</summary>
    private const double GoodFit = 0.80, BetterBy = 0.03;

    /// <summary>New corners (photo coordinates, TL TR BR BL), or null to keep the original ones.
    /// Two passes: a coarse lock that may move far, then a polish from the new crop.</summary>
    public static Point2f[]? Refine(Mat photo, Point2f[] corners, Mat reference, bool upsideDown)
    {
        if (corners.Length != 4) return null;
        using var refSmall = new Mat();
        Cv2.Resize(reference, refSmall, new Size(Wd, Hd), 0, 0, InterpolationFlags.Area);
        if (upsideDown) Cv2.Rotate(refSmall, refSmall, RotateFlags.Rotate180);
        using var b = Gray(refSmall);
        var first = Pass(photo, corners, b, MaxMove) ?? Find(photo, corners, reference, upsideDown);
        if (first is null) return null;
        var nudged = Pass(photo, first, b, PolishMove) ?? first;
        double fit = Fit(photo, nudged, b);
        if (fit >= GoodFit || Find(photo, corners, reference, upsideDown) is not { } found) return nudged;
        found = Pass(photo, found, b, PolishMove) ?? found;
        return Fit(photo, found, b) >= fit + BetterBy ? found : nudged;
    }

    /// <summary>The whole photo, to start from when no card outline was found.</summary>
    public static Point2f[] Whole(Mat photo) => [new(0, 0), new(photo.Width - 1, 0), new(photo.Width - 1, photo.Height - 1), new(0, photo.Height - 1)];

    /// <summary>How well the crop matches the clean picture, 1 at best.</summary>
    private static double Fit(Mat photo, Point2f[] corners, Mat refGray)
    {
        using var card = CardDetector.Warp(photo, corners, Wd, Hd);
        using var a = Gray(card);
        using var r = new Mat();
        Cv2.MatchTemplate(a, refGray, r, TemplateMatchModes.CCoeffNormed);
        return r.At<float>(0, 0);
    }

    /// <summary>The crop is too far off to be nudged into place (the phone took the edge of the desk mat for the card's, or a
    /// hand is in the way): find the print anywhere in the photo by its details. Only when many of them, spread over
    /// the card, agree on one place that has a card's shape.</summary>
    internal static Point2f[]? Find(Mat photo, Point2f[] corners, Mat reference, bool upsideDown)
    {
        const int W = 488, H = 680, Side = 1600, MinMatches = 80;
        double scale = Math.Min(1, Side / (double)Math.Max(photo.Width, photo.Height));
        using Mat small = new(), print = new(), ga = new(), gb = new(), da = new(), db = new();
        Cv2.Resize(photo, small, new Size(), scale, scale, InterpolationFlags.Area);
        Cv2.Resize(reference, print, new Size(W, H), 0, 0, InterpolationFlags.Area);
        if (upsideDown) Cv2.Rotate(print, print, RotateFlags.Rotate180);
        using var clahe = Cv2.CreateCLAHE(2, new Size(8, 8));
        Cv2.CvtColor(print, ga, ColorConversionCodes.BGR2GRAY);
        Cv2.CvtColor(small, gb, ColorConversionCodes.BGR2GRAY);
        clahe.Apply(ga, ga);
        clahe.Apply(gb, gb);
        using var sift = OpenCvSharp.Features2D.SIFT.Create(3000);
        sift.DetectAndCompute(ga, null, out var ka, da);
        sift.DetectAndCompute(gb, null, out var kb, db);
        if (ka.Length < MinMatches || kb.Length < MinMatches) return null;
        using var matcher = new BFMatcher(NormTypes.L2);
        var good = matcher.KnnMatch(da, db, 2).Where(p => p.Length == 2 && p[0].Distance < .75 * p[1].Distance).Select(p => p[0]).ToList();
        if (good.Count < MinMatches) return null;
        using var inliers = new Mat();
        using var m = Cv2.FindHomography(good.Select(g => new Point2d(ka[g.QueryIdx].Pt.X, ka[g.QueryIdx].Pt.Y)),
            good.Select(g => new Point2d(kb[g.TrainIdx].Pt.X, kb[g.TrainIdx].Pt.Y)), HomographyMethods.Ransac, 4, inliers);
        if (m.Empty() || Cv2.CountNonZero(inliers) < MinMatches) return null;
        inliers.GetArray(out byte[] counts);
        var on = good.Where((_, i) => counts[i] != 0).Select(g => ka[g.QueryIdx].Pt).ToList();
        // the same art in another frame only agrees on the art, and says nothing about where the card's edges are
        if (Middle(on.Select(p => p.X)) < .45 * W || Middle(on.Select(p => p.Y)) < .6 * H) return null;
        var found = Cv2.PerspectiveTransform([new Point2f(0, 0), new(W, 0), new(W, H), new(0, H)], m).Select(p => new Point2f((float)(p.X / scale), (float)(p.Y / scale))).ToArray();
        return IsCard(found, corners, photo) ? found : null;
    }

    /// <summary>How far the middle 90% reaches.</summary>
    private static double Middle(IEnumerable<float> values)
    {
        var v = values.Order().ToList();
        return v[(int)(v.Count * .95)] - v[(int)(v.Count * .05)];
    }

    /// <summary>A card's shape (seen nearly from above), the same way up as the first crop, and mostly in the photo.</summary>
    private static bool IsCard(Point2f[] c, Point2f[] first, Mat photo)
    {
        if (!Cv2.IsContourConvex(c)) return false;
        double top = c[0].DistanceTo(c[1]), right = c[1].DistanceTo(c[2]), bottom = c[2].DistanceTo(c[3]), left = c[3].DistanceTo(c[0]);
        if (Math.Min(top, bottom) < .85 * Math.Max(top, bottom) || Math.Min(left, right) < .85 * Math.Max(left, right)) return false;
        if (Math.Abs((top + bottom) / (left + right) * 88 / 63 - 1) > .12) return false;
        var (up, was) = (c[1] - c[0], first[1] - first[0]);
        if (up.X * was.X + up.Y * was.Y <= 0) return false;
        double edge = .12 * (left + right) / 2;
        return c.All(p => p.X > -edge && p.Y > -edge && p.X < photo.Width + edge && p.Y < photo.Height + edge);
    }

    private static Point2f[]? Pass(Mat photo, Point2f[] corners, Mat refGray, double maxMove)
    {
        using var card = CardDetector.Warp(photo, corners, Wd, Hd);
        using var a = Gray(card);
        using var warp = Mat.Eye(3, 3, MatType.CV_32F).ToMat();
        double fit;
        try
        {
            fit = Cv2.FindTransformECC(refGray, a, warp, MotionTypes.Homography,
                new TermCriteria(CriteriaTypes.Eps | CriteriaTypes.Count, 200, 1e-5), null, 5);
        }
        catch (OpenCVException) { return null; }   // didn't converge

        Point2f[] frame = [new(0, 0), new(Wd - 1, 0), new(Wd - 1, Hd - 1), new(0, Hd - 1)];
        var inCard = Cv2.PerspectiveTransform(frame, warp);
        double move = inCard.Zip(frame).Max(p => Math.Max(Math.Abs(p.First.X - p.Second.X), Math.Abs(p.First.Y - p.Second.Y))) / Wd;
        // Moved too far from the starting crop, or a big move that doesn't line up well: don't trust it.
        if (move > maxMove || move > BigMove && fit < BigMoveMinFit) return null;
        using var toPhoto = Cv2.GetPerspectiveTransform(frame, corners);
        return Cv2.PerspectiveTransform(inCard, toPhoto);
    }

    private static Mat Gray(Mat bgr)
    {
        using var g = new Mat();
        Cv2.CvtColor(bgr, g, ColorConversionCodes.BGR2GRAY);
        Cv2.GaussianBlur(g, g, new Size(5, 5), 0);
        var f = new Mat();
        g.ConvertTo(f, MatType.CV_32F);
        return f;
    }
}
