using CardScanner.Core.Catalog;
using CardScanner.Core.Ocr;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
using OpenCvSharp;

namespace CardScanner.Core.Recognition;

/// <summary>
/// Runs the AI model on a straightened card image and returns its fingerprint.
/// Preprocessing must match catalog-builder/builder/fingerprints.py exactly:
/// RGB, bicubic resize to Width x Height, /255, (x - mean) / std, CHW.
/// </summary>
public sealed class Fingerprinter : IDisposable
{
    private readonly InferenceSession _session;
    private readonly ModelInfo _info;
    private readonly float[][] _scale;

    public int Dim => _info.Dim;

    public Fingerprinter(string modelPath, ModelInfo info)
    {
        _info = info;
        _scale = Pixels.Scale([.. info.Mean], [.. info.Std]);
        var opts = new SessionOptions
        {
            GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL,
            IntraOpNumThreads = Math.Max(1, Environment.ProcessorCount / 2),
        };
        _session = new InferenceSession(modelPath, opts);
    }

    public float[] Embed(Mat card) => EmbedBatch([card])[0];

    public float[][] EmbedBatch(IReadOnlyList<Mat> cards)
    {
        int w = _info.Width, h = _info.Height;
        var tensor = new DenseTensor<float>([cards.Count, 3, h, w]);
        for (int n = 0; n < cards.Count; n++)
            Fill(tensor, n, cards[n], w, h);

        using var results = _session.Run([NamedOnnxValue.CreateFromTensor(_info.InputName, tensor)]);
        var output = Pixels.Values(results.First().AsTensor<float>());
        var vecs = new float[cards.Count][];
        for (int n = 0; n < cards.Count; n++)
            vecs[n] = output.Slice(n * (output.Length / cards.Count), Dim).ToArray();
        return vecs;
    }

    private void Fill(DenseTensor<float> tensor, int n, Mat card, int w, int h)
    {
        using var resized = new Mat();
        Cv2.Resize(card, resized, new Size(w, h), 0, 0, InterpolationFlags.Cubic);
        int size = 3 * h * w;
        Pixels.Fill(tensor.Buffer.Span.Slice(n * size, size), resized, w, h, w, _scale, swap: true); // OpenCV pixels are B, G, R
    }

    public void Dispose() => _session.Dispose();
}
