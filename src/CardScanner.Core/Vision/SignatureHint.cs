using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>Judged = the photo could be lined up with the clean print; Box is on a 488 x 680 card.</summary>
public sealed record SignatureHintResult(bool Judged, bool Signed, double? Score, Rect? Box);

/// <summary>
/// Signature hint: does the photo show pen marks that the clean print doesn't have? The straightened photo is lined up
/// with the catalog picture of the same printing and both are brought to the same light. Whatever is clearly darker,
/// lighter or a different color than anything the print has nearby is a candidate; glare, foil shine, frame lines,
/// fingers and the card's edge are sorted out by shape, and what's left is scored by how much it looks like one
/// hand-written mark. It's a hint ("looks signed?"), never an answer: the person confirms it.
///
/// Shine fades in and out where ink has a crisp edge, a finger is cut out with some room around it, and the print is made
/// as soft as the photo, because smeared letters look like ink.
///
/// Same as engine/signature.py in the machine app: change both together. Tried on 131 of Eric's normal photos, many of
/// them foils: 1 false alarm (a price sticker), 10 before the rules about shine, fingers and smeared letters. Pen drawn
/// onto those same photos is found on about 3 in 4. The 13 real signed cards were only tried before those rules. Thin or
/// small ink over dark art is often missed; thick black pen over dark art shows only in pieces, which count together (a real one,
/// 43 before and 83 now, and no false alarm on 325 normal photos).
/// </summary>
public static class SignatureHint
{
    private const int W = 488, H = 680;
    /// <summary>Normal cards: nearly all below 40; signed cards: 85 and up.</summary>
    public const double LooksSigned = 55;
    /// <summary>A pen mark's rim: at least this share is a sharp edge the print doesn't have.</summary>
    private const double CrispRim = .3;
    /// <summary>Fewer matching spots: not lined up well enough to compare.</summary>
    private const int MinMatches = 50;
    /// <summary>More of the card than this is unlike the print: lined up wrong.</summary>
    private const double MostDifferent = .15;
    private static readonly SignatureHintResult NotJudged = new(false, false, null, null);

    public static SignatureHintResult Of(byte[] cardJpeg, string referencePath)
    {
        using var card = Cv2.ImDecode(cardJpeg, ImreadModes.Color);
        using var reference = Cv2.ImRead(referencePath, ImreadModes.Color);
        return card.Empty() || reference.Empty() ? NotJudged : Of(card, reference);
    }

    /// <summary>card: the straightened photo; reference: the catalog picture of the same printing.</summary>
    public static SignatureHintResult Of(Mat cardBgr, Mat referenceBgr)
    {
        using var small = new Mat();
        using var reference = new Mat();
        Cv2.Resize(cardBgr, small, new Size(W, H), 0, 0, InterpolationFlags.Area);
        Cv2.Resize(referenceBgr, reference, new Size(W, H), 0, 0, InterpolationFlags.Area);
        if (Align(small, reference) is not { } aligned) return NotJudged;
        using var card = aligned.Card;
        using var whole = aligned.Valid;
        int m0 = (int)(W * .045);
        using var frame = new Mat(H, W, MatType.CV_8UC1, Scalar.Black);
        Cv2.Rectangle(frame, new Rect(m0, m0, W - 2 * m0, H - 2 * m0), Scalar.White, -1);
        using var valid = new Mat();
        using (var k = Round(11)) Cv2.Erode(whole, valid, k);
        using (var finger = Finger(card, reference, valid)) valid.SetTo(Scalar.Black, finger);
        Cv2.BitwiseAnd(valid, frame, valid);
        if (Cv2.CountNonZero(valid) < W * H / 4) return NotJudged;
        var (photo, s, crisp) = Difference(card, reference, valid);
        valid.GetArray(out byte[] real);
        if (s.Where((x, i) => real[i] != 0 && x > 1).Count() > MostDifferent * real.Count(x => x != 0)) return NotJudged;
        using var keep = Strokes(s, valid);
        var (score, box) = Score(photo, s, crisp, keep);
        // black pen over dark art shows only in pieces: what's about as dark as the darkest print counts as one mark, pieces further apart too
        if (score < LooksSigned)
        {
            double black = Percentile(Array.ConvertAll(photo[0], x => (byte)x), real, 2) + 20;
            using var dark = Strokes([.. s.Select((x, i) => photo[0][i] < black ? x : 0)], valid);
            if (Score(photo, s, crisp, dark, 61) is var pen && pen.Score > score) (score, box) = pen;
        }
        return new(true, score >= LooksSigned, Math.Round(score, 1), box);
    }

