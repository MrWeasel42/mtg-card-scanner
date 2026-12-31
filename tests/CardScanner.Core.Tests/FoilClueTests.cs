using Xunit;
using CardScanner.Core.Catalog;
using CardScanner.Core.Vision;
using OpenCvSharp;

namespace CardScanner.Core.Tests;

/// <summary>Foils without a readable ★: the shooting star of newer old-frame cards, and rainbow shimmer. Drawn cards, no real photos.</summary>
public class FoilClueTests
{
    /// <summary>A plain card with a pale text box and some print on it.</summary>
    private static Mat Card()
    {
        var m = new Mat(1360, 976, MatType.CV_8UC3, new Scalar(40, 60, 90));
        Cv2.Rectangle(m, new Rect(90, 120, 800, 600), new Scalar(120, 110, 100), -1);
        Cv2.Rectangle(m, new Rect(90, 800, 800, 414), new Scalar(200, 215, 225), -1);
        for (int y = 0; y < 14; y++)
            Cv2.PutText(m, "When this enters, draw a card.", new Point(110, 160 + y * 75 + (y > 7 ? 30 : 0)), HersheyFonts.HersheySimplex, 1.3, new Scalar(20, 20, 20), 3);
        return m;
    }

    private static Mat Lit(Func<double, double, (double B, double G, double R)> light)
    {
        using var card = Card();
        var m = new Mat();
        card.ConvertTo(m, MatType.CV_32FC3);
        m.GetArray(out Vec3f[] v);
        for (int i = 0; i < v.Length; i++)
        {
            var (b, g, r) = light((double)(i % 976) / 976, (double)(i / 976) / 1360);
            v[i] = new Vec3f((float)(v[i].Item0 * b), (float)(v[i].Item1 * g), (float)(v[i].Item2 * r));
        }
        using var f = Mat.FromPixelData(1360, 976, MatType.CV_32FC3, v);
        var o = new Mat();
        f.ConvertTo(o, MatType.CV_8UC3);
        return o;
    }

    [Fact]
    public void A_warm_lamp_is_no_shimmer_but_a_rainbow_band_is()
    {
        using var clean = Card();
        using var warm = Lit((x, y) => (.7 - .1 * x, .85, 1));
        // red to yellow to green to blue, down the right side
        using var foil = Lit((x, y) =>
        {
            double band = x > .6 ? .35 : 0, a = y * 4 * Math.PI;
            return (.75 + band * Math.Cos(a), .8 + band * Math.Cos(a - 2.1), .85 + band * Math.Cos(a + 2.1));
        });
        Assert.True(Shimmer.Score(warm, clean) < 1);
        Assert.True(Shimmer.Score(foil, clean) >= Shimmer.FoilAt);
    }

    [Fact]
    public void The_newer_shooting_star_is_found_below_the_text_box()
    {
        using var plain = Card();
        using var star = Card();
        foreach (var (x, y) in new[] { (60, 0), (-60, 0), (0, 58), (27, 27), (-27, 27) })
            Cv2.Line(star, new Point(215, 1214), new Point(215 + x, 1214 + y), new Scalar(205, 215, 220), 4, LineTypes.AntiAlias);
        Assert.True(ShootingStar.NewerScore(star) >= ShootingStar.NewerFoilAt);
        Assert.True(ShootingStar.NewerScore(plain) < ShootingStar.NewerFoilAt - .1);
    }

    [Fact]
    public void The_clues_only_ever_speak_for_foil()
    {
        var card = new CardInfo { Id = "x", Name = "Mesmeric Orb", SetCode = "brr", CollectorNumber = "31", Frame = "1997", ReleasedAt = "2022-11-18", Finishes = "nonfoil,foil" };
        Assert.Equal(("foil", true), Short(Finish.Detect(card, null, null, newerStar: true)));
        Assert.Equal(("foil", false), Short(Finish.Detect(card, null, null, shimmer: true)));            // still a question
        Assert.Equal(("nonfoil", true), Short(Finish.Detect(card, false, null, shimmer: true)));         // a readable • wins
        Assert.Equal(("nonfoil", false), Short(Finish.Detect(card, null)));                              // and no clue says nothing
        Assert.Equal(("nonfoil", false), Short(Finish.Detect(card with { Frame = "2015" }, null, null, newerStar: true)));
        static (string, bool) Short((string Key, string Reason, bool Sure) d) => (d.Key, d.Sure);
    }
}
