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

    /// <summary>The phone took the edge of the desk mat for the card's top: a third of the picture is mat.</summary>
    [Fact]
    public void A_crop_that_is_far_off_is_found_again_by_the_print()
    {
        string dir = Path.Combine(AppContext.BaseDirectory, "Fixtures", "stand");
        using var card = Cv2.ImRead(Path.Combine(dir, "blacksmiths_talent_blb_125_foil.jpg"));
        using var other = Cv2.ImRead(Path.Combine(dir, "shivan_fdn_206.jpg"));
        using var photo = new Mat(1132 * 88 / 63, 1132, MatType.CV_8UC3, Scalar.All(215));
        Point2f[] at = [new(90, 470), new(850, 462), new(862, 1520), new(84, 1530)];
        using var to = Cv2.GetPerspectiveTransform([new Point2f(0, 0), new(card.Width, 0), new(card.Width, card.Height), new(0, card.Height)], at);
        Cv2.WarpPerspective(card, photo, to, photo.Size(), InterpolationFlags.Linear, BorderTypes.Transparent);
        var corners = Recognizer.PhoneCorners(photo, "phone_125337_269.jpg")!;
        var found = CardScanner.Core.Vision.CropRefine.Refine(photo, corners, card, false)!;
        Assert.All(found.Zip(at), p => Assert.InRange(p.First.DistanceTo(p.Second), 0, 12));
        Point2f[] crooked = [at[0] + new Point2f(60, 90), at[1] + new Point2f(-20, 60), at[2] + new Point2f(40, -70), at[3] + new Point2f(90, -100)];
        foreach (var start in new[] { CardScanner.Core.Vision.CropRefine.Whole(photo), crooked })      // no outline was found; a crooked one was
            Assert.All(CardScanner.Core.Vision.CropRefine.Refine(photo, start, card, false)!.Zip(at), p => Assert.InRange(p.First.DistanceTo(p.Second), 0, 12));
        Assert.Null(CardScanner.Core.Vision.CropRefine.Refine(photo, corners, other, false));          // another card: the crop stays
        Assert.Null(CardScanner.Core.Vision.CropRefine.Find(photo, corners, card, true));              // the wrong way up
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