    private static Mat Round(int n) => Cv2.GetStructuringElement(MorphShapes.Ellipse, new Size(n, n));

    /// <summary>The card laid exactly over the clean picture, and which of its pixels are real.</summary>
    private static (Mat Card, Mat Valid)? Align(Mat card, Mat reference)
    {
        using var sift = OpenCvSharp.Features2D.SIFT.Create(1500);
        using Mat ga = new(), gb = new(), da = new(), db = new();
        Cv2.CvtColor(card, ga, ColorConversionCodes.BGR2GRAY);
        Cv2.CvtColor(reference, gb, ColorConversionCodes.BGR2GRAY);
        sift.DetectAndCompute(ga, null, out var ka, da);
        sift.DetectAndCompute(gb, null, out var kb, db);
        if (ka.Length < 8 || kb.Length < 8) return null;
        using var matcher = new BFMatcher(NormTypes.L2);
        var good = matcher.KnnMatch(da, db, 2).Where(p => p.Length == 2 && p[0].Distance < 0.75 * p[1].Distance).Select(p => p[0]).ToList();
        if (good.Count < MinMatches) return null;
        using var inliers = new Mat();
        using var m = Cv2.FindHomography(good.Select(g => new Point2d(ka[g.QueryIdx].Pt.X, ka[g.QueryIdx].Pt.Y)),
            good.Select(g => new Point2d(kb[g.TrainIdx].Pt.X, kb[g.TrainIdx].Pt.Y)), HomographyMethods.Ransac, 3, inliers);
        if (m.Empty() || Cv2.CountNonZero(inliers) < MinMatches) return null;
        using var whole = new Mat(H, W, MatType.CV_8UC1, Scalar.White);
        Mat laid = new(), valid = new();
        Cv2.WarpPerspective(card, laid, m, new Size(W, H));
        Cv2.WarpPerspective(whole, valid, m, new Size(W, H));
        return (laid, valid);
    }

    /// <summary>One of the print's Lab channels in the photo's light.</summary>
    private static float[] SameLight(byte[] photo, byte[] print, byte[] valid)
    {
        double[] from = Percentiles(print, valid), to = Percentiles(photo, valid);
        for (int i = 0; i < from.Length; i++) from[i] += i * 1e-3;
        var lut = Enumerable.Range(0, 256).Select(x => (float)Interpolate(x, from, to)).ToArray();
        return Array.ConvertAll(print, x => lut[x]);
    }

