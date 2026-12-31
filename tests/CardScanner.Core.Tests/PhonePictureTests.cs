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

    [Fact]
    public void The_same_print_is_known_by_its_picture_even_half_of_it()
    {
        string dir = Path.Combine(AppContext.BaseDirectory, "Fixtures", "stand");
        byte[] card = File.ReadAllBytes(Path.Combine(dir, "blacksmiths_talent_blb_125_foil.jpg")), other = File.ReadAllBytes(Path.Combine(dir, "hydroelectric_mh3_240_foil.jpg"));
        using var whole = Cv2.ImDecode(card, ImreadModes.Color);
        using var top = new Mat(whole, new Rect(0, 0, whole.Width, whole.Height * 11 / 20));
        using var lying = new Mat();
        Cv2.Rotate(top, lying, RotateFlags.Rotate90Clockwise);
        Assert.True(CardScanner.Core.Vision.SameCard.Of(lying.ToBytes(".jpg"), card));
        Assert.False(CardScanner.Core.Vision.SameCard.Of(card, other) ?? true);
        Assert.Null(CardScanner.Core.Vision.SameCard.Of([], card));
    }
}
