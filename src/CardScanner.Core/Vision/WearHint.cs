using OpenCvSharp;

namespace CardScanner.Core.Vision;

/// <summary>What the edges of a card's picture say about its wear. Condition is null when they can't say.</summary>
public sealed record WearHintResult(string Text, string? Condition, double? Score);

/// <summary>Condition hint (not a grade): looks for white wear along the edges of a dark-bordered card. Same as the
/// machine app's engine/condition.py: in a thin band all round the edge, count pixels much lighter than the border's own
/// color. Light borders (white-bordered, borderless art) can't be judged this way, so the hint says so.</summary>
public static class WearHint
{
    public static WearHintResult Of(byte[] cardJpeg)
    {
        using var card = Cv2.ImDecode(cardJpeg, ImreadModes.Grayscale);
        return card.Empty() ? new("Couldn't open the photo.", null, null) : Of(card);
    }

    public static WearHintResult Of(Mat gray)
    {
        int w = gray.Width, h = gray.Height;
        int band = Math.Max(2, (int)Math.Round(Math.Min(h, w) * 0.012));
        Rect[] edges = [new(0, 0, w, band), new(0, h - band, w, band), new(0, 0, band, h), new(w - band, 0, band, h)];
        var count = new long[256];
        foreach (var e in edges) Count(gray, e, count);
        double baseLight = Median(count);
        if (baseLight > 110) return new("Light border: wear can't be judged from the photo.", null, null);
        double bright = Share(count, baseLight + 70);
        int c = band * 3;
        double corner = new Rect[] { new(0, 0, c, c), new(w - c, 0, c, c), new(0, h - c, c, c), new(w - c, h - c, c, c) }.Average(r =>
        {
            var n = new long[256];
            Count(gray, r, n);
            return Share(n, baseLight + 70);
        });
        double score = Math.Round(bright * 100 + corner * 40, 1);
        return score < 2 ? new("Edges look clean.", "Near Mint", score)
             : score < 6 ? new("Some edge whitening: check for Lightly Played.", "Lightly Played", score)
             : new("Visible edge or corner wear: probably Moderately Played or worse.", "Moderately Played", score);
    }

    private static void Count(Mat gray, Rect area, long[] into)
    {
        for (int y = area.Top; y < area.Bottom; y++)
            for (int x = area.Left; x < area.Right; x++) into[gray.At<byte>(y, x)]++;
    }

    private static double Median(long[] count)
    {
        long total = count.Sum();
        int At(long k) { long n = 0; for (int v = 0; v < 256; v++) if ((n += count[v]) > k) return v; return 255; }
        return (At((total - 1) / 2) + At(total / 2)) / 2.0;
    }

    private static double Share(long[] count, double above)
    {
        long n = 0;
        for (int v = 0; v < 256; v++) if (v > above) n += count[v];
        return (double)n / count.Sum();
    }
}