    /// <summary>Where a finger lies on the card, with some room around it: wide, skin colored, not in the print, in from
    /// the edge. 255 = finger.</summary>
    private static Mat Finger(Mat card, Mat reference, Mat valid)
    {
        valid.GetArray(out byte[] v);
        byte[][] photo = Lab(card), print = Lab(reference);
        float[][] p = new float[3][], r = new float[3][];
        for (int c = 0; c < 3; c++)
        {
            using Mat pm = ToMat(Array.ConvertAll(photo[c], x => (float)x)), rm = ToMat(SameLight(photo[c], print[c], v));
            Cv2.GaussianBlur(pm, pm, new Size(13, 13), 2);
            Cv2.GaussianBlur(rm, rm, new Size(13, 13), 2);
            pm.GetArray(out p[c]);
            rm.GetArray(out r[c]);
        }
        var skin = new byte[W * H];
        for (int i = 0; i < skin.Length; i++)
        {
            float l = p[0][i], a = p[1][i], b = p[2][i], dl = (l - r[0][i]) * .6f, da = a - r[1][i], db = b - r[2][i];
            if (v[i] != 0 && l > 75 && a > 136 && a < 170 && b > 132 && b < 165 && Math.Sqrt(dl * dl + da * da + db * db) > 18) skin[i] = 1;
        }
        using Mat m = ToMat(skin), labels = new(), stats = new(), centers = new();
        using (var k = Round(31)) Cv2.MorphologyEx(m, m, MorphTypes.Open, k);                                  // pens are far thinner
        int n = Cv2.ConnectedComponentsWithStats(m, labels, stats, centers, PixelConnectivity.Connectivity8, MatType.CV_32S);
        labels.GetArray(out int[] lab);
        var finger = new bool[n];
        for (int i = 1; i < n; i++)
        {
            int x = stats.At<int>(i, 0), y = stats.At<int>(i, 1), w = stats.At<int>(i, 2), h = stats.At<int>(i, 3);
            finger[i] = stats.At<int>(i, 4) > 2500 && (x < 12 || y < 12 || x + w > W - 12 || y + h > H - 12);
        }
        var o = ToMat(Array.ConvertAll(lab, x => (byte)(finger[x] ? 255 : 0)));
        using (var k = Round(61)) Cv2.Dilate(o, o, k);
        return o;
    }

    /// <summary>How sharply the picture changes at each spot.</summary>
    private static Mat Steps(Mat x)
    {
        using Mat soft = new(), dx = new(), dy = new();
        Cv2.GaussianBlur(x, soft, new Size(7, 7), 1);
        Cv2.Sobel(soft, dx, MatType.CV_32F, 1, 0);
        Cv2.Sobel(soft, dy, MatType.CV_32F, 0, 1);
        var o = new Mat();
        Cv2.Magnitude(dx, dy, o);
        return o;
    }

    /// <summary>crisp = max(crisp, how much sharper the photo is than any of the prints nearby)</summary>
    private static void Sharper(float[] crisp, Mat near, float times, Mat photo, params Mat[] prints)
    {
        using var most = Steps(prints[0]);
        foreach (var print in prints.Skip(1)) { using var x = Steps(print); Cv2.Max(most, x, most); }
        Cv2.Dilate(most, most, near);
        using var p = Steps(photo);
        Raise(crisp, p, most, 8 / times);
    }

    /// <summary>The print as soft as the photo: smeared letters are thicker than printed ones and would look like ink.</summary>
    private static Mat AsSoft(Mat print, Mat photo, byte[] valid)
    {
        double Detail(Mat x)
        {
            using var d = new Mat();
            Cv2.Laplacian(x, d, MatType.CV_32F);
            d.GetArray(out float[] px);
            double sum = 0;
            int n = 0;
            for (int i = 0; i < px.Length; i++) if (valid[i] != 0) { sum += Math.Abs(px[i]); n++; }
            return sum / n;
        }
        double want = Detail(photo);
        if (Detail(print) <= want) return print.Clone();
        var soft = new Mat();
        foreach (double sigma in new[] { .6, .9, 1.2, 1.6, 2, 2.5, 3 })
        {
            Cv2.GaussianBlur(print, soft, new Size(19, 19), sigma);
            if (Detail(soft) <= want) break;
        }
        return soft;
    }

