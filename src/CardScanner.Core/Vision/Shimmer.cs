using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>
/// The rainbow a foil shows in a photo. The straightened photo is compared with the card's clean picture: what's left after the light's
/// own tint is taken out is one color at most on a non-foil (a warm lamp, a glossy reflection), and runs through several on a foil.
/// Fingers, stickers and the holo stamp are left out, and strongly colored art counts less.
/// Measured on 405 photos Eric checked himself (Dec 31, 2026): 46 of 108 foils score 2.0 or more and none of 297 non-foils (highest 1.96).
/// Of these, 53 foils and 74 non-foils weren't looked at while making it: 10 and 0. So it only ever speaks for foil, never against it,
/// and a readable ★ or • wins. sorter: engine/vision.py shimmer_score, change together.
/// </summary>
public static class Shimmer
{
    public const double FoilAt = 2.0;
    private const int W = 244, H = 340;

    /// <summary>How far the photo's leftover colors spread in every direction; 0 when a picture can't be read.</summary>
    public static double Score(byte[] cardJpeg, string cleanPicture)
    {
        if (cardJpeg.Length == 0) return 0;
        using var card = Cv2.ImDecode(cardJpeg, ImreadModes.Color);
        using var clean = Cv2.ImRead(cleanPicture, ImreadModes.Color);
        return card.Empty() || clean.Empty() ? 0 : Score(card, clean);
    }

