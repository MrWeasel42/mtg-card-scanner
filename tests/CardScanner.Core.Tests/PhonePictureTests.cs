using CardScanner.Core.Recognition;
using OpenCvSharp;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>Pictures the phone app has already laid flat: the card's place is known, so its edges aren't searched for again.</summary>
public class PhonePictureTests
{
    [Fact]
    public void Only_a_picture_with_the_phones_shape_and_name_has_known_corners()
    {
        using var flat = new Mat(1132 * 88 / 63, 1132, MatType.CV_8UC3, Scalar.All(0));       // picture() in ScanActivity.kt
        var c = Recognizer.PhoneCorners(flat, "phone_120542_198.jpg")!;
        Assert.Equal(1132 * 0.08 / 1.16, c[0].X, 1);
        Assert.Equal(63.0 / 88, (c[1].X - c[0].X) / (c[3].Y - c[0].Y), 2);                     // a card's shape
        Assert.Null(Recognizer.PhoneCorners(flat, "IMG_0001.jpg"));
        using var camera = new Mat(1600, 1200, MatType.CV_8UC3, Scalar.All(0));
        Assert.Null(Recognizer.PhoneCorners(camera, "phone_120542_198.jpg"));
    }
}