    /// <summary>The photo's Lab channels, how far each pixel is outside what the clean print has nearby (1 = just
    /// noticeable), and where the photo has a crisp edge that the print doesn't have nearby.</summary>
    private static (float[][] Photo, float[] S, byte[] Crisp) Difference(Mat card, Mat reference, Mat valid)
    {
        valid.GetArray(out byte[] v);
        byte[][] p = Lab(card), r0 = Lab(reference);
        float[] s = new float[W * H], sharp = new float[W * H];
        using Mat near = Round(9), thin = Round(5);             // "nearby" allows for a small misfit; the 5 px steps
        for (int c = 0; c < 3; c++)                              // take thin printed letters out
        {
            // the print in the photo's light: overall first, then slowly varying over the card
            var r = SameLight(p[c], r0[c], v);
            var d = new byte[W * H];
            for (int i = 0; i < r.Length; i++) d[i] = v[i] == 0 ? (byte)128 : U8(p[c][i] - r[i] + 128);
            using (var drift = ToMat(d))
            {
                Cv2.MedianBlur(drift, drift, 61);
                Cv2.Blur(drift, drift, new Size(31, 31));
                drift.GetArray(out d);
            }
            for (int i = 0; i < r.Length; i++) r[i] += d[i] - 128f;
            var pf = Array.ConvertAll(p[c], x => (float)x);
            if (c == 0)
            {
                using Mat pm = ToMat(pf), rm = ToMat(r), soft = AsSoft(rm, pm, v), a = new(), b = new(), b2 = new(), most = new();
                Cv2.MorphologyEx(pm, a, MorphTypes.Close, thin);
                Cv2.MorphologyEx(rm, b, MorphTypes.Close, thin);
                Cv2.MorphologyEx(soft, b2, MorphTypes.Close, thin);
                Sharper(sharp, near, 1, a, b, b2);
                Cv2.Min(b, b2, most);
                Cv2.Erode(most, most, near);
                Raise(s, most, a, 22);                           // dark ink
                Cv2.MorphologyEx(pm, a, MorphTypes.Open, thin);
                Cv2.MorphologyEx(rm, b, MorphTypes.Open, thin);
                Cv2.MorphologyEx(soft, b2, MorphTypes.Open, thin);
                Sharper(sharp, near, 1, a, b, b2);
                Cv2.Max(b, b2, most);
                Cv2.Dilate(most, most, near);
                Raise(s, a, most, 30);                           // light ink
            }
            else
            {
                using Mat pm = ToMat(p[c]), rm = ToMat(Array.ConvertAll(r, U8)), edge = new();
                Cv2.MedianBlur(pm, pm, 5);
                Cv2.MedianBlur(rm, rm, 5);
                using Mat a = new(), b = new();
                pm.ConvertTo(a, MatType.CV_32F);
                rm.ConvertTo(b, MatType.CV_32F);
                Cv2.Dilate(b, edge, near);
                Raise(s, a, edge, 13);                           // colored ink
                Cv2.Erode(b, edge, near);
                Raise(s, edge, a, 13);
                Sharper(sharp, near, 1.6f, a, b);
            }
        }
        for (int i = 0; i < s.Length; i++) if (v[i] == 0) s[i] = 0;
        using var crisp = ToMat(Array.ConvertAll(sharp, x => (byte)(x > 5 ? 1 : 0)));
        using (var k = Round(3)) Cv2.Dilate(crisp, crisp, k);
        crisp.GetArray(out byte[] edges);
        return (Array.ConvertAll(p, x => Array.ConvertAll(x, y => (float)y)), s, edges);
    }

    /// <summary>s = max(s, (a - b) / per)</summary>
    private static void Raise(float[] s, Mat a, Mat b, float per)
    {
        a.GetArray(out float[] x);
        b.GetArray(out float[] y);
        for (int i = 0; i < s.Length; i++) s[i] = Math.Max(s[i], (x[i] - y[i]) / per);
    }

    private static byte[][] Lab(Mat bgr)
    {
        using var lab = new Mat();
        Cv2.CvtColor(bgr, lab, ColorConversionCodes.BGR2Lab);
        var planes = Cv2.Split(lab);
        try { return planes.Select(x => { x.GetArray(out byte[] d); return d; }).ToArray(); }
        finally { foreach (var x in planes) x.Dispose(); }
    }

