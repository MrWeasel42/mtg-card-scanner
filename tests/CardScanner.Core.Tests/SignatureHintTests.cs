using CardScanner.Core.Vision;
using OpenCvSharp;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>The signature hint. Same made-up card and cases as machine/sorter/test_signature.py.</summary>
public class SignatureHintTests
{
    /// <summary>A print with enough detail to line up: boxes and dots in fixed made-up places.</summary>
    private static Mat MadeUpCard()
    {
        var img = new Mat(1040, 745, MatType.CV_8UC3, new Scalar(150, 170, 190));
        long seed = 7;
        int Rnd(int n) { seed = (seed * 1103515245 + 12345) % 2147483648; return (int)(seed / 65536 % n); }
        for (int i = 0; i < 420; i++)
        {
            int x = 40 + Rnd(620), y = 90 + Rnd(480), w = 6 + Rnd(50), h = 6 + Rnd(50);
            int b = 60 + Rnd(150), g = 60 + Rnd(150), r = 60 + Rnd(150);
            if (i % 2 == 1) Cv2.Rectangle(img, new Point(x, y), new Point(x + w, y + h), new Scalar(b, g, r), -1);
            else Cv2.Circle(img, new Point(x, y), w / 2 + 2, new Scalar(b, g, r), -1);
        }
        Cv2.Rectangle(img, new Point(0, 0), new Point(744, 1039), new Scalar(20, 20, 20), 36);
        return img;
    }

    private static Mat Sign(Mat img, Scalar color, int thick = 9)
    {
        Point[] line = [new(180, 800), new(240, 690), new(270, 850), new(330, 700), new(360, 840), new(430, 720), new(450, 830), new(560, 740), new(600, 790)];
        Cv2.Polylines(img, [line], false, color, thick);
        return img;
    }

    /// <summary>Darker, warmer and turned a little, like a phone photo.</summary>
    private static Mat Photo(Mat img)
    {
        using var m = Cv2.GetRotationMatrix2D(new Point2f(372, 520), 1.2, 0.985);
        var o = new Mat();
        Cv2.WarpAffine(img, o, m, new Size(745, 1040), borderValue: new Scalar(20, 20, 20));
        o.GetArray(out Vec3b[] px);
        byte V(byte x, double k) => (byte)Math.Clamp(x * k + 6, 0, 255);
        for (int i = 0; i < px.Length; i++) px[i] = new Vec3b(V(px[i].Item0, .72), V(px[i].Item1, .8), V(px[i].Item2, .88));
        o.SetArray(px);
        return o;
    }

    [Fact]
    public void Clean_card_isnt_signed()
    {
        using var print = MadeUpCard();
        using var photo = Photo(print);
        var r = SignatureHint.Of(photo, print);
        Assert.True(r is { Judged: true, Signed: false, Score: < 20 }, r.ToString());
    }

    [Theory]                                                                  // scores from signature.py on the same pictures
    [InlineData(25, 20, 20, 135.1)]
    [InlineData(200, 60, 30, 136.3)]
    [InlineData(245, 245, 245, 120.9)]
    public void Pen_marks_are_found_like_on_the_machine(int b, int g, int red, double score)
    {
        using var print = MadeUpCard();
        using var signed = Sign(print.Clone(), new Scalar(b, g, red));
        using var photo = Photo(signed);
        var r = SignatureHint.Of(photo, print);
        Assert.True(r.Signed && Math.Abs(r.Score!.Value - score) < 5, r.ToString());
        Assert.InRange(r.Box!.Value.X, 90, 150);
        Assert.InRange(r.Box.Value.Y, 430, 480);
        Assert.InRange(r.Box.Value.Width, 240, 310);
    }

    [Fact]
    public void No_guess_when_it_cant_be_lined_up_and_a_short_scratch_isnt_a_signature()
    {
        using var print = MadeUpCard();
        using var blank = new Mat(1040, 745, MatType.CV_8UC3, new Scalar(90, 90, 90));
        Assert.Equal(new SignatureHintResult(false, false, null, null), SignatureHint.Of(blank, print));
        using var scratched = print.Clone();
        Cv2.Line(scratched, new Point(300, 800), new Point(345, 770), new Scalar(240, 240, 240), 6);
        using var photo = Photo(scratched);
        Assert.False(SignatureHint.Of(photo, print).Signed);
    }

    /// <summary>Only the pieces on the lighter parts show (Sphinx of the Final Word, scan 0006).</summary>
    [Fact]
    public void Black_pen_over_dark_art_counts_as_one_mark()
    {
        using var print = MadeUpCard();
        for (int x = 150; x < 640; x += 110) Cv2.Rectangle(print, new Point(x, 640), new Point(x + 60, 900), new Scalar(35, 40, 45), -1);
        using var clean = Photo(print);
        Assert.True(SignatureHint.Of(clean, print).Score < 20);
        using var signed = Sign(print.Clone(), new Scalar(25, 20, 20), 18);
        using var photo = Photo(signed);
        var r = SignatureHint.Of(photo, print);
        Assert.True(r.Signed && Math.Abs(r.Score!.Value - 132.4) < 5, r.ToString());
    }

    /// <summary>Foil shine has the shape and color of ink at times, but it fades in and out.</summary>
    [Fact]
    public void Soft_shine_isnt_a_signature()
    {
        using var print = MadeUpCard();
        using var shine = new Mat(1040, 745, MatType.CV_8UC3, Scalar.Black);
        Sign(shine, Scalar.White, 20);
        Cv2.GaussianBlur(shine, shine, new Size(0, 0), 9);
        shine.GetArray(out Vec3b[] s);
        using var shiny = print.Clone();
        shiny.GetArray(out Vec3b[] px);
        byte V(byte x, byte color, byte much) => (byte)(x + (color - x) * (much / 255.0 * .8));
        for (int i = 0; i < px.Length; i++) px[i] = new Vec3b(V(px[i].Item0, 200, s[i].Item0), V(px[i].Item1, 60, s[i].Item1), V(px[i].Item2, 30, s[i].Item2));
        shiny.SetArray(px);
        using var photo = Photo(shiny);
        var r = SignatureHint.Of(photo, print);
        Assert.True(r is { Judged: true, Score: < 20 }, r.ToString());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_finger_isnt_a_signature_and_doesnt_hide_one(bool signed)
    {
        using var print = MadeUpCard();
        using var card = print.Clone();
        if (signed) Sign(card, new Scalar(25, 20, 20));
        Cv2.Line(card, new Point(740, 560), new Point(690, 60), new Scalar(150, 160, 225), 130);
        using var photo = Photo(card);
        Assert.Equal(signed, SignatureHint.Of(photo, print).Signed);
    }
}
