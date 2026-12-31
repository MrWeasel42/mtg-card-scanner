using Xunit;
using CardScanner.Core.Catalog;
using CardScanner.Core.Vision;
using OpenCvSharp;

namespace CardScanner.Core.Tests;

/// <summary>The gold date on prerelease cards. Drawn cards, no real photos. Same cases as test_second_look.py on the sorter.</summary>
public class DateStampTests
{
    private static Mat Photo(Mat clean)
    {
        using var shift = Mat.FromArray(new float[,] { { 1, 0, -20 }, { 0, 1, 12 } });
        var m = new Mat();
        Cv2.WarpAffine(clean, m, shift, clean.Size(), borderMode: BorderTypes.Replicate);
        Cv2.GaussianBlur(m, m, new Size(0, 0), 1.6);
        m.ConvertTo(m, -1, 0.7, 25);
        return m;
    }

    [Theory]
    [InlineData(2024, 98, 690, "2024", 1.0)]
    [InlineData(2018, 500, 722, "21-22 April 2018", 1.3)]
    public void Finds_the_date_a_little_off_its_place(int year, int x, int y, string text, double size)
    {
        var rng = new Random(5);
        using var small = new Mat(34, 25, MatType.CV_8UC3);
        for (int r = 0; r < 34; r++)
            for (int c = 0; c < 25; c++) small.Set(r, c, new Vec3b((byte)rng.Next(20, 160), (byte)rng.Next(20, 160), (byte)rng.Next(20, 160)));
        using var regular = new Mat();
        Cv2.Resize(small, regular, new Size(976, 1360));
        Cv2.GaussianBlur(regular, regular, new Size(0, 0), 3);
        using var dated = regular.Clone();
        Cv2.PutText(dated, text, new Point(x, y), HersheyFonts.HersheySimplex, size, new Scalar(90, 200, 240), 4, LineTypes.AntiAlias);
        using var with = Photo(dated); using var without = Photo(regular);

        var hit = DateStamp.Score(with, regular, dated, year)!.Value;
        Assert.True(hit.Photo >= DateStamp.SeenAt && hit.Photo - hit.Clean >= DateStamp.Lead, hit.ToString());
        var miss = DateStamp.Score(without, regular, dated, year)!.Value;
        Assert.False(miss.Photo >= DateStamp.SeenAt && miss.Photo - miss.Clean >= DateStamp.Lead, miss.ToString());
        Assert.Null(DateStamp.Score(with, regular, regular, year));
    }

    [Fact]
    public void Knows_the_prerelease_version_of_a_card()
    {
        static CardInfo Card(string set, string number, string name = "Hell to Pay") =>
            new($"{set}-{number}", name, set, set, number, "2024-04-19", "2015", "nonfoil,foil", "", "", 1, 2, null, "");
        var (regular, dated) = (Card("otj", "126"), Card("potj", "126s"));
        Assert.Same(dated, PromoTwin.Dated(regular, [regular, Card("potj", "125s"), dated]));
        Assert.Null(PromoTwin.Dated(dated, [dated]));
        Assert.Null(PromoTwin.Dated(regular, [Card("potj", "126s", "Other")]));
    }
}
