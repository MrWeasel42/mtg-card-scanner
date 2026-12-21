using CardScanner.Core.Vision;
using OpenCvSharp;
using Xunit;

namespace CardScanner.Core.Tests;

public class WearHintTests
{
    [Theory]                                         // scores from machine/sorter/engine/condition.py on the same pictures
    [InlineData(20, 0, 0.0, "Near Mint")]
    [InlineData(20, 150, 3.8, "Lightly Played")]
    [InlineData(20, 600, 9.4, "Moderately Played")]
    [InlineData(200, 0, null, null)]                 // a light border can't be judged
    public void Same_score_as_the_machine(int border, int whiteStrip, double? score, string? condition)
    {
        using var card = new Mat(1040, 745, MatType.CV_8UC1, new Scalar(border));
        if (whiteStrip > 0)
        {
            Cv2.Rectangle(card, new Rect(100, 0, whiteStrip, 4), new Scalar(230), -1);
            Cv2.Rectangle(card, new Rect(0, 0, 10, 10), new Scalar(230), -1);
        }
        var hint = WearHint.Of(card);
        Assert.Equal((score, condition), (hint.Score, hint.Condition));
    }
}