    private static byte U8(float x) => (byte)Math.Clamp(x, 0f, 255f);

    private static Mat ToMat(byte[] d) { var m = new Mat(H, W, MatType.CV_8UC1); m.SetArray(d); return m; }
    private static Mat ToMat(float[] d) { var m = new Mat(H, W, MatType.CV_32FC1); m.SetArray(d); return m; }

    /// <summary>25 even steps from the 1st to the 99th percentile of the real pixels.</summary>
    private static double[] Percentiles(byte[] x, byte[] valid) => Percentiles(x, valid, [.. Enumerable.Range(0, 25).Select(i => 1 + i * 98 / 24.0)]);
    private static double Percentile(byte[] x, byte[] valid, double at) => Percentiles(x, valid, [at])[0];

    private static double[] Percentiles(byte[] x, byte[] valid, double[] which)
    {
        var count = new int[256];
        int n = 0;
        for (int i = 0; i < x.Length; i++) if (valid[i] != 0) { count[x[i]]++; n++; }
        int At(int k) { int c = 0; for (int i = 0; i < 256; i++) if ((c += count[i]) > k) return i; return 255; }
        return which.Select(p =>
        {
            double at = p / 100 * (n - 1);
            int k = (int)at, lo = At(k);
            return lo + (at - k) * (At(Math.Min(k + 1, n - 1)) - lo);
        }).ToArray();
    }

    private static double Interpolate(double x, double[] from, double[] to)
    {
        if (x <= from[0]) return to[0];
        if (x >= from[^1]) return to[^1];
        int i = 1;
        while (from[i] < x) i++;
        return to[i - 1] + (to[i] - to[i - 1]) * (x - from[i - 1]) / (from[i] - from[i - 1]);
    }

    /// <summary>The marks that could be pen strokes.</summary>
    private static Mat Strokes(float[] s, Mat valid)
    {
        int m0 = (int)(W * .045), ex = (int)(W * .13), ey = (int)(H * .09);
        var hi = Array.ConvertAll(s, x => (byte)(x > 1 ? 1 : 0));
        using (var all = ToMat(hi))
        {
            // thin lines running straight along the card: a frame that's a hair off
            using Mat across = new(), down = new(), thick = new(), row = Mat.Ones(1, 61, MatType.CV_8UC1).ToMat(), column = Mat.Ones(61, 1, MatType.CV_8UC1).ToMat();
            using Mat k15 = Round(15), k5 = Round(5);
            Cv2.MorphologyEx(all, across, MorphTypes.Open, row);
            Cv2.MorphologyEx(all, down, MorphTypes.Open, column);
            Cv2.MorphologyEx(all, thick, MorphTypes.Open, k15);
            Cv2.Dilate(thick, thick, k5);
            across.GetArray(out byte[] a); down.GetArray(out byte[] b); thick.GetArray(out byte[] t);
            for (int i = 0; i < hi.Length; i++) if ((a[i] | b[i]) != 0 && t[i] == 0) hi[i] = 0;
        }
        byte[] edge;
        using (Mat gone = new(), k15 = Round(15))
        {
            Cv2.Compare(valid, 0, gone, CmpTypes.EQ);
            Cv2.Dilate(gone, gone, k15);
            gone.GetArray(out edge);
        }
        using Mat marks = ToMat(hi), distance = new(), labels = new(), stats = new(), centers = new();
        Cv2.DistanceTransform(marks, distance, DistanceTypes.L2, DistanceTransformMasks.Mask3);
        distance.GetArray(out float[] dist);
        int n = Cv2.ConnectedComponentsWithStats(marks, labels, stats, centers, PixelConnectivity.Connectivity8, MatType.CV_32S);
        labels.GetArray(out int[] lab);
        var keep = new byte[W * H];
        for (int i = 1; i < n; i++)
        {
            int x = stats.At<int>(i, 0), y = stats.At<int>(i, 1), w = stats.At<int>(i, 2), h = stats.At<int>(i, 3), area = stats.At<int>(i, 4);
            if (area < 40 || Math.Max(w, h) < 14) continue;
            var pixels = new List<int>(area);
            for (int yy = y; yy < y + h; yy++)
                for (int xx = x; xx < x + w; xx++) if (lab[yy * W + xx] == i) pixels.Add(yy * W + xx);
            double wide = pixels.Max(q => dist[q]) * 2.0;
            if (wide > 60 || wide > 14 && area < 1.5 * wide * wide) continue;                             // a patch of light, not a stroke
            if (x + w <= ex || x >= W - ex || y + h <= ey || y >= H - ey) continue;                        // all in the card's border
            if (x <= m0 + 3 && x + w < W * .2 || x + w >= W - m0 - 3 && x > W * .8) continue;              // a finger holding the card
            if (Math.Min(w, h) < 14 && Math.Max(w, h) > 5 * Math.Min(w, h)) continue;                      // a straight line
            if (pixels.Count(q => edge[q] != 0) > .2 * area) continue;                                     // runs along the edge of the photo
            foreach (int q in pixels) keep[q] = 1;
        }
        return ToMat(keep);
    }