    public static double Score(Mat card, Mat clean)
    {
        var use = Usable(card, clean);
        var (l, a, b) = Lab(card, new Size(W, H), 3);
        var (rl, ra, rb) = Lab(clean, new Size(W, H), 3);
        int n = use.Count(u => u);
        if (n < W * H / 3) return 0;                       // mostly covered

        // The light's tint: the photo's color as a smooth function of the clean picture's color and the place on the card, fitted so
        // that spots that don't follow it count less and less.
        const int K = 14;
        var x = new double[n * K]; var ta = new double[n]; var tb = new double[n]; var at = new int[n];
        for (int i = 0, k = 0; i < use.Length; i++)
        {
            if (!use[i]) continue;
            double px = (double)(i % W) / W - .5, py = (double)(i / W) / H - .5, L = rl[i] / 50 - 1, A = ra[i] / 30, B = rb[i] / 30;
            double[] v = [1, px, py, L, A, B, L * L, A * A, B * B, A * B, L * A, L * B, px * L, py * L];
            Array.Copy(v, 0, x, k * K, K);
            ta[k] = a[i]; tb[k] = b[i]; at[k++] = i;
        }
        var w = Enumerable.Repeat(1.0, n).ToArray();
        var da = new double[n]; var db = new double[n]; var e = new double[n];
        for (int round = 0; round < 6; round++)
        {
            using var m = new Mat(K, K, MatType.CV_64F, Scalar.All(0));
            using var y = new Mat(K, 2, MatType.CV_64F, Scalar.All(0));
            var mm = new double[K, K]; var yy = new double[K, 2];
            for (int k = 0; k < n; k++)
            {
                double ww = w[k] * w[k]; int o = k * K;
                for (int i = 0; i < K; i++)
                {
                    double q = x[o + i] * ww;
                    yy[i, 0] += q * ta[k]; yy[i, 1] += q * tb[k];
                    for (int j = i; j < K; j++) mm[i, j] += q * x[o + j];
                }
            }
            for (int i = 0; i < K; i++)
            {
                y.Set(i, 0, yy[i, 0]); y.Set(i, 1, yy[i, 1]);
                for (int j = i; j < K; j++) { m.Set(i, j, mm[i, j]); m.Set(j, i, mm[i, j]); }
            }
            using var c = new Mat();
            if (!Cv2.Solve(m, y, c, DecompTypes.SVD)) return 0;
            var ca = new double[K]; var cb = new double[K];
            for (int i = 0; i < K; i++) { ca[i] = c.At<double>(i, 0); cb[i] = c.At<double>(i, 1); }
            for (int k = 0; k < n; k++)
            {
                double fa = 0, fb = 0; int o = k * K;
                for (int i = 0; i < K; i++) { fa += x[o + i] * ca[i]; fb += x[o + i] * cb[i]; }
                da[k] = ta[k] - fa; db[k] = tb[k] - fb; e[k] = Math.Sqrt(da[k] * da[k] + db[k] * db[k]);
            }
            var sorted = (double[])e.Clone(); Array.Sort(sorted);
            double s = 1.5 * ((n % 2 == 1 ? sorted[n / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) + .5);
            for (int k = 0; k < n; k++) w[k] = 1 / Math.Sqrt(1 + e[k] / s * (e[k] / s));
        }

        // What's left, smoothed (shimmer comes in wide bands), counting colorful print less.
        var weight = new float[W * H]; var wa = new float[W * H]; var wb = new float[W * H];
        for (int k = 0; k < n; k++)
        {
            int i = at[k];
            double chroma2 = ra[i] * ra[i] + rb[i] * rb[i];
            weight[i] = (float)(1 / (1 + chroma2 / 625));
            wa[i] = (float)da[k] * weight[i]; wb[i] = (float)db[k] * weight[i];
        }
        var sw = Smooth(weight, 9); var sa = Smooth(wa, 9); var sb = Smooth(wb, 9);
        double sum = 0, ma = 0, mb = 0;
        foreach (int i in at) { sum += weight[i]; ma += weight[i] * sa[i] / (sw[i] + .05); mb += weight[i] * sb[i] / (sw[i] + .05); }
        ma /= sum; mb /= sum;
        double aa = 0, ab = 0, bb = 0;
        foreach (int i in at)
        {
            double p = sa[i] / (sw[i] + .05) - ma, q = sb[i] / (sw[i] + .05) - mb;
            aa += weight[i] * p * p; ab += weight[i] * p * q; bb += weight[i] * q * q;
        }
        aa /= sum; ab /= sum; bb /= sum;
        // One leftover color spreads along a line; only a rainbow is wide across it too.
        double small = (aa + bb) / 2 - Math.Sqrt((aa - bb) * (aa - bb) / 4 + ab * ab);
        return Math.Sqrt(Math.Max(0, small));
    }

    /// <summary>The spots to compare: not the outer edge, not the holo stamp, and nothing that lies on the card (its print doesn't
    /// show there, or it's skin-colored, without detail, and comes in from the side).</summary>
    private static bool[] Usable(Mat card, Mat clean)
    {
        var size = new Size(2 * W, 2 * H);
        using var g = Detail(card, size); using var r = Detail(clean, size);
        using var vg = Mean(g, g); using var vr = Mean(r, r); using var both = Mean(g, r);
        vg.GetArray(out float[] va); vr.GetArray(out float[] vb); both.GetArray(out float[] cross);
        var (_, la, lb) = Lab(card, size, 4);
        var covered = new byte[va.Length]; var skin = new byte[va.Length];
        for (int i = 0; i < va.Length; i++)
        {
            covered[i] = (byte)(vb[i] > 30 && cross[i] < .35 * Math.Sqrt(va[i] * vb[i] + 20) ? 1 : 0);
            double hue = Math.Atan2(lb[i], la[i]) * 180 / Math.PI;
            skin[i] = (byte)(i >= 8 * size.Width && Math.Sqrt(la[i] * la[i] + lb[i] * lb[i]) > 9 && hue is > -10 and < 75 && va[i] < 14 ? 1 : 0);
        }
        using var bad = Opened(covered, size, 9); using var sk = Opened(skin, size, 13);
        using var labels = new Mat(); using var stats = new Mat(); using var centers = new Mat();
        int count = Cv2.ConnectedComponentsWithStats(sk, labels, stats, centers);
        for (int c = 1; c < count; c++)
        {
            int right = stats.At<int>(c, 0) + stats.At<int>(c, 2), bottom = stats.At<int>(c, 1) + stats.At<int>(c, 3);
            if (stats.At<int>(c, 4) <= 1500 || (right < size.Width - 6 && bottom < size.Height - 6)) continue;
            using var here = new Mat();
            Cv2.Compare(labels, new Scalar(c), here, CmpTypes.EQ);
            bad.SetTo(new Scalar(1), here);
        }
        using var k = Cv2.GetStructuringElement(MorphShapes.Ellipse, new Size(61, 61));
        using var wide = new Mat(); using var small = new Mat();
        Cv2.Dilate(bad, wide, k);
        Cv2.Resize(wide, small, new Size(W, H), 0, 0, InterpolationFlags.Nearest);
        small.GetArray(out byte[] hidden);
        return [.. hidden.Select((h, i) => (x: i % W, y: i / W, h)).Select(p =>
            p.h == 0 && p.x >= 12 && p.x < W - 12 && p.y >= 14 && p.y < H - 14 && !(p.y >= 308 && p.x is >= 100 and < 146))];
    }

    private static Mat Opened(byte[] on, Size size, int k)
    {
        using var m = Mat.FromPixelData(size.Height, size.Width, MatType.CV_8U, on);
        using var kernel = new Mat(k, k, MatType.CV_8U, Scalar.All(1));
        var o = new Mat();
        Cv2.MorphologyEx(m, o, MorphTypes.Open, kernel);
        return o;
    }

    /// <summary>The fine print alone: blurred a little, minus blurred a lot.</summary>
    private static Mat Detail(Mat bgr, Size size)
    {
        using var gray = new Mat(); using var s = new Mat(); using var f = new Mat(); using var fine = new Mat(); using var coarse = new Mat();
        Cv2.CvtColor(bgr, gray, ColorConversionCodes.BGR2GRAY);
        Cv2.Resize(gray, s, size, 0, 0, InterpolationFlags.Area);
        s.ConvertTo(f, MatType.CV_32F);
        Cv2.GaussianBlur(f, fine, new Size(0, 0), 1.5);
        Cv2.GaussianBlur(fine, coarse, new Size(0, 0), 8);
        var d = new Mat();
        Cv2.Subtract(fine, coarse, d);
        return d;
    }

    private static Mat Mean(Mat a, Mat b)
    {
        using var p = new Mat();
        Cv2.Multiply(a, b, p);
        var m = new Mat();
        Cv2.GaussianBlur(p, m, new Size(0, 0), 12);
        return m;
    }

    private static float[] Smooth(float[] v, double sigma)
    {
        using var m = Mat.FromPixelData(H, W, MatType.CV_32F, v);
        using var s = new Mat();
        Cv2.GaussianBlur(m, s, new Size(0, 0), sigma);
        s.GetArray(out float[] r);
        return r;
    }

    private static (float[] L, float[] A, float[] B) Lab(Mat bgr, Size size, double blur)
    {
        using var s = new Mat(); using var f = new Mat(); using var soft = new Mat(); using var lab = new Mat();
        Cv2.Resize(bgr, s, size, 0, 0, InterpolationFlags.Area);
        s.ConvertTo(f, MatType.CV_32FC3, 1 / 255.0);
        Cv2.GaussianBlur(f, soft, new Size(0, 0), blur);
        Cv2.CvtColor(soft, lab, ColorConversionCodes.BGR2Lab);
        lab.GetArray(out Vec3f[] v);
        return ([.. v.Select(p => p.Item0)], [.. v.Select(p => p.Item1)], [.. v.Select(p => p.Item2)]);
    }
}
