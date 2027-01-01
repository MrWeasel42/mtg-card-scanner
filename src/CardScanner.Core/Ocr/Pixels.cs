using System.Runtime.InteropServices;
using Microsoft.ML.OnnxRuntime.Tensors;
using OpenCvSharp;

namespace CardScanner.Core.Ocr;

/// <summary>
/// Pictures in and numbers out of the AI models. Reading and writing a tensor one value at a time through its indexer makes
/// a small array for every value: 1.7 GB of garbage for each card scanned, and most of the time it took.
/// </summary>
internal static class Pixels
{
    /// <summary>What each byte of each channel becomes: (value / 255 - mean) / std.</summary>
    public static float[][] Scale(float[] mean, float[] std) =>
        [.. Enumerable.Range(0, 3).Select(c => Enumerable.Range(0, 256).Select(v => (v / 255f - mean[c]) / std[c]).ToArray())];

    /// <summary>Writes a picture (3 bytes a pixel) as channel after channel, each row <paramref name="stride"/> values wide.</summary>
    /// <param name="swap">The picture is B, G, R and the model wants R, G, B.</param>
    public static void Fill(Span<float> to, Mat picture, int w, int h, int stride, float[][] scale, bool swap = false)
    {
        int plane = stride * h;
        var px = Of<Vec3b>(picture);
        ReadOnlySpan<float> s0 = scale[0], s1 = scale[1], s2 = scale[2];
        for (int y = 0; y < h; y++)
        {
            var row = px.Slice(y * w, w);
            Span<float> a = to.Slice(y * stride, w), b = to.Slice(plane + y * stride, w), c = to.Slice(2 * plane + y * stride, w);
            for (int x = 0; x < row.Length; x++)
            {
                var p = row[x];
                a[x] = s0[swap ? p.Item2 : p.Item0];
                b[x] = s1[p.Item1];
                c[x] = s2[swap ? p.Item0 : p.Item2];
            }
        }
    }

    /// <summary>A picture's own memory (only while the picture is there). Not for a cut-out of a bigger picture.</summary>
    public static unsafe Span<T> Of<T>(Mat picture) where T : unmanaged =>
        picture.IsContinuous() && picture.ElemSize() == sizeof(T) ? new(picture.DataPointer, (int)picture.Total())
            : throw new ArgumentException("This picture's rows don't follow each other in memory.");

    /// <summary>A model's answer as one run of numbers.</summary>
    public static ReadOnlySpan<float> Values(Tensor<float> t) => t is DenseTensor<float> d ? d.Buffer.Span : t.ToArray();
}