    /// <summary>The mark that looks most like handwriting: its score and box.</summary>
    private static (double Score, Rect? Box) Score(float[][] photo, float[] s, byte[] crisp, Mat keep, int join = 25)
    {
        using Mat groups = new(), labels = new();
        using (var k = Round(join)) Cv2.Dilate(keep, groups, k);
        int n = Cv2.ConnectedComponents(groups, labels);
        labels.GetArray(out int[] lab);
        keep.GetArray(out byte[] ink);
        byte[] inner;
        using (Mat shrunk = new(), k3 = Round(3)) { Cv2.Erode(keep, shrunk, k3); shrunk.GetArray(out inner); }
        var members = Enumerable.Range(0, n).Select(_ => new List<int>()).ToArray();
        for (int i = 0; i < ink.Length; i++) if (ink[i] != 0) members[lab[i]].Add(i);
        double best = 0;
        Rect? where = null;
        foreach (var m in members.Skip(1))
        {
            if (m.Count < 60) continue;
            int x0 = m.Min(q => q % W), x1 = m.Max(q => q % W), y0 = m[0] / W, y1 = m[^1] / W, w = x1 - x0 + 1, h = y1 - y0 + 1;
            if (m.Count < .1 * w * h) continue;
            var rim = m.Where(q => inner[q] == 0).ToList();
            if (rim.Count(q => crisp[q] != 0) < CrispRim * rim.Count) continue;                            // fades in and out: foil shine or a shadow
            double strength = Median(m.Select(q => s[q]));
            double[] mid = photo.Select(c => Median(m.Select(q => c[q]))).ToArray();
            double same = m.Count(q =>
            {
                double l = (photo[0][q] - mid[0]) * .6, a = photo[1][q] - mid[1], b = photo[2][q] - mid[2];
                return Math.Sqrt(l * l + a * a + b * b) < 16;
            }) / (double)m.Count;
            if (strength >= 2.5) same = Math.Max(same, .5);                                                // ink in two colors, or with an outline
            double score = Math.Sqrt(m.Count) * Math.Min(strength, 2.5) * same * Math.Min(1, Math.Max(w, h) / 140.0);
            if (score > best) (best, where) = (score, new Rect(x0, y0, w, h));
        }
        return (best, where);
    }

    private static double Median(IEnumerable<float> values)
    {
        var v = values.ToArray();
        Array.Sort(v);
        return (v[(v.Length - 1) / 2] + (double)v[v.Length / 2]) / 2;
    }
}
